// ============================================================
// TraderRewind — 图表窗格恒定窗口状态（主窗 / 分屏 / 浮窗同构）
//
// 数据源：主窗 store 全量 bars（紧凑底座 + 惰性视图），指标按全量精确计算后切片。
// 仅把喂给 LWC 的 K 线与指标线限制在恒定窗口内，缩放/拖拽重绘 O(窗口)。
//
// 窗口规则（V2 §3.3 + 十轮审查 BUG-1/2/4/6）：
//   · 跟随游标：右界锚 fullCount，基础跨度 2300（2000 可视 + 300 缓冲）；
//     回放推进每超过 3300 根右滑一页，避免每根 K 线全量 setData。
//   · 左补右删 loadOlder：左移 1000 根、右界不超 from + 3300；到内存最左端时
//     通过 onNeedOlderHistory 从 SQLite 补载更早历史（可一直翻到数据库第一根）。
//   · 右补左删 loadNewer：历史区间内向右平滑浏览，不再误弹回最新一根。
//   · 回看锁：loadOlder / loadNewer / jumpToTime 后暂停跟随，窗口真含最新一根
//     且用户滚到右端才恢复跟随（setFollowLive）。
//   · 前置补载后按时间锚点自动平移窗口下标，视野一格不跳。
// ============================================================

import { useCallback, useMemo, useRef, useState } from 'react'
import { indexAtTime, type Bar } from '@shared/utils/timeframe'

/** 可视基准根数（与浮窗 popupWindowBars 默认 2000 对齐） */
export const PANE_VISIBLE_BARS = 2000
/** 缓冲/指标预热根数（与浮窗 WARMUP_BARS 对齐） */
export const PANE_WARMUP_BARS = 300
/** 左翻/右滑一页的根数（与浮窗 PAGE_STEP 对齐） */
export const PANE_PAGE_STEP = 1000
/** 基础窗口跨度：2000 + 300 */
export const PANE_BASE_SPAN = PANE_VISIBLE_BARS + PANE_WARMUP_BARS
/** 窗口跨度上限：基础跨度 + 一页；左补右删时右界按此裁剪 */
export const PANE_MAX_SPAN = PANE_BASE_SPAN + PANE_PAGE_STEP

export interface PaneWindowState {
  /** 全量 bars 中的窗口左下标（含），也是 LWC 逻辑下标 0 对应的全量下标 */
  from: number
  /** 全量 bars 中的窗口右下标（不含） */
  to: number
  /** 窗口身份：翻页变化，供防连环锚点重置 */
  pageId: string
  windowBars: number
  /** 左侧是否还有更早数据（内存更左或数据库更早） */
  hasOlder: boolean
  /** 右侧是否还有更新的已揭示数据 */
  hasNewer: boolean
  /** true = 跟随回放游标；false = 用户回看中，暂停跟随 */
  following: boolean
}

interface Input {
  bars: Bar[]
  /** 已揭示根数 = min(bars.length, cursor + 1) */
  fullCount: number
  /** 会话身份（sessionId:datasetId:timeframe），变化时重置窗口 */
  identity: string
  /** 数据库里是否还有早于 bars[0] 的数据（BUG-1：驱动 SQLite 前置补载） */
  hasDbOlder?: boolean
  /** 到达内存最左端且数据库仍有更早数据时回调，异步补载历史 */
  onNeedOlderHistory?: () => void
}

interface Override {
  from: number
  to: number
}

export function usePaneDataWindow({
  bars,
  fullCount,
  identity,
  hasDbOlder = false,
  onNeedOlderHistory
}: Input) {
  const [override, setOverride] = useState<Override | null>(null)
  const lastIdentityRef = useRef('')
  const prevFirstTimeRef = useRef(bars[0]?.time ?? 0)
  const winRef = useRef<PaneWindowState | null>(null)
  const barsRef = useRef(bars)
  barsRef.current = bars
  const fullCountRef = useRef(fullCount)
  fullCountRef.current = fullCount
  const onNeedOlderHistoryRef = useRef(onNeedOlderHistory)
  onNeedOlderHistoryRef.current = onNeedOlderHistory

  const firstTime = bars[0]?.time ?? 0

  // BUG-1：前置补载后 bars[0].time 变早，窗口按时间锚点整体右移 shift，视野锁死
  if (identity !== lastIdentityRef.current) {
    lastIdentityRef.current = identity
    prevFirstTimeRef.current = firstTime
    if (override !== null) setOverride(null)
  } else if (firstTime > 0 && prevFirstTimeRef.current > firstTime) {
    const shift = indexAtTime(bars, prevFirstTimeRef.current)
    if (shift > 0) {
      const cur = winRef.current
      setOverride(cur ? { from: cur.from + shift, to: cur.to + shift } : null)
    }
    prevFirstTimeRef.current = firstTime
  }

  const win = useMemo<PaneWindowState | null>(() => {
    if (fullCount <= 0) return null
    let from: number
    let to: number
    let following: boolean
    if (override) {
      from = Math.max(0, Math.min(override.from, Math.max(0, fullCount - 1)))
      to = Math.min(fullCount, Math.max(from + 1, override.to))
      following = false
    } else {
      to = fullCount
      from = Math.max(0, to - PANE_BASE_SPAN)
      // 跟随推进超过上限时右滑一页（低频全量 setData，多数 tick 走增量 update）
      if (to - from > PANE_MAX_SPAN) from = to - PANE_BASE_SPAN
      following = true
    }
    return {
      from,
      to,
      pageId: `${identity}:${from}:${to}`,
      windowBars: PANE_VISIBLE_BARS,
      hasOlder: from > 0 || hasDbOlder,
      hasNewer: to < fullCount,
      following
    }
  }, [fullCount, override, identity, hasDbOlder])
  winRef.current = win

  /** 向左补一页更早数据；保持窗口长度恒定，右界跟着裁剪（左补右删） */
  const loadOlder = useCallback((): boolean => {
    const cur = winRef.current
    if (!cur) return false
    if (cur.from <= 0) {
      // BUG-1：已到内存最左端，向 SQLite 补载更早历史（存在性由 hasOlder 判定）
      if (hasDbOlder) onNeedOlderHistoryRef.current?.()
      return false
    }
    const from = Math.max(0, cur.from - PANE_PAGE_STEP)
    const to = Math.min(fullCountRef.current, from + PANE_MAX_SPAN)
    if (from === cur.from && to === cur.to) return false
    setOverride({ from, to })
    return true
  }, [hasDbOlder])

  /** BUG-2：向右补一页更新数据（右补左删），允许在历史区间内平滑向右浏览 */
  const loadNewer = useCallback((): boolean => {
    const cur = winRef.current
    const total = fullCountRef.current
    if (!cur || cur.to >= total) return false
    const to = Math.min(total, cur.to + PANE_PAGE_STEP)
    const from = Math.max(0, to - PANE_MAX_SPAN)
    if (to >= total) {
      // 真的追上了全量最新末端，才解除回看锁恢复跟随
      setOverride(null)
      return true
    }
    setOverride({ from, to })
    return true
  }, [])

  /** 定位到指定时间：把窗口原子切到目标附近（点击历史订单定位用） */
  const jumpToTime = useCallback((t: number): boolean => {
    const list = barsRef.current
    if (list.length === 0 || t <= 0) return false
    const idx = indexAtTime(list, t)
    const half = Math.floor(PANE_BASE_SPAN / 2)
    let to = Math.min(fullCountRef.current, Math.max(1, idx + half))
    let from = Math.max(0, to - PANE_BASE_SPAN)
    to = Math.min(fullCountRef.current, from + PANE_BASE_SPAN)
    setOverride({ from, to })
    return true
  }, [])

  /** 用户滚回右端（atLiveEdge）且窗口包含最新一根时解除回看锁 */
  const setFollowLive = useCallback((live: boolean): void => {
    if (live) setOverride(null)
  }, [])

  return { win, loadOlder, loadNewer, jumpToTime, setFollowLive }
}
