// ============================================================
// TraderRewind — 全量指标递推 Worker（阶段 2）
//
// 职责：持有显示周期的紧凑全量 K 线，从起点精确递推全量指标，
//       按 [from, to) 只回传窗口切片（Float64Array transferable）。
// 主线程因此不再承担 O(N) 指标计算，也不常驻全量指标数组。
// 指标数值与主线旧算法逐点相等（同一 indicators.ts 零改动复用）。
// ============================================================

import { compactLen, compactSlice, COMPACT_STRIDE } from '@shared/utils/compact-bars'
import {
  overlayLines,
  overlayLinesTail,
  subPaneView,
  subPaneViewTail,
  type IndicatorInstance,
  type IndicatorTailPrev,
  type Series
} from '@shared/utils/indicators'
import type { Bar } from '@shared/utils/timeframe'

type Theme = { upColor: string; downColor: string }

interface SetBarsMsg {
  seq: number
  cmd: 'setBars'
  barsBuf: ArrayBuffer
  count: number
  overlays: IndicatorInstance[]
  subPanes: IndicatorInstance[]
  theme: Theme
}
interface SetIndicatorsMsg {
  seq: number
  cmd: 'setIndicators'
  overlays: IndicatorInstance[]
  subPanes: IndicatorInstance[]
  theme: Theme
}
interface SliceMsg {
  seq: number
  cmd: 'slice'
  from: number
  to: number
  visibleCount: number
  partialBar: Bar | null
  signature: string
}
type Req = SetBarsMsg | SetIndicatorsMsg | SliceMsg

interface EncodedLine {
  /** Float64Array：null 编码为 NaN */
  values: ArrayBuffer
  color?: string
  /** 仅 hist 使用：窗口内逐根颜色（与 values 等长） */
  colorList?: string[]
  type?: 'hist' | 'line'
}

interface SubPaneMeta {
  uid: string
  id: string
  title: string
  format: 'volume' | 'price' | 'plain'
  guides: unknown[]
  series: { key: string; type: 'hist' | 'line'; color?: string }[]
}

interface SliceRes {
  seq: number
  kind: 'slice'
  from: number
  to: number
  visibleCount: number
  partialKey: string
  signature: string
  overlay: Record<string, EncodedLine>
  subPane: Record<string, EncodedLine>
  subPaneMeta: SubPaneMeta[]
}

let compact: Float64Array | null = null
let fullBars: Bar[] = []
let overlays: IndicatorInstance[] = []
let subPanes: IndicatorInstance[] = []
let theme: Theme = { upColor: '#ffffff', downColor: '#757575' }

/** 指标全量结果缓存（按可见根数与末根 partialBar 指纹） */
let cacheKey = ''
let overlayCache: { key: string; color: string; values: Series }[] = []
let subCache: { key: string; type: 'hist' | 'line'; colors?: (string | undefined)[]; values: Series }[] = []
let subMetaCache: SubPaneMeta[] = []

function encodeSeries(values: Series, from: number, to: number): ArrayBuffer {
  const n = Math.max(0, to - from)
  const out = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    const v = values[from + i]
    out[i] = v == null ? NaN : v
  }
  return out.buffer
}

/** 尾部增量状态（与主线程旧算法同一套，保证与全量重算逐点相等） */
let lastVisibleCount = 0
/** BUG-6：增量路径复用同一数组，避免每 tick 复制全量 bars */
let calcBarsRef: Bar[] = []
let overlayTailRef = new Map<string, IndicatorTailPrev & { paramsSig: string }>()
let subTailRef = new Map<string, IndicatorTailPrev & { paramsSig: string; themeSig: string }>()

function resetTail(): void {
  lastVisibleCount = 0
  calcBarsRef = []
  overlayTailRef = new Map()
  subTailRef = new Map()
  cacheKey = ''
}

function ensureComputed(visibleCount: number, partialBar: Bar | null): void {
  const n = Math.max(0, Math.min(visibleCount, fullBars.length))
  const key = `${n}|${partialBar ? `${partialBar.time}:${partialBar.close}:${partialBar.high}:${partialBar.low}` : ''}`
  if (key === cacheKey) return

  // 纯追加（无 partialBar）走尾部增量：只递推最后 1~2 根，不再每 tick 全量复制数组
  const appended = !partialBar && n === lastVisibleCount + 1
  let calcBars: Bar[]
  if (appended && calcBarsRef.length === n - 1) {
    calcBarsRef.push(fullBars[n - 1])
    calcBars = calcBarsRef
  } else {
    calcBars = fullBars.slice(0, n)
    calcBarsRef = calcBars
  }
  if (partialBar && n > 0 && n === visibleCount) calcBars[n - 1] = partialBar

  overlayCache = []
  for (const inst of overlays) {
    if (inst.hidden) continue
    const paramsSig = `${inst.id}|${JSON.stringify(inst.params ?? null)}`
    const cache = overlayTailRef.get(inst.uid)
    const isTail = inst.id === 'ema' || inst.id === 'boll'
    const lines =
      (isTail
        ? overlayLinesTail(
            inst.id as 'ema' | 'boll',
            calcBars,
            inst.params,
            inst.colors,
            appended && cache && cache.paramsSig === paramsSig ? cache : null
          )
        : null) ?? overlayLines(inst.id as 'ema' | 'boll', calcBars, inst.params, inst.colors)
    if (isTail) {
      overlayTailRef.set(inst.uid, {
        barsLen: calcBars.length,
        paramsSig,
        valuesByKey: Object.fromEntries(lines.map((l) => [l.key, l.values]))
      })
    }
    for (const line of lines) {
      overlayCache.push({ key: `${inst.uid}:${line.key}`, color: line.color, values: line.values })
    }
  }

  const themeSig = `${theme.upColor}|${theme.downColor}`
  subCache = []
  subMetaCache = []
  for (const inst of subPanes) {
    if (inst.hidden) continue
    const paramsSig = `${inst.id}|${JSON.stringify(inst.params ?? null)}`
    const cache = subTailRef.get(inst.uid)
    const tail =
      appended &&
      cache &&
      cache.paramsSig === paramsSig &&
      cache.themeSig === themeSig
        ? subPaneViewTail(
            inst.id as any,
            calcBars,
            inst.params,
            theme,
            inst.colors,
            cache
          )
        : null
    // BUG-5：全量回退时预置 stateOut，否则 MACD/RSI 尾部增量种子恒为 null，永远走全量
    const seedState: {
      rsiState: { avgGain: number; avgLoss: number }
      macdState: { emaFast: number; emaSlow: number; dea: number; seen: number }
    } = {
      rsiState: { avgGain: 0, avgLoss: 0 },
      macdState: { emaFast: 0, emaSlow: 0, dea: 0, seen: 0 }
    }
    const view =
      tail ??
      subPaneView(inst.id as any, calcBars, inst.params, theme, inst.colors, seedState)
    subTailRef.set(inst.uid, {
      barsLen: calcBars.length,
      paramsSig,
      themeSig,
      valuesByKey: Object.fromEntries(view.series.map((s) => [s.key, s.values])),
      colorsByKey: Object.fromEntries(
        view.series.filter((s) => s.colors).map((s) => [s.key, s.colors as string[]])
      ),
      rsiState: tail?.rsiState ?? seedState.rsiState,
      macdState: tail?.macdState ?? seedState.macdState
    } as IndicatorTailPrev & { paramsSig: string; themeSig: string })
    subMetaCache.push({
      uid: inst.uid,
      id: inst.id,
      title: view.title,
      format: view.format,
      guides: view.guides,
      series: view.series.map((s) => ({ key: s.key, type: s.type, color: 'color' in s ? s.color : undefined }))
    })
    for (const ser of view.series) {
      subCache.push({
        key: `${inst.uid}:${ser.key}`,
        type: ser.type,
        colors: 'colors' in ser ? (ser.colors as (string | undefined)[]) : undefined,
        values: ser.values
      })
    }
  }
  lastVisibleCount = n
  cacheKey = key
}

const scope = self as unknown as { postMessage: (message: unknown, transfer?: Transferable[]) => void; onmessage: ((e: MessageEvent<Req>) => void) | null }
scope.onmessage = (e: MessageEvent<Req>) => {
  const msg = e.data
  if (msg.cmd === 'setBars') {
    // BUG-6：解包成 fullBars 后立刻释放 compact，避免 Worker 内常驻双份
    const incoming = new Float64Array(msg.barsBuf, 0, Math.max(0, msg.count) * COMPACT_STRIDE)
    fullBars = compactSlice(incoming, 0, compactLen(incoming))
    compact = null
    overlays = msg.overlays
    subPanes = msg.subPanes
    theme = msg.theme
    resetTail()
    scope.postMessage({ seq: msg.seq, kind: 'ready', count: fullBars.length })
    return
  }
  if (msg.cmd === 'setIndicators') {
    overlays = msg.overlays
    subPanes = msg.subPanes
    theme = msg.theme
    resetTail()
    scope.postMessage({ seq: msg.seq, kind: 'ready', count: fullBars.length })
    return
  }
  if (msg.cmd === 'slice') {
    ensureComputed(msg.visibleCount, msg.partialBar)
    const from = Math.max(0, msg.from)
    const to = Math.min(cacheKey ? Number(cacheKey.split('|')[0]) : fullBars.length, msg.to)
    const transfers: Transferable[] = []
    const overlay: Record<string, EncodedLine> = {}
    for (const line of overlayCache) {
      const buf = encodeSeries(line.values, from, to)
      transfers.push(buf)
      overlay[line.key] = { values: buf, color: line.color }
    }
    const subPane: Record<string, EncodedLine> = {}
    for (const line of subCache) {
      const buf = encodeSeries(line.values, from, to)
      transfers.push(buf)
      const entry: EncodedLine = { values: buf, type: line.type }
      if (line.colors) {
        entry.colorList = line.colors.slice(from, to).map((c) => c ?? '')
      }
      subPane[line.key] = entry
    }
    const res: SliceRes = {
      seq: msg.seq,
      kind: 'slice',
      from,
      to,
      visibleCount: msg.visibleCount,
      partialKey: cacheKey,
      signature: msg.signature,
      overlay,
      subPane,
      subPaneMeta: subMetaCache
    }
    scope.postMessage(res, transfers)
  }
}
