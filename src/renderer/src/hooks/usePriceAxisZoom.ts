// ============================================================
// TraderRewind — 主图右轴滚轮 Y 轴缩放（F3 / B1）
//
// 仅对主图 pane 0 的右侧价格轴生效：指针落在宿主元素右侧 AXIS_HIT_PX 像素带内时，
// 滚轮只改价格可见范围（setVisibleRange），不改时间轴、不改 K 线根数。
// 命中判定不依赖 priceScale().width()（LWC 对非默认轴返回 0），用固定像素带更稳。
// setVisibleRange 内部会自动关闭 autoScale（`lightweight-charts.development.mjs:12518`），
// 因此缩放后必须用 rAF 节流合并同一帧的多次 wheel，并在回放越界时恢复自动缩放。
// ============================================================

import { useEffect, useRef, type RefObject } from 'react'
import type { IChartApi, ISeriesApi, UTCTimestamp } from 'lightweight-charts'

/** 右轴命中带宽度（px）。比真实价格轴略宽，保证刻度数字区域可命中。 */
const AXIS_HIT_PX = 56
/** 每格滚轮的缩放系数基准 */
const STEP = 1.12
/** 单次缩放系数上下限 */
const MIN_FACTOR = 0.5
const MAX_FACTOR = 2.0

interface Options {
  containerRef: RefObject<HTMLDivElement | null>
  chartRef: RefObject<IChartApi | null>
  seriesRef: RefObject<ISeriesApi<'Candlestick'> | null>
  /** 拖拽持仓线等场景下返回 true，跳过本轮滚轮接管 */
  shouldIgnore?: () => boolean
  enabled?: boolean
}

export function usePriceAxisZoom({
  containerRef,
  chartRef,
  seriesRef,
  shouldIgnore,
  enabled = true
}: Options): void {
  /**
   * V26.1：shouldIgnore 是宿主每次渲染新建的 inline 箭头，直接进依赖数组会让
   * 每次重渲染都 cleanup（cancelAnimationFrame 丢掉尚未执行的滚轮缩放）。
   * 用 ref 转发后 effect 只按 enabled 重建，回调始终读最新值。
   */
  const shouldIgnoreRef = useRef(shouldIgnore)
  shouldIgnoreRef.current = shouldIgnore

  useEffect(() => {
    if (!enabled) return
    const host = containerRef.current
    if (!host) return

    let pendingDelta = 0
    let pendingClientY = 0
    let rafId = 0

    const flush = (): void => {
      rafId = 0
      const chart = chartRef.current
      const series = seriesRef.current
      if (!chart || !series) return

      const scale = series.priceScale()
      const range = scale.getVisibleRange()
      if (!range || typeof range.from !== 'number' || typeof range.to !== 'number') return

      const rect = host.getBoundingClientRect()
      // 鼠标 Y 在图表高度中的比例作为缩放锚点（0=顶，1=底）
      const r = Math.min(1, Math.max(0, (pendingClientY - rect.top) / Math.max(1, rect.height)))
      const anchor = range.from + (range.to - range.from) * r

      // deltaY>0 = 向下滚 = 缩小价格范围（看得更多）；反之放大
      const steps = pendingDelta / 100
      let factor = Math.pow(STEP, steps)
      factor = Math.min(MAX_FACTOR, Math.max(MIN_FACTOR, factor))

      const span = range.to - range.from
      if (!(span > 0)) return
      let newFrom = anchor - (anchor - range.from) * factor
      let newTo = anchor + (range.to - anchor) * factor
      if (newFrom >= newTo) return

      scale.setVisibleRange({ from: newFrom, to: newTo })
      pendingDelta = 0
    }

    const onWheel = (e: WheelEvent): void => {
      // 拖拽持仓线时不接管滚轮（走 ref，避免 effect 因 inline 回调反复重建）
      if (shouldIgnoreRef.current?.()) return
      const rect = host.getBoundingClientRect()
      // F3/B1：只认右侧固定命中带；K 线区与指标轴交还库默认行为
      if (e.clientX < rect.right - AXIS_HIT_PX) return
      e.preventDefault()
      e.stopPropagation()
      pendingDelta += e.deltaY
      pendingClientY = e.clientY
      if (!rafId) rafId = requestAnimationFrame(flush)
    }

    // capture + passive:false：先于 lightweight-charts 处理，且能 preventDefault
    host.addEventListener('wheel', onWheel, { capture: true, passive: false })
    return () => {
      host.removeEventListener('wheel', onWheel, { capture: true } as EventListenerOptions)
      if (rafId) cancelAnimationFrame(rafId)
    }
  }, [containerRef, chartRef, seriesRef, enabled])
}

/**
 * V28/D2：回放越界时「跟随但不改变缩放」。
 *
 * 与旧版（越界就 setAutoScale(true)）不同：
 *  - Auto 模式（getVisibleRange() 为 null）交 LWC 原生跟随，不动；
 *  - Manual 模式越界时只做**等距平移**——跨度不变、缩放比例不变、
 *    autoScale 仍为 false（setVisibleRange 内部只会 setAutoScale(false)，
 *    不会再切回 Auto）。这样 A 按钮状态、用户手动缩放都被保留。
 *
 * 在每一帧数据推进后调用；返回 true 表示范围被平移，调用方据此决定重绘。
 */
export function followPriceOnReveal(
  series: ISeriesApi<'Candlestick'> | null,
  revealTime: UTCTimestamp | null
): boolean {
  if (!series || revealTime == null) return false
  const scale = series.priceScale()
  /**
   * Auto 模式：LWC 原生跟随，绝不能插手。
   *
   * 必须用 options().autoScale 判断模式，不能用 getVisibleRange() 是否为 null：
   * LWC 在 autoScale=true 时也会算出并返回一个 priceRange（网格要画），
   * 用它判模式会把 Auto 误当 Manual，进而走到下面的 setVisibleRange —— 而
   * setVisibleRange 内部会 setAutoScale(false)，直接把用户刚点亮的 Auto 关掉。
   * 实测：主图开着 Auto，点一下浮窗使主图失焦、本 effect 重跑，最新价越过
   * 可视上界就触发平移，Auto 被静默关掉（用户反馈"点浮窗后自动缩放丢失"）。
   */
  if (scale.options().autoScale) return false
  const range = scale.getVisibleRange()
  if (!range) return false
  const data = series.data()
  if (!data.length) return false
  const last = data[data.length - 1] as { value?: number; close?: number }
  const lastPrice = typeof last?.close === 'number' ? last.close : last?.value
  if (typeof lastPrice !== 'number') return false

  const span = range.to - range.from
  if (!(span > 0)) return false
  let { from, to } = range
  // 越界时平移整段，留 5% 余量让最新价落进视野；跨度严格不变
  if (lastPrice > to) {
    const d = lastPrice - to + span * 0.05
    from += d
    to += d
  } else if (lastPrice < from) {
    const d = from - lastPrice + span * 0.05
    from -= d
    to -= d
  } else {
    return false
  }
  scale.setVisibleRange({ from, to })
  return true
}
