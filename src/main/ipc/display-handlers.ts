// ============================================================
// TraderRewind — 显示器变化监听（主进程）
//
// 工具栏的响应式 scale 需要「本窗所在显示器」的度量。renderer 的 resize
// 只在窗口 CSS 尺寸变化时触发：纯跨屏拖动 / 系统改分辨率但窗口像素不变时
// 不触发。这里由主进程监听 Electron 的 screen 事件 + 每个窗口的 move，
// 按窗口各自所在显示器算出 metrics 单投过去（主窗和浮窗可在不同屏）。
// ============================================================

import { app, BrowserWindow, ipcMain, screen } from 'electron'
import { IPC } from '@shared/constants/ipc'
import type { DisplayMetrics } from '@shared/types/multi-window'

/** 拖拽时 move 高频触发：节流窗口（ms），停在目标屏后发一次即可 */
const MOVE_THROTTLE_MS = 120

/** 按窗口当前位置取所在显示器，转成 DIP 度量 */
function metricsOf(win: BrowserWindow): DisplayMetrics | null {
  if (win.isDestroyed()) return null
  const bounds = win.getBounds()
  const display = screen.getDisplayMatching(bounds)
  if (!display) return null
  return {
    workHeight: display.workArea.height,
    workWidth: display.workArea.width,
    scaleFactor: display.scaleFactor,
    displayId: display.id
  }
}

/** 度量签名：没变就不骚扰渲染进程（move 事件里绝大多数帧都相同） */
function signature(m: DisplayMetrics): string {
  return `${m.displayId}:${m.workWidth}x${m.workHeight}@${m.scaleFactor}`
}

/**
 * 注册显示器变化监听。需在 app.whenReady 之后调用（screen 模块要求）。
 * 对每个已存在与之后新建的 BrowserWindow 挂 move 监听；窗口销毁时自动失效。
 */
export function registerDisplayHandlers(): void {
  const lastSent = new Map<number, string>()
  const moveTimers = new Map<number, NodeJS.Timeout>()

  const sendTo = (win: BrowserWindow, force = false): void => {
    if (win.isDestroyed()) return
    const metrics = metricsOf(win)
    if (!metrics) return
    const sig = signature(metrics)
    if (!force && lastSent.get(win.id) === sig) return
    lastSent.set(win.id, sig)
    win.webContents.send(IPC.DISPLAY_METRICS_CHANGED, metrics)
  }

  const sendAll = (force = false): void => {
    for (const win of BrowserWindow.getAllWindows()) sendTo(win, force)
  }

  const attach = (win: BrowserWindow): void => {
    win.on('move', () => {
      const prev = moveTimers.get(win.id)
      if (prev) clearTimeout(prev)
      moveTimers.set(
        win.id,
        setTimeout(() => {
          moveTimers.delete(win.id)
          sendTo(win)
        }, MOVE_THROTTLE_MS)
      )
    })
    win.on('closed', () => {
      const timer = moveTimers.get(win.id)
      if (timer) clearTimeout(timer)
      moveTimers.delete(win.id)
      lastSent.delete(win.id)
    })
    // 首帧兜底：页面加载完推一次，renderer 也会主动 getDisplayMetrics 拉取
    win.webContents.once('did-finish-load', () => sendTo(win, true))
  }

  // 注册时已存在的窗口 + 之后新建的（浮窗运行时才创建）
  for (const win of BrowserWindow.getAllWindows()) attach(win)
  app.on('browser-window-created', (_e, win) => attach(win))

  // 系统级：分辨率 / 缩放 / 旋转变化，或插拔显示器
  const onDisplayChange = (): void => sendAll(true)
  screen.on('display-metrics-changed', onDisplayChange)
  screen.on('display-added', onDisplayChange)
  screen.on('display-removed', onDisplayChange)

  // renderer 首帧主动拉取：订阅建立前的变化也不丢
  ipcMain.handle(IPC.DISPLAY_METRICS_GET, (e) => {
    const win = BrowserWindow.fromWebContents(e.sender)
    return win ? metricsOf(win) : null
  })
}
