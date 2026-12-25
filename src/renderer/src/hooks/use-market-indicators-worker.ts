// ============================================================
// TraderRewind — 全量指标 Worker 驱动 Hook（阶段 2）
//
// 把显示周期全量 K 线一次性交给 Web Worker，由 Worker 从起点精确递推
// 全量指标、只回传当前窗口切片（ArrayBuffer transferable）。
// 主线程仅消费窗口切片，指标计算耗时与内存彻底脱离会话长度。
// 所有请求带递增 seq，仅应用最新回包，杜绝快速切换会话/周期串台。
// ============================================================

import { useEffect, useRef, useState } from 'react'
import { compactFromBars } from '@shared/utils/compact-bars'
import type { IndicatorInstance, Series } from '@shared/utils/indicators'
import type { Bar } from '@shared/utils/timeframe'
import { buildSliceRequestKey } from '@shared/utils/pane-window-math'

type Theme = { upColor: string; downColor: string }

export interface WorkerLine {
  values: Series
  color?: string
  colorList?: string[]
  type?: 'hist' | 'line'
}

export interface WorkerSubPaneMeta {
  uid: string
  id: string
  title: string
  format: 'volume' | 'price' | 'plain'
  guides: unknown[]
  series: { key: string; type: 'hist' | 'line'; color?: string }[]
}

export interface WorkerIndicatorSlices {
  signature: string
  from: number
  to: number
  overlay: Record<string, WorkerLine>
  subPane: Record<string, WorkerLine>
  subPaneMeta: WorkerSubPaneMeta[]
}

interface SliceResponse {
  seq: number
  kind: 'slice' | 'ready'
  from?: number
  to?: number
  signature?: string
  overlay?: Record<string, { values: ArrayBuffer; color?: string }>
  subPane?: Record<string, { values: ArrayBuffer; color?: string; colorList?: string[]; type?: 'hist' | 'line' }>
  subPaneMeta?: WorkerSubPaneMeta[]
}

function decode(series: { values: ArrayBuffer; color?: string; colorList?: string[]; type?: 'hist' | 'line' }): WorkerLine {
  const view = new Float64Array(series.values)
  const values: Series = new Array(view.length)
  for (let i = 0; i < view.length; i++) values[i] = Number.isNaN(view[i]) ? null : view[i]
  return { values, color: series.color, colorList: series.colorList, type: series.type }
}

interface Input {
  bars: Bar[]
  overlays: IndicatorInstance[]
  subPanes: IndicatorInstance[]
  theme: Theme
  winFrom: number
  winTo: number
  visibleCount: number
  partialBar: Bar | null
}

export function useMarketIndicatorsWorker(input: Input): WorkerIndicatorSlices | null {
  const { bars, overlays, subPanes, theme, winFrom, winTo, visibleCount, partialBar } = input
  const [slices, setSlices] = useState<WorkerIndicatorSlices | null>(null)
  /** BUG-3：指标配置/主题变化后递增，强制重新索取窗口切片（Worker 的 ready 回包不直接带切片） */
  const [configVersion, setConfigVersion] = useState(0)
  const workerRef = useRef<Worker | null>(null)
  const seqRef = useRef(0)
  const lastReqKeyRef = useRef('')
  const latestSeqRef = useRef(0)

  useEffect(() => {
    let worker: Worker
    try {
      worker = new Worker(new URL('../workers/market-data.worker.ts', import.meta.url), { type: 'module' })
    } catch {
      return
    }
    workerRef.current = worker
    worker.onmessage = (e: MessageEvent<SliceResponse>) => {
      const msg = e.data
      if (msg.kind !== 'slice' || msg.seq !== latestSeqRef.current) return
      const overlay: Record<string, WorkerLine> = {}
      for (const [k, v] of Object.entries(msg.overlay ?? {})) overlay[k] = decode(v)
      const subPane: Record<string, WorkerLine> = {}
      for (const [k, v] of Object.entries(msg.subPane ?? {})) subPane[k] = decode(v)
      setSlices({
        signature: msg.signature ?? '',
        from: msg.from ?? 0,
        to: msg.to ?? 0,
        overlay,
        subPane,
        subPaneMeta: msg.subPaneMeta ?? []
      })
    }
    return () => {
      worker.terminate()
      workerRef.current = null
      lastReqKeyRef.current = ''
    }
  }, [])

  // 全量显示 K 线变化（换会话/切周期/改 historyDays）：打包紧凑缓冲交给 Worker
  useEffect(() => {
    const worker = workerRef.current
    if (!worker || bars.length === 0) return
    const buf = compactFromBars(bars).buffer as ArrayBuffer
    const seq = ++seqRef.current
    latestSeqRef.current = seq
    lastReqKeyRef.current = ''
    worker.postMessage(
      { seq, cmd: 'setBars', barsBuf: buf, count: bars.length, overlays, subPanes, theme },
      [buf]
    )
    setConfigVersion((v) => v + 1)
  }, [bars])

  // 指标配置 / 主题变化：Worker 重算全量，并立刻重发窗口切片
  useEffect(() => {
    const worker = workerRef.current
    if (!worker) return
    const seq = ++seqRef.current
    latestSeqRef.current = seq
    lastReqKeyRef.current = ''
    worker.postMessage({ seq, cmd: 'setIndicators', overlays, subPanes, theme })
    setConfigVersion((v) => v + 1)
  }, [overlays, subPanes, theme])

  // 窗口 / 游标 / partialBar / 指标配置变化：只索取当前窗口切片
  useEffect(() => {
    const worker = workerRef.current
    if (!worker || bars.length === 0 || winTo <= winFrom) return
    const partialKey = partialBar ? `${partialBar.time}:${partialBar.close}:${partialBar.high}:${partialBar.low}` : ''
    const reqKey = buildSliceRequestKey(winFrom, winTo, visibleCount, partialKey, configVersion)
    if (reqKey === lastReqKeyRef.current) return
    lastReqKeyRef.current = reqKey
    const seq = ++seqRef.current
    latestSeqRef.current = seq
    worker.postMessage({ seq, cmd: 'slice', from: winFrom, to: winTo, visibleCount, partialBar, signature: reqKey })
  }, [bars, winFrom, winTo, visibleCount, partialBar, configVersion])

  return slices
}
