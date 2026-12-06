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
import type { PaneId, PopupDescriptor, PopupEvent } from '@shared/types/multi-window'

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
      backgroundColor: '#0b0b0b',
      title: `${desc.label} — TraderRewind`,
      webPreferences: {
        preload: join(__dirname, '../preload/index.js'),
        sandbox: false,
        contextIsolation: true,
        nodeIntegration: false
      }
    })

    this.wins.set(desc.paneId, win)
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
      this.notifyMain({ kind: 'closed', paneId: desc.paneId })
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

    this.notifyMain({ kind: 'opened', paneId: desc.paneId, bounds })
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
    for (const win of this.wins.values()) {
      if (!win.isDestroyed()) win.webContents.send(IPC.SYNC_STATE_BROADCAST, snapshot)
    }
  }

  /** 由 ipc 层注入：把弹窗的格子状态转给主窗口 */
  notifyMainPaneState: ((paneId: PaneId, state: unknown) => void) | null = null
  forwardPaneState(paneId: PaneId, state: unknown): void {
    this.notifyMainPaneState?.(paneId, state)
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
