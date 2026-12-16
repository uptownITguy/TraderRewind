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
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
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

/**
 * 优化1诊断：浮窗跨屏自动最大化未生效，记录 moved 时的屏 id / bounds / 判定分支。
 * 与 replay-retreat-diagnostic.log 同样的落盘方式（userData 下），实机拖一次即可读出原因。
 * 定位后随正式逻辑一起保留（轻量、仅 moved 时写一行），若要清理需用户确认。
 */
const DISPLAY_DIAG_FILE = 'popup-display-diagnostic.log'
function diagDisplay(msg: string): void {
  try {
    const line = `${new Date().toISOString()} ${msg}\n`
    appendFileSync(join(app.getPath('userData'), DISPLAY_DIAG_FILE), line, 'utf-8')
  } catch {
    /* 诊断失败绝不影响主流程 */
  }
}

/** 窗口中心点落在哪块屏（用 workArea 判定，比 getDisplayMatching 的重叠面积更准） */
function displayIdAtCenter(x: number, y: number): number | null {
  for (const d of screen.getAllDisplays()) {
    const a = d.workArea
    if (x >= a.x && x < a.x + a.width && y >= a.y && y < a.y + a.height) return d.id
  }
  return null
}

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
  /**
   * 优化1：每个浮窗当前所在的显示器 id（仅内存，不落盘）。
   * 停稳（moved debounce 后）按窗口中心点更新；中心点跨屏则在新屏最大化。
   */
  private readonly lastDisplayId = new Map<PaneId, number>()
  /**
   * 优化1：主窗口引用注入（index.ts 在 mainWindow 创建后才 set）。
   * 判定口径：浮窗所在屏 ≠ 主窗所在屏 → 最大化；同屏 → 还原。
   */
  private getMainWindow: (() => BrowserWindow | null) | null = null
  setMainWindowProvider(provider: () => BrowserWindow | null): void {
    this.getMainWindow = provider
  }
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

    // 新功能：多屏时浮窗强制弹出到「非主屏第一块」并最大化——覆盖 desc.bounds 与位置记忆。
    // 只有一块屏时保持原逻辑（desc.bounds > 记忆 > 默认主屏位置）。
    const secondary = screen.getAllDisplays().find((d) => d.id !== screen.getPrimaryDisplay().id)
    const remembered = sanitizeBounds(loadLayout()[desc.paneId])
    const bounds = secondary
      ? this.secondaryBounds(secondary)
      : (sanitizeBounds(desc.bounds) ?? remembered ?? this.defaultBounds())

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
    // 优化1：记下初始所在显示器（按窗口中心点，与 moved 判定同口径）。
    const initId =
      displayIdAtCenter(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2) ??
      screen.getDisplayMatching(bounds).id
    this.lastDisplayId.set(desc.paneId, initId)
    diagDisplay(
      `OPEN pane=${desc.paneId} initDisplay=${initId} primary=${screen.getPrimaryDisplay().id} ` +
        `bounds=${JSON.stringify(bounds)} displays=${JSON.stringify(
        screen.getAllDisplays().map((d) => ({
          id: d.id,
          wa: d.workArea,
          isPrimary: d.id === screen.getPrimaryDisplay().id
        }))
      )}`
    )
    // 登记为浮窗：主题切换时 overlay 底色走 popupTitleBarColor，而非主窗白色。
    // 创建即登记，避开 loadURL 时序；WeakSet 在窗口销毁后自动回收。
    markPopupWindow(win)
    win.setMenuBarVisibility(false)

    win.on('ready-to-show', () => {
      win.show()
      // 新功能：多屏时弹出即在副屏最大化（不受位置记忆影响）。
      if (secondary && !win.isMaximized()) {
        win.maximize()
        diagDisplay(`OPEN-MAXIMIZE pane=${desc.paneId} secondaryDisplay=${secondary.id}`)
      }
      // 优化1：新口径「只要浮窗与主窗不同屏就最大化」——弹出即判一次，
      // 否则开在另一块屏的浮窗要等拖动才触发。复用全量重判（含刚开的这个窗）。
      this.onMainWindowMoved()
    })

    // 用户拖动了弹窗：记下来，下次还在这个位置（含所在显示器）
    const persistBounds = (): void => {
      // 优化1：isMaximized() 与 isFullScreen() 都要挡 —— 最大化期间的临时尺寸不写记忆，
      // 否则还原后位置会被最大化那一帧覆盖。位置由 Electron 的 getNormalBounds() 自动保留。
      if (win.isDestroyed() || win.isMinimized() || win.isFullScreen() || win.isMaximized()) return
      const b = win.getNormalBounds()
      const layout = loadLayout()
      layout[desc.paneId] = b
      saveLayout(layout)
      this.notifyMain({ kind: 'bounds', paneId: desc.paneId, bounds: b })
    }
    let boundsTimer: NodeJS.Timeout | null = null
    win.on('moved', () => {
      // 优化1：拖拽过程中 moved 高频触发，此时 maximize 会被后续拖动覆盖，
      // 且 getDisplayMatching 按重叠面积判定会在两屏边界来回跳。统一放到停稳后判定。
      if (boundsTimer) clearTimeout(boundsTimer)
      boundsTimer = setTimeout(() => {
        if (win.isDestroyed()) return
        const b = win.getBounds()
        // 中心点落在哪块屏（workArea 判定），不是「重叠面积最大的屏」
        const nowId = displayIdAtCenter(b.x + b.width / 2, b.y + b.height / 2)
        const prevId = this.lastDisplayId.get(desc.paneId)
        const mainWin = this.getMainWindow?.()
        const mainDisplay =
          mainWin && !mainWin.isDestroyed()
            ? displayIdAtCenter(
                mainWin.getBounds().x + mainWin.getBounds().width / 2,
                mainWin.getBounds().y + mainWin.getBounds().height / 2
              )
            : null
        // 口径：只有浮窗中心点【真的跨到另一块屏】(nowId !== prevId) 才重判最大化/还原。
        // 同屏内移动（含「用户手动还原后在原地微调」）一律不碰最大化状态，
        // 否则还原后仍在副屏(offscreen)、任意 moved 都会把它再拉回最大化，覆盖用户意图。
        // 「当前所在屏」用窗口中心点 + workArea 判定，不用重叠面积（边界会跳）。
        const screenChanged = nowId != null && prevId !== undefined && nowId !== prevId
        const offscreen = nowId != null && mainDisplay != null && nowId !== mainDisplay
        diagDisplay(
          `MOVED pane=${desc.paneId} center=(${Math.round(b.x + b.width / 2)},${Math.round(
            b.y + b.height / 2
          )}) popupDisplay=${nowId ?? 'null'} mainDisplay=${mainDisplay ?? 'null'} ` +
            `prevDisplay=${prevId ?? 'null'} screenChanged=${screenChanged} offscreen=${offscreen} maximized=${win.isMaximized()}`
        )
        if (nowId != null) this.lastDisplayId.set(desc.paneId, nowId)
        if (screenChanged) {
          if (offscreen && !win.isMaximized()) {
            win.maximize()
            diagDisplay(`MAXIMIZE pane=${desc.paneId} popupDisplay=${nowId} != mainDisplay=${mainDisplay}`)
          } else if (!offscreen && win.isMaximized()) {
            win.unmaximize()
            diagDisplay(`UNMAX pane=${desc.paneId} back on mainDisplay=${mainDisplay}`)
          } else {
            diagDisplay(`NO-CHANGE pane=${desc.paneId} offscreen=${offscreen} maximized=${win.isMaximized()}`)
          }
        } else {
          // 同屏内移动：保留用户当前的窗口状态（尤其是手动还原后的普通窗口）
          diagDisplay(
            `KEEP-STATE pane=${desc.paneId} sameDisplay=${nowId ?? 'null'} offscreen=${offscreen} maximized=${win.isMaximized()}`
          )
        }
        persistBounds()
      }, 500)
    })
    win.on('resized', () => {
      if (boundsTimer) clearTimeout(boundsTimer)
      boundsTimer = setTimeout(persistBounds, 500)
    })

    win.on('closed', () => {
      if (boundsTimer) clearTimeout(boundsTimer)
      this.wins.delete(desc.paneId)
      this.lastDisplayId.delete(desc.paneId)
      // 焦点浮窗被关：焦点保持 desc.paneId 不变——该 id 就是它在主窗网格里对应的
      // 格子（浮窗弹出时格子只是隐藏、未删除），故焦点天然回到那个格子。
      // 此前这里会退回 'main'，再靠主窗 window-focus 事件纠正；但关窗后主窗本就
      // 在前台时 focus 事件不触发 → 焦点卡在主图，画线广播源/加指标目标跑偏。
      // 若关的不是当前焦点窗，focusedPaneId 本来就不等于它，同样保持不变即可。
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
    this.lastDisplayId.clear()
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

  /**
   * 优化1：主窗口被拖动后重判所有浮窗的最大化状态。
   * 口径：浮窗中心点所在屏 ≠ 主窗中心点所在屏 → 最大化；同屏 → 还原。
   * 主窗 moved 同样 debounce，避免拖动中反复横跳。
   */
  private mainMovedTimer: NodeJS.Timeout | null = null
  onMainWindowMoved(): void {
    if (this.mainMovedTimer) clearTimeout(this.mainMovedTimer)
    this.mainMovedTimer = setTimeout(() => {
      for (const [paneId, win] of this.wins) {
        if (win.isDestroyed()) continue
        const mainWin = this.getMainWindow?.()
        if (!mainWin || mainWin.isDestroyed()) continue
        const mb = mainWin.getBounds()
        const mainDisplay = displayIdAtCenter(mb.x + mb.width / 2, mb.y + mb.height / 2)
        const b = win.getBounds()
        const popupDisplay = displayIdAtCenter(b.x + b.width / 2, b.y + b.height / 2)
        const offscreen = mainDisplay != null && popupDisplay != null && popupDisplay !== mainDisplay
        diagDisplay(
          `MAIN-MOVED pane=${paneId} popupDisplay=${popupDisplay ?? 'null'} mainDisplay=${mainDisplay ?? 'null'} offscreen=${offscreen} maximized=${win.isMaximized()}`
        )
        if (offscreen && !win.isMaximized()) win.maximize()
        else if (!offscreen && win.isMaximized()) win.unmaximize()
      }
    }, 500)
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

  /** 新功能：多屏浮窗弹出位置——非主屏第一块的 workArea 内居中偏上，随后 maximize */
  private secondaryBounds(display: Electron.Display): PopupBounds {
    const wa = display.workArea
    const width = Math.max(520, Math.round(wa.width * 0.5))
    const height = Math.max(380, Math.round(wa.height * 0.6))
    return {
      x: wa.x + Math.round((wa.width - width) / 2),
      y: wa.y + Math.round((wa.height - height) / 2),
      width,
      height
    }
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
