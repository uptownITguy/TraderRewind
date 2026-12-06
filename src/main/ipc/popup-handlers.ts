// ============================================================
// TraderRewind — 多窗口 IPC：弹窗管理 + 回放状态总线 + 下单意图中继
//
// 拓扑（拷问定案「意图中继」）：
//   主窗口 = 唯一控制端。training-store 一行不动，仍只在主窗口渲染进程。
//   弹窗 = 纯客户端：渲染靠快照广播，下单靠意图中继，格子状态回写主窗口。
// ============================================================

import { ipcMain, type WebContents } from 'electron'
import { IPC } from '@shared/constants/ipc'
import type { OrderIntent, OrderResult, PopupDescriptor } from '@shared/types/multi-window'
import type { PopupManager } from '../windows/popup-manager'

interface PendingIntent {
  sender: WebContents
  resolve: (result: OrderResult) => void
}

export function registerPopupHandlers(
  getMainWindow: () => Electron.BrowserWindow | null,
  manager: PopupManager
): void {
  let intentSeq = 0
  /** 进行中意图：id → 来源弹窗 + 回执 */
  const pending = new Map<number, PendingIntent>()

  const isMainSender = (sender: WebContents): boolean => {
    const main = getMainWindow()
    return !!main && !main.isDestroyed() && sender.id === main.webContents.id
  }

  // ----- 弹窗管理 -----
  ipcMain.handle(IPC.WINDOW_POPUP_OPEN, (_e, desc: PopupDescriptor) => {
    return manager.open(desc)
  })

  ipcMain.handle(IPC.WINDOW_POPUP_CLOSE, (e, paneId: string) => {
    if (!isMainSender(e.sender) && !manager.has(paneId)) return { ok: false }
    manager.close(paneId)
    return { ok: true }
  })

  ipcMain.handle(IPC.WINDOW_POPUP_LIST, () => manager.list())

  // ----- 回放状态广播 -----
  ipcMain.handle(IPC.SYNC_STATE_PUSH, (e, snapshot: unknown) => {
    // 只接受主窗口推的状态：弹窗要是也能推，时钟就乱了
    if (!isMainSender(e.sender)) return { ok: false, error: '只有主窗口能推回放状态' }
    manager.broadcastState(snapshot)
    return { ok: true }
  })

  // ----- 弹窗格子状态回写（fire-and-forget，丢一帧不致命） -----
  ipcMain.on(IPC.SYNC_PANE_STATE, (e, paneId: string, state: unknown) => {
    if (isMainSender(e.sender)) return
    manager.forwardPaneState(paneId, state)
  })

  // ----- 下单意图中继 -----
  ipcMain.handle(IPC.ORDER_INTENT_SUBMIT, async (e, intent: OrderIntent) => {
    const main = getMainWindow()
    if (!main || main.isDestroyed()) return { ok: false, error: '主窗口已关闭' }
    if (isMainSender(e.sender)) {
      // 主窗口的下单应该走本地 store，不该绕 IPC；防御性拦住，免得绕出双写
      return { ok: false, error: '主窗口请本地执行下单' }
    }
    const id = ++intentSeq
    return new Promise<OrderResult>((resolve) => {
      pending.set(id, { sender: e.sender, resolve })
      main.webContents.send(IPC.ORDER_INTENT_EXECUTE, id, intent)
      // 兜底：主窗口卡住也不让弹窗永远悬着
      setTimeout(() => {
        if (!pending.has(id)) return
        pending.delete(id)
        resolve({ ok: false, error: '主窗口执行超时' })
      }, 10000)
    })
  })

  ipcMain.on(IPC.ORDER_INTENT_RESULT, (e, id: number, result: OrderResult) => {
    if (!isMainSender(e.sender)) return
    const p = pending.get(id)
    if (!p) return
    pending.delete(id)
    p.resolve(result)
  })
}
