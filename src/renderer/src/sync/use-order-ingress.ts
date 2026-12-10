// ============================================================
// TraderRewind — 下单意图入口（主窗口专用，意图中继的执行端）
//
// 挂进 TrainingPane。弹窗发来的每个 OrderIntent 在这里映射成
// training-store 的既有 action —— store 本身一行不动，执行语义与
// 主窗口本地操作完全同一条路。
// ============================================================

import { useEffect, useRef } from 'react'
import type { OrderIntent, OrderResult } from '@shared/types/multi-window'
import { useTrainingStore } from '../stores/training-store'

export interface OrderIngressOptions {
  /**
   * 票面（orderDraft）与相关 UI 状态都在 TrainingPane 组件里，
   * 这里以回调注入，本模块不碰组件实现细节。
   */
  armDraft: (side: 'buy' | 'sell') => OrderResult
  adjustDraft: (kind: 'sl' | 'tp', price: number) => void
  confirmDraft: () => OrderResult
  cancelDraft: () => void
  focusTradeByRef: (trade: unknown) => void
  /** V25：浮窗备注草稿回写（真源仍是主窗；返回主窗分配的序号） */
  changeNoteDraft: (note: string, tags: string[]) => OrderResult
  /** V25：浮窗提交备注；withNote=false 与主窗空备注快成交同义 */
  submitNote: (withNote: boolean, note: string, tags: string[]) => OrderResult
  /** V25：只关备注框，不撕待确认单 */
  closeNoteModal: () => void
}

export function useOrderIngress(opts: OrderIngressOptions): void {
  const optsRef = useRef(opts)
  optsRef.current = opts

  useEffect(() => {
    return window.api.onOrderIntent((id: number, rawIntent: OrderIntent) => {
      const store = useTrainingStore.getState()
      const o = optsRef.current
      let result: OrderResult = { ok: true }
      try {
        switch (rawIntent.type) {
          case 'open':
            store.openPosition(rawIntent.side, undefined, undefined, {
              sl: rawIntent.sl,
              tp: rawIntent.tp,
              lot: rawIntent.lot
            })
            break
          case 'close':
            store.closePosition(rawIntent.positionId, (rawIntent.reason as never) ?? 'manual')
            break
          case 'reduce':
            store.reducePosition(rawIntent.positionId, rawIntent.lot)
            break
          case 'closeAll':
            store.closeAllPositions(rawIntent.reason as never)
            break
          case 'closeOldest':
            store.closeOldestPosition(rawIntent.reason as never)
            break
          case 'setSl':
            store.setSl(rawIntent.positionId, rawIntent.price)
            break
          case 'setTp':
            store.setTp(rawIntent.positionId, rawIntent.price)
            break
          case 'selectPosition':
            store.selectPosition(rawIntent.positionId)
            break
          case 'focusTrade':
            o.focusTradeByRef(rawIntent.trade)
            break
          case 'pendingArm':
            result = o.armDraft(rawIntent.side)
            break
          case 'pendingAdjust':
            // 先止损、再止盈：和主窗口 setPendingRisk 的顺序约束一致
            if (rawIntent.sl != null) o.adjustDraft('sl', rawIntent.sl)
            if (rawIntent.tp != null) o.adjustDraft('tp', rawIntent.tp)
            break
          case 'pendingConfirm':
            result = o.confirmDraft()
            break
          case 'pendingCancel':
            o.cancelDraft()
            break
          case 'noteDraftChange':
            result = o.changeNoteDraft(rawIntent.note, rawIntent.tags)
            break
          case 'noteSubmit':
            result = o.submitNote(rawIntent.withNote, rawIntent.note, rawIntent.tags)
            break
          case 'closeNoteModal':
            o.closeNoteModal()
            break
          default:
            result = { ok: false, error: `未知意图: ${(rawIntent as { type: string }).type}` }
        }
      } catch (e) {
        result = { ok: false, error: e instanceof Error ? e.message : String(e) }
      }
      window.api.replyOrderIntent(id, result)
    })
  }, [])
}
