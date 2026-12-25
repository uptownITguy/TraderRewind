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
/**
 * 复核 P1：暂停且回放时钟未变时，跳过 build + JSON.stringify。
 * 只做「快速跳过」——不枚举快照字段判断变化（快照有 40+ 字段，枚举易漏同步），
 * 而是用短周期兜底强制全量比对，保证任何字段变化最多 500ms 内同步。
 */
const FULL_CHECK_MS = 500

/** 决定「可以跳过本轮」的最轻量信号：这几个是回放推进的必要条件 */
function replayClockKey(snap: ReplaySnapshot): string {
  return `${snap.cursorTime}|${snap.playing}|${snap.barsPerSec}|${snap.stepTf}`
}

export function useSyncPublisher(build: () => ReplaySnapshot): void {
  const buildRef = useRef(build)
  buildRef.current = build
  const lastJsonRef = useRef<string>('')
  const lastClockRef = useRef<string>('')
  const lastFullCheckRef = useRef(0)
  /** 有弹窗开着才推；没有弹窗时连 build 都不做 */
  const activeRef = useRef(false)

  useEffect(() => {
    const pushNow = (forceFull: boolean): void => {
      try {
        const snap = buildRef.current()
        const key = replayClockKey(snap)
        const now = Date.now()
        // 快路径：回放时钟没变、且未到兜底周期 → 跳过本轮 JSON.stringify。
        // build 只读 store 拼对象（廉价），stringify 才是大盘点的主要开销。
        // 兜底周期保证任何非时钟字段变化最多 500ms 内被全量比对捕获，不漏同步。
        if (
          !forceFull &&
          key === lastClockRef.current &&
          now - lastFullCheckRef.current < FULL_CHECK_MS &&
          lastJsonRef.current !== ''
        ) {
          return
        }
        const json = JSON.stringify(snap)
        lastFullCheckRef.current = now
        lastClockRef.current = key
        if (json === lastJsonRef.current) return
        lastJsonRef.current = json
        // perf：直接传 snap 对象，省掉一次完整 JSON.parse（stringify 仅用于比对）
        void window.api.pushSyncState(snap)
      } catch {
        // 快照构建失败不打断回放，下一帧再试
      }
    }

    // 弹窗生命周期：有弹窗才广播，全关了停推
    const offPopup = window.api.onPopupEvent((ev: { kind: string }) => {
      if (ev.kind === 'opened') {
        activeRef.current = true
        lastJsonRef.current = '' // 强制补推一帧，新弹窗立刻有画面
        pushNow(true)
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
      if (activeRef.current) pushNow(false)
    }, PUSH_INTERVAL_MS)

    return () => {
      clearInterval(timer)
      offPopup()
    }
  }, [])
}
