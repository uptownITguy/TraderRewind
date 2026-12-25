// ============================================================
// TraderRewind — 恒定窗口纯逻辑（主窗 / 分屏 / 浮窗共用）
//
// 从 use-pane-data-window.ts 与 use-popup-data-window.ts 抽出，
// 仅含下标/时间运算，无 React 依赖，供 Vitest 直接覆盖边界场景。
// ============================================================

import { indexAtTime, type Bar } from './timeframe'

/** 可视基准根数（与浮窗 popupWindowBars 默认 2000 对齐） */
export const PANE_VISIBLE_BARS = 2000
/** 缓冲/指标预热根数（与浮窗 WARMUP_BARS 对齐） */
export const PANE_WARMUP_BARS = 300
/** 左翻/右滑一页的根数（与浮窗 PAGE_STEP 对齐） */
export const PANE_PAGE_STEP = 1000
/** 基础窗口跨度：2000 + 300 */
export const PANE_BASE_SPAN = PANE_VISIBLE_BARS + PANE_WARMUP_BARS
/** 窗口跨度上限：基础跨度 + 一页 */
export const PANE_MAX_SPAN = PANE_BASE_SPAN + PANE_PAGE_STEP

export interface WindowRange {
  from: number
  to: number
}

/** 前置补载改变 bars[0].time 后，求旧首根在新数组中的下标平移量 */
export function prependShift(bars: Bar[], prevFirstTime: number): number {
  if (prevFirstTime <= 0 || bars.length === 0) return 0
  return indexAtTime(bars, prevFirstTime)
}

/** 按 shift 平移窗口下标（前置补载后视野锁死同一时间段） */
export function shiftRangeOnPrepend(range: WindowRange, shift: number): WindowRange {
  return { from: range.from + shift, to: range.to + shift }
}

/** 主窗/分屏跟随模式窗口：右界锚 fullCount，超上限时右滑一页 */
export function followWindow(fullCount: number): WindowRange {
  const to = fullCount
  let from = Math.max(0, to - PANE_BASE_SPAN)
  if (to - from > PANE_MAX_SPAN) from = to - PANE_BASE_SPAN
  return { from, to }
}

/** loadOlder（主窗/分屏）：左补右删 */
export function olderWindow(range: WindowRange, total: number): WindowRange {
  const from = Math.max(0, range.from - PANE_PAGE_STEP)
  const to = Math.min(total, from + PANE_MAX_SPAN)
  return { from, to }
}

/** loadNewer（主窗/分屏）：右补左删；null 表示已追上末端应解除跟随锁 */
export function newerWindow(range: WindowRange, total: number): WindowRange | null {
  if (range.to >= total) return null
  const to = Math.min(total, range.to + PANE_PAGE_STEP)
  const from = Math.max(0, to - PANE_MAX_SPAN)
  return { from, to }
}

/**
 * 浮窗 loadOlder：older（严格早于 cur.from）与旧窗口拼接，按 maxBars 右裁。
 * 保留重叠段供时间锚点二分命中，to 与实际末根严格一致。
 */
export function mergeOlderWindow(
  older: Bar[],
  prevBars: Bar[],
  maxBars = PANE_MAX_SPAN
): { bars: Bar[]; from: number; to: number } {
  const merged = older.concat(prevBars)
  const trimmed = merged.length > maxBars ? merged.slice(0, maxBars) : merged
  return {
    bars: trimmed,
    from: trimmed[0]?.time ?? 0,
    to: trimmed[trimmed.length - 1]?.time ?? 0
  }
}

/**
 * 浮窗 loadNewer：左界只右移不倒退；null 表示已追上 targetRight 应解除跟随锁。
 * @param pageStepSec 一页的时间跨度 = PANE_PAGE_STEP * stepSec
 */
export function popupNewerWindow(
  range: WindowRange,
  targetRight: number,
  pageStepSec: number,
  maxSpanSec: number
): WindowRange | null {
  if (range.to >= targetRight) return null
  const to = Math.min(targetRight, range.to + pageStepSec)
  const from = Math.max(range.from, to - maxSpanSec)
  if (from >= range.to && to <= range.to) return null
  return { from, to }
}

/** Worker 窗口切片请求 key（含 configVersion，改指标后强制重发 slice） */
export function buildSliceRequestKey(
  winFrom: number,
  winTo: number,
  visibleCount: number,
  partialKey: string,
  configVersion: number
): string {
  return `${winFrom}:${winTo}:${visibleCount}:${partialKey}:v${configVersion}`
}

/** 主线程校验 Worker 回包是否匹配当前窗口/游标（前缀匹配，忽略 configVersion） */
export function isSliceForCurrentWindow(signature: string, windowSignature: string): boolean {
  return signature.startsWith(`${windowSignature}:v`)
}
