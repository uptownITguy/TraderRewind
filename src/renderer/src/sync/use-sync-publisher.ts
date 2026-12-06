// ============================================================
// TraderRewind — 回放快照发布器（主窗口专用）
//
// 轮询式比对（150ms）：training-store 任何字段变了都反映到快照 JSON，
// 变了才推。不精确订阅具体字段 —— 快照字段以后增删也不用改这里。
// 弹窗打开瞬间主进程会通知主窗口，publisher 立即补推一帧。
// ============================================================

import { useEffect, useRef } from 'react'
import type { ReplaySnapshot } from '@shared/types/multi-window'

const PUSH_INTERVAL_MS = 150

export function useSyncPublisher(build: () => ReplaySnapshot): void {
  const buildRef = useRef(build)
  buildRef.current = build
  const lastJsonRef = useRef<string>('')
  /** 有弹窗开着才推；没有弹窗时连 build 都不做 */
  const activeRef = useRef(false)

  useEffect(() => {
    const pushNow = (): void => {
      try {
        const snap = buildRef.current()
        const json = JSON.stringify(snap)
        if (json === lastJsonRef.current) return
        lastJsonRef.current = json
        void window.api.pushSyncState(JSON.parse(json))
      } catch {
        // 快照构建失败不打断回放，下一帧再试
      }
    }

    // 弹窗生命周期：有弹窗才广播，全关了停推
    const offPopup = window.api.onPopupEvent((ev: { kind: string }) => {
      if (ev.kind === 'opened') {
        activeRef.current = true
        lastJsonRef.current = '' // 强制补推一帧，新弹窗立刻有画面
        pushNow()
      } else if (ev.kind === 'closed') {
        void window.api.popupList().then((list: string[]) => {
          activeRef.current = list.length > 0
        })
      }
    })
    void window.api.popupList().then((list: string[]) => {
      activeRef.current = list.length > 0
    })

    const timer = setInterval(() => {
      if (activeRef.current) pushNow()
    }, PUSH_INTERVAL_MS)

    return () => {
      clearInterval(timer)
      offPopup()
    }
  }, [])
}
