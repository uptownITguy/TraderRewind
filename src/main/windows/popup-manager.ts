// ============================================================
// TraderRewind — 图表弹窗管理器（主进程）
//
// 每个弹窗是一个独立 BrowserWindow，加载 popup.html，通过 URL query
// 带上 paneId。弹窗可以拖出主窗口、拖到另一块屏幕 —— OS 级窗口天然支持。
// 几何信息持久化在 userData/popup-layout.json，重启后按记忆恢复。
// ============================================================

import { BrowserWindow, screen, app } from 'electron'
import { join } from 'path'
import { is } from '@electron-toolkit/utils'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { IPC } from '@shared/constants/ipc'
import type { PaneId, PopupDescriptor, PopupEvent, DrawingPatch, FocusState } from '@shared/types/multi-window'
import { resolveAppIcon } from '../resolve-app-icon'
import { getNativeTheme, markPopupWindow, sendNativeTheme } from '../native-theme'

/** 同时存在的弹窗上限（拷问结论：4 个） */
export const MAX_POPUPS = 4

export interface PopupBounds {
  x: number
  y: number
  width: number
  height: number
}

type LayoutFile = Record<string, PopupBounds>

const LAYOUT_FILE = 'popup-layout.json'

function layoutPath(): string {
  return join(app.getPath('userData'), LAYOUT_FILE)
}

function loadLayout(): LayoutFile {
  try {
    if (existsSync(layoutPath())) {
      return JSON.parse(readFileSync(layoutPath(), 'utf-8')) as LayoutFile
    }
  } catch {
    // 损坏就当没有记忆
  }
  return {}
}

function saveLayout(layout: LayoutFile): void {
  try {
    const file = layoutPath()
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, JSON.stringify(layout, null, 2), 'utf-8')
  } catch {
    // 几何记忆丢了不致命，下次再存
  }
}

/** 校验并收敛几何信息：越界/尺寸非法的字段丢掉，让 OS 决定 */
function sanitizeBounds(raw: unknown): PopupBounds | null {
  if (!raw || typeof raw !== 'object') return null
  const b = raw as Partial<PopupBounds>
  if (
    typeof b.x !== 'number' ||
    typeof b.y !== 'number' ||
    typeof b.width !== 'number' ||
    typeof b.height !== 'number'
  ) {
    return null
  }
  if (b.width < 320 || b.height < 240 || b.width > 10000 || b.height > 10000) return null
  // 至少要在某块显示器的可见区域内 100x100，否则视为丢到显示器外了
  const visible = screen.getAllDisplays().some((d) => {
    const a = d.workArea
    return (
      b.x! < a.x + a.width - 100 &&
      b.x! + 100 > a.x &&
      b.y! < a.y + a.height - 100 &&
      b.y! + 100 > a.y
    )
  })
  return visible ? { x: b.x, y: b.y, width: b.width, height: b.height } : null
}

export class PopupManager {
  private readonly wins = new Map<PaneId, BrowserWindow>()
  /** 最近一帧回放快照：供弹窗 mount 后主动拉取（F5 首帧唯一可靠路径） */
  private lastSnapshot: unknown = null
  /** 当前焦点窗（'main' 或某 paneId）；焦点即画线广播源 */
  private focusedPaneId: PaneId | null = 'main'

  constructor(private readonly notifyMain: (ev: PopupEvent) => void) {}

  /** 当前打开的弹窗（paneId → 是否有窗） */
  list(): PaneId[] {
    return [...this.wins.keys()]
  }

  has(paneId: PaneId): boolean {
    return this.wins.has(paneId)
  }

  /** 打开或聚焦某个格子的弹窗；返回是否成功 */
  open(desc: PopupDescriptor): { ok: boolean; error?: string } {
    const existing = this.wins.get(desc.paneId)
    if (existing) {
      if (existing.isMinimized()) existing.restore()
      existing.focus()
      return { ok: true }
    }
    if (this.wins.size >= MAX_POPUPS) {
      return { ok: false, error: `最多同时打开 ${MAX_POPUPS} 个弹窗` }
    }

    const remembered = sanitizeBounds(loadLayout()[desc.paneId])
    const bounds = sanitizeBounds(desc.bounds) ?? remembered ?? this.defaultBounds()

    const win = new BrowserWindow({
      ...bounds,
      minWidth: 360,
      minHeight: 280,
      show: false,
      autoHideMenuBar: true,
      backgroundColor: getNativeTheme().backgroundColor,
      title: `${desc.label} — TraderRewind`,
      // 与主窗一致：藏掉第一行 OS 原生栏，系统三按钮悬浮在网页右上角。
      // 36 是 DIP，不随屏幕分辨率缩放（与主窗 index.ts 的 titleBarOverlay.height 对齐）。
      titleBarStyle: 'hidden',
      // 浮窗抬头用 --c-accent-tint（浅蓝），不是主窗的 surface-1（白）；
      // 用浮窗专属色，三按钮底色才与抬头一致。
      titleBarOverlay: {
        color: getNativeTheme().popupTitleBarColor,
        symbolColor: getNativeTheme().symbolColor,
        height: 36
      },
      // A3：与主窗共用图标解析，生产返回 undefined 沿用 exe 图标
      ...(resolveAppIcon() ? { icon: resolveAppIcon() } : {}),
      webPreferences: {
        preload: join(__dirname, '../preload/index.js'),
        sandbox: false,
        contextIsolation: true,
        nodeIntegration: false,
        // 失焦时禁用 Chromium 后台定时器节流：浮窗回放刷新不被拖慢
        backgroundThrottling: false
      }
    })

    this.wins.set(desc.paneId, win)
    // 登记为浮窗：主题切换时 overlay 底色走 popupTitleBarColor，而非主窗白色。
    // 创建即登记，避开 loadURL 时序；WeakSet 在窗口销毁后自动回收。
    markPopupWindow(win)
    win.setMenuBarVisibility(false)

    win.on('ready-to-show', () => win.show())

    // 用户拖动了弹窗：记下来，下次还在这个位置（含所在显示器）
    const persistBounds = (): void => {
      if (win.isDestroyed() || win.isMinimized() || win.isFullScreen()) return
      const b = win.getNormalBounds()
      const layout = loadLayout()
      layout[desc.paneId] = b
      saveLayout(layout)
      this.notifyMain({ kind: 'bounds', paneId: desc.paneId, bounds: b })
    }
    let boundsTimer: NodeJS.Timeout | null = null
    win.on('moved', () => {
      if (boundsTimer) clearTimeout(boundsTimer)
      boundsTimer = setTimeout(persistBounds, 500)
    })
    win.on('resized', () => {
      if (boundsTimer) clearTimeout(boundsTimer)
      boundsTimer = setTimeout(persistBounds, 500)
    })

    win.on('closed', () => {
      if (boundsTimer) clearTimeout(boundsTimer)
      this.wins.delete(desc.paneId)
      // 焦点窗被关：焦点退回主图
      if (this.focusedPaneId === desc.paneId) this.focusedPaneId = 'main'
      this.notifyMain({ kind: 'closed', paneId: desc.paneId })
      this.broadcastFocus()
    })

    // 和主窗口一致的导航策略：弹窗里不开新窗口
    win.webContents.setWindowOpenHandler((details) => {
      return { action: 'deny' }
    })

    const query = { pane: desc.paneId, tf: desc.timeframe }
    if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
      const url = new URL(`${process.env['ELECTRON_RENDERER_URL']}/popup.html`)
      for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v)
      void win.loadURL(url.toString())
    } else {
      void win.loadFile(join(__dirname, '../renderer/popup.html'), { query })
    }

    // 新弹窗：把当前原生主题推给它，保证标题栏/底色与软件一致
    sendNativeTheme(win)

    this.notifyMain({ kind: 'opened', paneId: desc.paneId, bounds })
    // 窗口数变了：重发焦点状态（工具条要显示「同步至 N 窗」）
    this.broadcastFocus()
    return { ok: true }
  }

  close(paneId: PaneId): void {
    this.wins.get(paneId)?.close()
  }

  /** 关掉全部弹窗（主窗口退出时调用；单个弹窗的 closed 事件仍会逐个上报） */
  closeAll(): void {
    for (const win of this.wins.values()) win.close()
    this.wins.clear()
  }

  /** 把快照广播给所有弹窗（主窗口推过来什么就转什么，主进程不看内容） */
  broadcastState(snapshot: unknown): void {
    this.lastSnapshot = snapshot
    for (const win of this.wins.values()) {
      if (!win.isDestroyed()) win.webContents.send(IPC.SYNC_STATE_BROADCAST, snapshot)
    }
  }

  /** F5：弹窗 mount 后主动拉取的最近一帧快照（可能为 null） */
  getSnapshot(): unknown {
    return this.lastSnapshot
  }

  /** F8：把画线补丁广播给所有弹窗（不进高频快照） */
  broadcastDrawingsPatch(patch: DrawingPatch): void {
    for (const win of this.wins.values()) {
      if (!win.isDestroyed()) win.webContents.send(IPC.DRAWINGS_PATCH_BROADCAST, patch)
    }
  }

  /** 主题：主窗写盘成功后立即把最新图表主题推给所有浮窗（一次 send，非轮询） */
  broadcastChartTheme(theme: unknown): void {
    for (const win of this.wins.values()) {
      if (!win.isDestroyed()) win.webContents.send(IPC.CHART_THEME_BROADCAST, theme)
    }
  }

  /** 当前焦点窗 paneId */
  getFocusedPane(): PaneId | null {
    return this.focusedPaneId
  }

  /**
   * 画线补丁来源校验：判断这条 IPC 是不是某个浮窗自己发出来的。
   *
   * 同步链路原先只拿 patch.sourcePaneId 和全局 focusedPaneId 比对，
   * 而「上报焦点」和「发布补丁」是两条独立 IPC —— 快速操作时补丁可能
   * 先到，导致本窗刚画的线被当成「非焦点窗」拒收、静默丢线。
   * 改用发送方身份校验后，浮窗只能替自己发包，主窗只能发主窗自己的格子，
   * 与消息到达顺序无关，竞态从根上消失。
   */
  isSenderPane(webContentsId: number, paneId: PaneId): boolean {
    const win = this.wins.get(paneId)
    return !!win && !win.isDestroyed() && win.webContents.id === webContentsId
  }

  /**
   * 焦点变化：记录并广播给所有弹窗（主窗另有 IPC 回调，见 popup-handlers）。
   * 画线广播源由焦点窗决定——非焦点窗的画线请求会被 handler 拒绝。
   */
  setFocus(paneId: PaneId): void {
    if (this.focusedPaneId === paneId) return
    this.focusedPaneId = paneId
    this.broadcastFocus()
  }

  /** 由 ipc 层注入：把焦点状态转发给主窗口 */
  notifyMainFocus: ((state: FocusState) => void) | null = null

  /** 把当前焦点状态广播给所有弹窗 + 主窗（含窗口数，供「同步至 N 窗」提示） */
  broadcastFocus(): void {
    const state: FocusState = {
      focusedPaneId: this.focusedPaneId,
      // 主窗 1 个 + 已打开的弹窗数
      windowCount: 1 + this.wins.size
    }
    for (const win of this.wins.values()) {
      if (!win.isDestroyed()) win.webContents.send(IPC.FOCUS_PANE_BROADCAST, state)
    }
    this.notifyMainFocus?.(state)
  }

  /** 由 ipc 层注入：把弹窗的格子状态转给主窗口 */
  notifyMainPaneState: ((paneId: PaneId, state: unknown) => void) | null = null
  forwardPaneState(paneId: PaneId, state: unknown): void {
    this.notifyMainPaneState?.(paneId, state)
  }

  /** 按 paneId 单投命令到目标浮窗（指标操作用）；找不到/已销毁返回 false */
  sendToPane(paneId: PaneId, channel: string, ...args: unknown[]): boolean {
    const win = this.wins.get(paneId)
    if (!win || win.isDestroyed()) return false
    win.webContents.send(channel, ...args)
    return true
  }

  private defaultBounds(): PopupBounds {
    // 首次弹窗：出现在主显示器右侧 2/3 处，不与主窗口完全重叠
    const display = screen.getPrimaryDisplay().workArea
    const width = Math.max(520, Math.round(display.width * 0.42))
    const height = Math.max(380, Math.round(display.height * 0.55))
    return {
      x: display.x + Math.round((display.width - width) * 0.65),
      y: display.y + Math.round((display.height - height) * 0.3),
      width,
      height
    }
  }
}
