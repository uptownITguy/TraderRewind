// ============================================================
// TraderRewind — 紧凑 K 线底座（每根 6 个 Float64 = 48B）
//
// 与 db-handlers.ts 的 .raw(true) / Float64Array 打包格式完全一致：
//   [time, open, high, low, close, volume] × N
// 72 万根 M1 仅 34.5MB，替代 ~72 万个 JS 对象（省 20~30 倍内存）。
//
// 惰性 Bar 视图（createLazyBarView）让依赖 Bar[] 的同步回放引擎零改动运行：
// 只在索引访问时按需构造单个 Bar 对象，不常驻全量对象数组。
// ============================================================

import { bucketStart, isChartTimeframe, timeframeSeconds, type Bar } from './timeframe'

/** 每根 K 线的 Float64 字段数 */
export const COMPACT_STRIDE = 6

export type CompactBars = Float64Array

/** 直接用 IPC 返回的 ArrayBuffer 建视图（零拷贝） */
export function compactFromBuffer(buffer: ArrayBuffer, count: number): CompactBars {
  return new Float64Array(buffer, 0, Math.max(0, count) * COMPACT_STRIDE)
}

/** 从已有 Float64Array 截取前 count 根 */
export function compactFromView(view: Float64Array, count: number): CompactBars {
  return view.subarray(0, Math.max(0, count) * COMPACT_STRIDE)
}

export function compactLen(c: CompactBars): number {
  return Math.floor(c.length / COMPACT_STRIDE)
}

export function compactTimeAt(c: CompactBars, i: number): number {
  return c[i * COMPACT_STRIDE]
}

export function compactCloseAt(c: CompactBars, i: number): number {
  return c[i * COMPACT_STRIDE + 4]
}

export function compactBarAt(c: CompactBars, i: number): Bar {
  const o = i * COMPACT_STRIDE
  return {
    time: c[o],
    open: c[o + 1],
    high: c[o + 2],
    low: c[o + 3],
    close: c[o + 4],
    volume: c[o + 5]
  }
}

/** 取 [from, to) 的真实 Bar[]（只用于窗口切片，绝不对全量调用） */
export function compactSlice(c: CompactBars, from: number, to: number): Bar[] {
  const n = compactLen(c)
  const s = Math.max(0, Math.min(n, from))
  const e = Math.max(s, Math.min(n, to))
  const out: Bar[] = new Array(e - s)
  for (let i = s; i < e; i++) out[i - s] = compactBarAt(c, i)
  return out
}

/** <= target 的最后一根下标（与 indexAtTime 同口径） */
export function compactIndexAtTime(c: CompactBars, target: number): number {
  const n = compactLen(c)
  let lo = 0
  let hi = n - 1
  let ans = -1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (compactTimeAt(c, mid) <= target) {
      ans = mid
      lo = mid + 1
    } else {
      hi = mid - 1
    }
  }
  return ans
}

/** 第一个 time >= target 的下标（与 firstIndexAtOrAfter 同口径） */
export function compactFirstIndexAtOrAfter(c: CompactBars, target: number): number {
  const n = compactLen(c)
  let lo = 0
  let hi = n - 1
  let ans = n
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (compactTimeAt(c, mid) >= target) {
      ans = mid
      hi = mid - 1
    } else {
      lo = mid + 1
    }
  }
  return ans
}

/**
 * 直接对紧凑 M1 聚合到显示周期（与 aggregateBars 完全同口径）：
 * 桶起点取 bucketStart、high/low 取极值、close 取最后一根、volume 累加。
 */
export function compactAggregate(c: CompactBars, id: string): Bar[] {
  const n = compactLen(c)
  if (n === 0) return []
  if (id === 'M1' || !isChartTimeframe(id)) return compactSlice(c, 0, n)

  const out: Bar[] = []
  let curTime = 0
  let curOpen = 0
  let curHigh = -Infinity
  let curLow = Infinity
  let curClose = 0
  let curVolume = 0
  let has = false

  for (let i = 0; i < n; i++) {
    const o = i * COMPACT_STRIDE
    const time = c[o]
    const open = c[o + 1]
    const high = c[o + 2]
    const low = c[o + 3]
    const close = c[o + 4]
    const vol = c[o + 5]
    const bucket = bucketStart(time, id)
    if (!has || curTime !== bucket) {
      if (has) out.push({ time: curTime, open: curOpen, high: curHigh, low: curLow, close: curClose, volume: curVolume })
      curTime = bucket
      curOpen = open
      curHigh = high
      curLow = low
      curClose = close
      curVolume = vol
      has = true
    } else {
      if (high > curHigh) curHigh = high
      if (low < curLow) curLow = low
      curClose = close
      curVolume += vol
    }
  }
  if (has) out.push({ time: curTime, open: curOpen, high: curHigh, low: curLow, close: curClose, volume: curVolume })
  return out
}

/** 把 Bar[] 打包成紧凑 Float64Array（供 Worker 传输用） */
export function compactFromBars(bars: Bar[]): CompactBars {
  const out = new Float64Array(bars.length * COMPACT_STRIDE)
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i]
    const o = i * COMPACT_STRIDE
    out[o] = b.time
    out[o + 1] = b.open
    out[o + 2] = b.high
    out[o + 3] = b.low
    out[o + 4] = b.close
    out[o + 5] = b.volume
  }
  return out
}

/**
 * 惰性 Bar[] 视图：只读、length 与数字下标的语义与 Bar[] 完全一致，
 * 但不常驻全量 JS 对象。只支持回放引擎实际用到的数组方法与迭代。
 */
export function createLazyBarView(c: CompactBars): Bar[] {
  const n = compactLen(c)
  const target: Record<PropertyKey, unknown> = { length: n }
  const view = new Proxy(target, {
    get(_t, prop) {
      if (prop === 'length') return n
      if (typeof prop === 'string' && /^\d+$/.test(prop)) {
        const i = Number(prop)
        return i >= 0 && i < n ? compactBarAt(c, i) : undefined
      }
      if (prop === Symbol.iterator) {
        return function* (): Generator<Bar> {
          for (let i = 0; i < n; i++) yield compactBarAt(c, i)
        }
      }
      if (prop === 'slice') {
        return (start?: number, end?: number): Bar[] => compactSlice(c, start ?? 0, end ?? n)
      }
      if (prop === 'map') {
        return <T>(fn: (b: Bar, i: number) => T): T[] => {
          const out: T[] = new Array(n)
          for (let i = 0; i < n; i++) out[i] = fn(compactBarAt(c, i), i)
          return out
        }
      }
      if (prop === 'forEach') {
        return (fn: (b: Bar, i: number) => void): void => {
          for (let i = 0; i < n; i++) fn(compactBarAt(c, i), i)
        }
      }
      if (prop === 'find') {
        return (fn: (b: Bar, i: number) => boolean): Bar | undefined => {
          for (let i = 0; i < n; i++) {
            const b = compactBarAt(c, i)
            if (fn(b, i)) return b
          }
          return undefined
        }
      }
      if (prop === 'some') {
        return (fn: (b: Bar, i: number) => boolean): boolean => {
          for (let i = 0; i < n; i++) if (fn(compactBarAt(c, i), i)) return true
          return false
        }
      }
      if (prop === 'every') {
        return (fn: (b: Bar, i: number) => boolean): boolean => {
          for (let i = 0; i < n; i++) if (!fn(compactBarAt(c, i), i)) return false
          return true
        }
      }
      if (prop === 'reduce') {
        return <T>(fn: (acc: T, b: Bar, i: number) => T, init: T): T => {
          let acc = init
          for (let i = 0; i < n; i++) acc = fn(acc, compactBarAt(c, i), i)
          return acc
        }
      }
      if (prop === 'filter') {
        return (fn: (b: Bar, i: number) => boolean): Bar[] => {
          const out: Bar[] = []
          for (let i = 0; i < n; i++) {
            const b = compactBarAt(c, i)
            if (fn(b, i)) out.push(b)
          }
          return out
        }
      }
      return undefined
    },
    has(_t, prop) {
      if (prop === 'length') return true
      if (typeof prop === 'string' && /^\d+$/.test(prop)) {
        const i = Number(prop)
        return i >= 0 && i < n
      }
      return false
    }
  })
  return view as unknown as Bar[]
}

/** 时间周期秒数（供 Worker 侧切片定位用） */
export { timeframeSeconds }
