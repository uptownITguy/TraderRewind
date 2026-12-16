// ============================================================
// TraderRewind — 多窗口 IPC：弹窗管理 + 回放状态总线 + 下单意图中继
//
// 拓扑（拷问定案「意图中继」）：
//   主窗口 = 唯一控制端。training-store 一行不动，仍只在主窗口渲染进程。
//   弹窗 = 纯客户端：渲染靠快照广播，下单靠意图中继，格子状态回写主窗口。
// ============================================================

import { ipcMain, BrowserWindow, type WebContents } from 'electron'
import { IPC } from '@shared/constants/ipc'
import type {
  OrderIntent,
  OrderResult,
  ReplayCommand,
  PopupDescriptor,
  DrawingPatch,
  DrawingsPayload,
  FocusState,
  DrawingsPatchResult
} from '@shared/types/multi-window'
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
  /**
   * F8：画线权威缓存；版本由主进程统一分配，是全场唯一权威版本。
   * bug7 B3：这里只存共享池（同步开启期间画的线），私有线永不进缓存；
   * owners 记录每条共享线由哪个窗画出，供 B4「按焦点窗清空」使用。
   */
  let drawingsCache: DrawingsPayload = { drawings: [], version: 0, owners: {} }

  // 焦点状态变化要同时通知主窗口（弹窗由 PopupManager 自己广播）
  manager.notifyMainFocus = (state: FocusState): void => {
    const main = getMainWindow()
    if (main && !main.isDestroyed()) main.webContents.send(IPC.FOCUS_PANE_BROADCAST, state)
  }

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

  // F5：弹窗 mount 后主动拉取最近一帧快照（renderer 订阅后调用，首帧唯一可靠路径）
  ipcMain.handle(IPC.SYNC_STATE_GET, () => manager.getSnapshot())

  // ----- F8：画线增量同步 -----
  /**
   * 任意窗口发布画线补丁。版本号由主进程统一分配（唯一真源）：
   * 各端传 version:0 表示请求分配，主进程 ++ 后写回补丁再广播，
   * 发布方用回执 version 追平本地，杜绝「各端各自 +1 互相拒收」。
   *
   * 来源校验取代焦点比对（加固）：
   * 「上报焦点」与「发布补丁」是两条独立 IPC，快速操作时补丁可能先到，
   * 原先拿 patch.sourcePaneId 比对 focusedPaneId 会把本窗刚画的线误判为
   * 非焦点窗、静默丢线。改为按发送方身份校验——主窗可发主窗自己的格子，
   * 浮窗只能发自己那一格——与消息到达顺序无关。同时谁画线谁聚焦，
   * 让焦点高亮与实际操作一致。
   */
  ipcMain.handle(IPC.DRAWINGS_PATCH, (e, patch: DrawingPatch): DrawingsPatchResult => {
    if (!patch || typeof patch.sourcePaneId !== 'string' || !patch.sourcePaneId) {
      return { ok: false }
    }
    // 载荷形状校验：避免畸形补丁把权威缓存写成不是数组的东西
    if (patch.op === 'replace' && !Array.isArray(patch.drawings)) return { ok: false }
    if ((patch.op === 'add' || patch.op === 'update') && !patch.drawing) return { ok: false }
    if (patch.op === 'remove' && typeof patch.id !== 'string') return { ok: false }
    if (
      patch.op !== 'replace' &&
      patch.op !== 'clear' &&
      patch.op !== 'add' &&
      patch.op !== 'update' &&
      patch.op !== 'remove'
    ) {
      return { ok: false }
    }

    // 来源校验：主窗可发任意主窗格子（'main' / 副窗 id）；浮窗只能发自己
    if (!isMainSender(e.sender) && !manager.isSenderPane(e.sender.id, patch.sourcePaneId)) {
      return { ok: false }
    }
    // 谁画线谁聚焦：焦点高亮跟着实际操作走；setFocus 内部去重，不会重复广播
    manager.setFocus(patch.sourcePaneId)

    // 分配权威版本（各端传进来的 version 一律忽略）
    const v = ++drawingsCache.version
    if (patch.op === 'replace') {
      const owners =
        patch.owners && typeof patch.owners === 'object' && !Array.isArray(patch.owners)
          ? patch.owners
          : {}
      drawingsCache = { drawings: patch.drawings, version: v, owners }
    } else if (patch.op === 'clear') {
      drawingsCache = { drawings: [], version: v, owners: {} }
    } else {
      // add/update/remove：真源合并仍在各端按 id 做，这里推进版本并保留缓存
      drawingsCache = { ...drawingsCache, version: v }
    }
    const authoritative: DrawingPatch =
      patch.op === 'replace'
        ? { ...patch, version: v, owners: drawingsCache.owners }
        : { ...patch, version: v }

    // 转发给主窗口（弹窗发起时才需要；主窗发起时自身已是真源，靠回执追平版本）
    if (!isMainSender(e.sender)) {
      const main = getMainWindow()
      if (main && !main.isDestroyed()) main.webContents.send(IPC.DRAWINGS_PATCH_BROADCAST, authoritative)
    }
    // 广播给所有弹窗（发布弹窗自己按 sourcePaneId 忽略）
    manager.broadcastDrawingsPatch(authoritative)
    return { ok: true, version: v }
  })

  /** 按版本号取画线全量：新窗口或版本落后时用（拿到的是权威版本） */
  ipcMain.handle(IPC.DRAWINGS_GET, () => drawingsCache)

  /**
   * 焦点上报：任意窗取得焦点时调用。主窗内切格子、浮窗 focus 都走这里。
   * 主进程记录后广播给所有窗（含主窗），用于焦点高亮 + 画线广播源门控。
   */
  // 清空绘图跨窗转发：主窗工具栏在焦点为浮窗时请求 → 单投到该浮窗执行本地清空
  ipcMain.on(IPC.CLEAR_POPUP_DRAWINGS, (_e, paneId: string) => {
    if (!isMainSender(_e.sender)) return
    if (!paneId || typeof paneId !== 'string') return
    manager.sendToPane(paneId as never, IPC.CLEAR_POPUP_DRAWINGS_EXEC)
  })

  ipcMain.on(IPC.FOCUS_PANE_REPORT, (_e, paneId: string) => {
    if (!paneId || typeof paneId !== 'string') return
    manager.setFocus(paneId)
  })

  /**
   * bug15③：十字线时刻+周期宽度上报 → 广播给除发起窗外的所有窗。
   * 同窗格子不走这条（渲染进程内 pub-sub 直连）；rAF 节流在发起端，这里只转发。
   */
  ipcMain.on(IPC.CROSSHAIR_TIME_REPORT, (e, time: number | null, source: string, span: number) => {
    if (typeof source !== 'string' || typeof span !== 'number') return
    for (const win of BrowserWindow.getAllWindows()) {
      if (win.isDestroyed() || win.webContents === e.sender) continue
      win.webContents.send(IPC.CROSSHAIR_TIME_BROADCAST, time, source, span)
    }
  })

  // ----- 弹窗格子状态回写（fire-and-forget，丢一帧不致命） -----
  ipcMain.on(IPC.SYNC_PANE_STATE, (e, paneId: string, state: unknown) => {
    if (isMainSender(e.sender)) return
    manager.forwardPaneState(paneId, state)
  })

  // ----- 浮窗画线工具上报：主窗是全局武装态的唯一真源 -----
  ipcMain.on(IPC.DRAWING_TOOL_REPORT, (e, tool: unknown) => {
    if (isMainSender(e.sender)) return
    const value = typeof tool === 'string' ? tool : null
    const main = getMainWindow()
    if (main && !main.isDestroyed()) main.webContents.send(IPC.DRAWING_TOOL_REPORT, value)
  })

  // ----- bug16：锁定绘图上报（浮窗 → 主窗，真源在主窗 store，经快照回显） -----
  ipcMain.on(IPC.LOCK_DRAWINGS_REPORT, (e, on: unknown) => {
    if (isMainSender(e.sender)) return
    const main = getMainWindow()
    if (main && !main.isDestroyed()) main.webContents.send(IPC.LOCK_DRAWINGS_REPORT, !!on)
  })

  // ----- 全部隐藏绘图上报表（浮窗 → 主窗，真源在主窗 store，经快照回显） -----
  ipcMain.on(IPC.HIDE_DRAWINGS_REPORT, (e, on: unknown) => {
    if (isMainSender(e.sender)) return
    const main = getMainWindow()
    if (main && !main.isDestroyed()) main.webContents.send(IPC.HIDE_DRAWINGS_REPORT, !!on)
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

  // ----- 回放指令中继（V25，三段式，与下单意图同一拓扑） -----
  // 浮窗按 Enter / Shift+→ / T / ↑↓ / Esc 发指令 → 主进程 → 主窗执行 → 回执。
  // 真源仍是主窗 store；回放指令不碰备注状态（V25 冲 5）。
  let replaySeq = 0
  const pendingReplay = new Map<number, (result: OrderResult) => void>()

  ipcMain.handle(IPC.REPLAY_COMMAND_SUBMIT, async (e, cmd: ReplayCommand) => {
    const main = getMainWindow()
    if (!main || main.isDestroyed()) return { ok: false, error: '主窗口已关闭' }
    if (isMainSender(e.sender)) return { ok: false, error: '主窗口请本地执行回放' }
    if (!cmd || typeof cmd.type !== 'string') return { ok: false }

    const id = ++replaySeq
    return new Promise<OrderResult>((resolve) => {
      pendingReplay.set(id, resolve)
      main.webContents.send(IPC.REPLAY_COMMAND_EXECUTE, id, cmd)
      setTimeout(() => {
        if (!pendingReplay.has(id)) return
        pendingReplay.delete(id)
        resolve({ ok: false, error: '主窗口执行超时' })
      }, 10000)
    })
  })

  ipcMain.on(IPC.REPLAY_COMMAND_RESULT, (e, id: number, result: OrderResult) => {
    if (!isMainSender(e.sender)) return
    const p = pendingReplay.get(id)
    if (!p) return
    pendingReplay.delete(id)
    p(result ?? { ok: false })
  })

  // ----- 指标操作中继（三段式，复用下单意图拓扑） -----
  // 主窗口把指标增删改发给指定浮窗执行；主进程按 paneId 单投，不广播，
  // 各窗指标互不影响。失败时带 reason，让主窗显示准确文案而非一律「副图上限」。
  type IndicatorFailReason =
    | 'not-main'
    | 'bad-request'
    | 'no-pane'
    | 'undelivered'
    | 'timeout'
    | 'limit'
    | 'invalid-command'
  type IndicatorResult = { ok: boolean; reason?: IndicatorFailReason }
  const fail = (reason: IndicatorFailReason): IndicatorResult => ({ ok: false, reason })
  let indicatorSeq = 0
  const pendingIndicator = new Map<number, (result: IndicatorResult) => void>()

  ipcMain.handle(
    IPC.INDICATOR_COMMAND,
    (e, payload: { paneId: string; kind: 'overlay' | 'sub'; cmd: unknown }): IndicatorResult | Promise<IndicatorResult> => {
      // 只接受主窗口发起；浮窗内的指标操作走本地 + pushPaneState，不绕这里
      if (!isMainSender(e.sender)) return fail('not-main')
      if (!payload || typeof payload.paneId !== 'string' || !payload.paneId) return fail('bad-request')
      if (!manager.has(payload.paneId)) return fail('no-pane')

      const id = ++indicatorSeq
      return new Promise<IndicatorResult>((resolve) => {
        pendingIndicator.set(id, resolve)
        const delivered = manager.sendToPane(
          payload.paneId,
          IPC.INDICATOR_COMMAND_EXEC,
          id,
          payload
        )
        if (!delivered) {
          pendingIndicator.delete(id)
          resolve(fail('undelivered'))
          return
        }
        // 兜底：浮窗卡住也不让主窗永远悬着
        setTimeout(() => {
          if (!pendingIndicator.has(id)) return
          pendingIndicator.delete(id)
          resolve(fail('timeout'))
        }, 10000)
      })
    }
  )

  ipcMain.on(
    IPC.INDICATOR_COMMAND_RESULT,
    (e, id: number, result: { ok?: boolean; reason?: IndicatorFailReason }) => {
      if (isMainSender(e.sender)) return
      const p = pendingIndicator.get(id)
      if (!p) return
      pendingIndicator.delete(id)
      // 浮窗回执 ok:false 目前只有「副图上限」一种来源（applyIndicatorOp 的 add 超上限），
      // 故归类为 limit；若浮窗将来带回 reason 则透传。
      p(result.ok ? { ok: true } : result.reason ? fail(result.reason) : fail('limit'))
    }
  )

  // ----- 画线同步开关中继（三段式，复用下单意图拓扑） -----
  // 浮窗点链环 → 主进程 → 主窗执行 toggleDrawingSync → 回执。
  // 开关真源仍在主窗 store；bug7 B3 废弃 bug5 D4，请求不再带画线快照——
  // 开关切换不回溯改变任何已有线的归属，私有线永不并入共享池。
  let syncToggleSeq = 0
  const pendingSyncToggle = new Map<number, (result: { ok: boolean }) => void>()

  ipcMain.handle(IPC.SYNC_TOGGLE_REQUEST, (e, payload: { paneId: string }) => {
    // 只接受浮窗发起；主窗有本地入口，不绕这里
    if (isMainSender(e.sender)) return { ok: false }
    if (!payload || typeof payload.paneId !== 'string' || !payload.paneId) return { ok: false }
    const main = getMainWindow()
    if (!main || main.isDestroyed()) return { ok: false }

    const id = ++syncToggleSeq
    return new Promise<{ ok: boolean }>((resolve) => {
      pendingSyncToggle.set(id, resolve)
      main.webContents.send(IPC.SYNC_TOGGLE_EXECUTE, id, payload)
      // 兜底：主窗口卡住也不让浮窗永远悬着
      setTimeout(() => {
        if (!pendingSyncToggle.has(id)) return
        pendingSyncToggle.delete(id)
        resolve({ ok: false })
      }, 10000)
    })
  })

  ipcMain.on(IPC.SYNC_TOGGLE_RESULT, (e, id: number, result: { ok?: boolean }) => {
    if (!isMainSender(e.sender)) return
    const p = pendingSyncToggle.get(id)
    if (!p) return
    pendingSyncToggle.delete(id)
    p({ ok: !!result?.ok })
  })
}
