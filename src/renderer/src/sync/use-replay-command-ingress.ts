// ============================================================
// TraderRewind — 回放指令入口（主窗口专用，V25 三段式中继执行端）
//
// 浮窗的 Enter / Shift+→ / T / ↑↓ / Esc 不直接改 store，统一封装成
// ReplayCommand 经主进程中继给主窗，在这里映射成 TrainingPane 的
// 既有函数。执行语义与主窗口本地热键完全同一条路。
// ============================================================

import { useEffect, useRef } from 'react'
import type { ReplayCommand, OrderResult } from '@shared/types/multi-window'

export interface ReplayCommandIngressOptions {
  /** 播放 / 暂停，并把浮窗周期写进 store（主窗本地 Enter 会归零） */
  togglePlayWithStep: (stepSeconds: number, tf: string) => OrderResult
  /** 单步前进：tf 为发起窗周期，日历周期由主窗现算下一根桶末尾 */
  advanceOnceByStep: (stepSeconds: number, tf: string) => OrderResult
  /** 单步回退：与 advanceOnceByStep 对称，按成交时间回滚订单 */
  retreatOnceByStep: (stepSeconds: number, tf: string) => OrderResult
  nextWindow: () => OrderResult
  lotStep: (dir: 1 | -1, big: boolean) => OrderResult
  clearFocus: () => void
  /** 浮窗工具栏请求：全局删除所有绘图 / 所有指标 */
  eraseAllDrawings: () => void
  eraseAllIndicators: () => void
  /** 浮窗倍速按钮：设置主窗全局倍速 */
  setSpeed: (speed: number) => void
}

export function useReplayCommandIngress(opts: ReplayCommandIngressOptions): void {
  const optsRef = useRef(opts)
  optsRef.current = opts

  useEffect(() => {
    return window.api.onReplayCommand((id: number, raw: ReplayCommand) => {
      const o = optsRef.current
      let result: OrderResult = { ok: true }
      try {
        switch (raw?.type) {
          case 'togglePlay':
            result = o.togglePlayWithStep(raw.stepSeconds, raw.tf)
            break
          case 'nextBar':
            result = o.advanceOnceByStep(raw.stepSeconds, raw.tf)
            break
          case 'prevBar':
            result = o.retreatOnceByStep(raw.stepSeconds, raw.tf)
            break
          case 'nextWindow':
            result = o.nextWindow()
            break
          case 'lotStep':
            result = o.lotStep(raw.dir, raw.big)
            break
          case 'clearFocus':
            o.clearFocus()
            break
          case 'eraseAllDrawings':
            o.eraseAllDrawings()
            break
          case 'eraseAllIndicators':
            o.eraseAllIndicators()
            break
          case 'setSpeed':
            o.setSpeed(raw.speed)
            break
          default:
            result = { ok: false, error: `未知回放指令: ${(raw as { type?: string })?.type}` }
        }
      } catch (e) {
        result = { ok: false, error: e instanceof Error ? e.message : String(e) }
      }
      window.api.replyReplayCommand(id, result)
    })
  }, [])
}
