// ============================================================
// TraderRewind — 成交连线专用坐标映射（主图 / 副窗 / 浮窗共用）
//
// 为什么单独一份：成交连线要画在「开仓时刻 × 开仓价」到「平仓时刻 × 平仓价」上，
// 而成交时间（原始时间戳）几乎不会正好落在 K 线的时间点上（聚合后是桶起点），
// 所以必须自己插值。以前主图和副窗各写了一份，一个外推、一个钳位，缩放/切周期
// 之后两端落点就不一样，看起来就是「线飘到 K 线外面」。
//
// 统一口径：
//   · 端点落在首根之前 / 最后一根之后 → 返回 null，整笔不画；
//   · 中间的成交时间 → 用相邻两根的「真实坐标」线性插值，不取整根、不吸附；
//   · priceToY 校验有限值。
// 只服务成交连线；画线工具仍走各窗口自己的 buildMapping（主图要在未来区外推）。
// ============================================================

import type { IChartApi, ISeriesApi, UTCTimestamp } from 'lightweight-charts'
import type { Bar } from '../../stores/training-store'
import type { ChartMapping } from './drawings'

export interface TradeMappingInput {
  chart: IChartApi
  series: ISeriesApi<'Candlestick'>
  bars: Bar[]
}

/**
 * 成交连线的坐标映射（只实现 drawTrades 真正用到的 timeToX / priceToY）。
 * xToTime / yToPrice 给的是本窗口的常规换算 —— drawTrades 不会调用它们，
 * 填上是为了让返回值满足 ChartMapping 接口，避免两边再各写一份空壳。
 */
export function buildTradeMapping({ chart, series, bars }: TradeMappingInput): ChartMapping {
  const ts = chart.timeScale()

  const timeToX = (time: number): number | null => {
    const n = bars.length
    if (n === 0) return null

    // 端点越界（还没揭示 / 首根之前）：不画，也绝不钳到边界上硬画。
    // 这正是以前「线飘到 K 线右侧空白区」的来源。
    if (time < bars[0].time || time > bars[n - 1].time) return null

    const c = ts.timeToCoordinate(time as UTCTimestamp)
    if (c != null && Number.isFinite(c as number)) return c as number

    // 单根 K 线：没有相邻两根可插值，只用它自己的坐标
    if (n === 1) {
      const x0 = ts.timeToCoordinate(bars[0].time as UTCTimestamp)
      return x0 == null || !Number.isFinite(x0 as number) ? null : (x0 as number)
    }

    // 二分找相邻两根（含端点命中）：a.time <= time <= b.time
    let lo = 0
    let hi = n - 1
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1
      if (bars[mid].time <= time) lo = mid
      else hi = mid
    }
    const xa = ts.timeToCoordinate(bars[lo].time as UTCTimestamp)
    const xb = ts.timeToCoordinate(bars[hi].time as UTCTimestamp)
    if (xa == null || xb == null || !Number.isFinite(xa as number) || !Number.isFinite(xb as number)) {
      return null
    }
    const span = bars[hi].time - bars[lo].time
    const frac = span > 0 ? (time - bars[lo].time) / span : 0
    return (xa as number) + ((xb as number) - (xa as number)) * frac
  }

  const priceToY = (price: number): number | null => {
    const c = series.priceToCoordinate(price)
    return c == null || !Number.isFinite(c as number) ? null : (c as number)
  }

  const xToTime = (x: number): number | null => {
    const t = ts.coordinateToTime(x)
    return t == null ? null : Number(t)
  }

  const yToPrice = (y: number): number | null => {
    const p = series.coordinateToPrice(y)
    return p == null || !Number.isFinite(p as number) ? null : (p as number)
  }

  return { timeToX, priceToY, xToTime, yToPrice }
}
