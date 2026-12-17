// ============================================================
// TraderRewind — 浮窗 K 线数据窗口 hook（A 方案：数据窗口化）
//
// 为什么需要它（性能根因，埋点实测 2026-12-16）：
//   浮窗原来一次性加载主窗完整历史（barsFirst..barsLast，数万根 M1）灌进 LWC，
//   滚轮缩放时 LWC drawRaf 每帧重绘全量 series 耗时 ~300ms，主线程阻塞 → 不跟手。
//   实测只留最近 1000 根 K 线时 wheel→draw 0ms 慢帧消失。
//   因此浮窗改为「恒定长度滑动窗口」：任意时刻只加载/渲染 W 根，回看靠翻页补数据。
//
// 设计文档：output/traderrewind-plan/TraderRewind-浮窗数据窗口化A方案详细设计-V1.md
// 关键取舍（用户已拍板）：
//   · R3：窗口外画线/成交连线不可见——回退接近左界时 loadOlder 补数据，可一路补到数据集起点；
//   · R5：回看中暂停自动滑窗——视野贴右端才随 revealTime 右滑，回看时冻结数据窗口。
//
// 锚点：窗口右边界锚「浮窗自己的 revealTime」（=回放游标）。SecondaryChart 按
//   revealTime 截断绘制，数据与绘制必须同一锚点，否则"数据在手却画不出来"（只显示一根）。
//   各窗视野独立，绝不跟主窗视野走（设计 §2.3 修正）。
// ============================================================

import { useCallback, useEffect, useRef, useState } from 'react'
import { bufferToBars, timeframeSeconds, type Bar } from '@shared/utils/timeframe'

/** 渲染窗口根数（按显示周期）—— 实测 1000 根已流畅，2000 留余量 */
const WINDOW_BARS = 2000
/** 预热段根数：窗口左侧额外多取，用于指标预热与回退补数据缓冲 */
const WARMUP_BARS = 300
/** 跟随步长：窗口右滑一次的根数 */
const PAGE_STEP = 1000
/**
 * 前瞻余量：初始/右滑时窗口右界超出 revealTime 这么多根，让回放推进落在已加载窗口内，
 * 不必每根取数。回放逼近右界（剩 < LOOKAHEAD/2）才右滑一页。
 * 关键：没有前瞻会导致"回放推进但浮窗数据不更新→画面卡死"（用户实测 bug）。
 */
const LOOKAHEAD_BARS = 1000

export interface DataWindowMeta {
  pageId: string
  from: number
  to: number
  /** 左侧是否还有更早数据；false = 已到数据集起点 */
  hasOlder: boolean
  windowBars: number
}

interface Input {
  datasetId: number | null
  timeframe: string
  /** 回放游标（秒）：窗口左锚基准，与绘制截断同一口径 */
  revealTime: number
  /** 主窗已加载数据末端（秒）：窗口右界上限，防止前瞻超出数据范围 */
  barsLast: number
  /** 数据集最早时间（秒）；0 表示未知，交给 SQL 空结果兜底判定到头 */
  firstTime?: number
  /** 视野是否贴最新端（R5）：false=用户正在回看，暂停窗口跟随右滑 */
  atLiveEdge?: boolean
  onDataStart?: () => void
}

interface Result {
  windowRawBars: Bar[]
  meta: DataWindowMeta | null
  /** 视野接近左界时由 SecondaryChart 调用：向左补一页更早数据 */
  loadOlder: () => void
}

/**
 * 浮窗 K 线数据窗口。窗口右锚 revealTime，跨 S 根跟随右滑；回看时由宿主调
 * loadOlder 左滑一页。任意时刻只保留一个恒定长度区间，与回看深度无关、性能恒定。
 */
export function usePopupDataWindow(input: Input): Result {
  const { datasetId, timeframe, revealTime, barsLast, firstTime = 0, atLiveEdge = true, onDataStart } = input

  const [windowRawBars, setWindowRawBars] = useState<Bar[]>([])
  const [meta, setMeta] = useState<DataWindowMeta | null>(null)

  const rangeRef = useRef<{ from: number; to: number }>({ from: 0, to: 0 })
  const reqSeqRef = useRef(0)
  const atStartRef = useRef(false)
  const onDataStartRef = useRef(onDataStart)
  onDataStartRef.current = onDataStart
  const atLiveEdgeRef = useRef(atLiveEdge)
  atLiveEdgeRef.current = atLiveEdge

  const tfSec = timeframeSeconds(timeframe)
  const stepSec = tfSec > 0 ? tfSec : 60
  const windowSpanSec = (WINDOW_BARS + WARMUP_BARS) * stepSec

  const fetchWindow = useCallback(
    (from: number, to: number) => {
      if (!datasetId || to <= 0 || from >= to) return
      const seq = ++reqSeqRef.current
      rangeRef.current = { from, to }
      const pageId = `${datasetId}:${Math.round(from / stepSec)}:${timeframe}`
      void window.api
        .getCandlesRange(datasetId, Math.max(0, Math.floor(from)), Math.floor(to))
        .then((range: any) => {
          if (seq !== reqSeqRef.current) return
          const bars: Bar[] = range?.buffer
            ? bufferToBars(range.buffer as ArrayBuffer, Number(range.count) || 0)
            : []
          const reachedStart =
            (firstTime > 0 && Math.max(0, from) <= firstTime) ||
            (bars.length > 0 && bars[0].time > from + stepSec * 2)
          const hasOlder = !reachedStart
          if (!hasOlder && !atStartRef.current) {
            atStartRef.current = true
            onDataStartRef.current?.()
          } else if (hasOlder && atStartRef.current) {
            atStartRef.current = false
          }
          setWindowRawBars(bars)
          setMeta({ pageId, from, to, hasOlder, windowBars: WINDOW_BARS })
        })
        .catch(() => {
          if (seq !== reqSeqRef.current) return
          setWindowRawBars([])
          setMeta(null)
        })
    },
    [datasetId, timeframe, firstTime, stepSec]
  )

  /** 向左补一页更早数据（回看用）；右界不动，左界前移一页 */
  const loadOlder = useCallback(() => {
    const cur = rangeRef.current
    if (!cur.from || !meta?.hasOlder) return
    const from = Math.max(0, cur.from - PAGE_STEP * stepSec)
    if (from >= cur.from) return
    fetchWindow(from, cur.to)
  }, [meta?.hasOlder, stepSec, fetchWindow])

  // 首次加载 / 换数据集 / 换周期：按 revealTime 落一个带前瞻余量的初始窗口
  const initKeyRef = useRef('')
  useEffect(() => {
    if (!datasetId || revealTime <= 0) return
    const key = `v3:${datasetId}:${timeframe}`
    if (initKeyRef.current === key) {
      // 同数据集同周期：revealTime 逼近窗口右界时右滑一页（低频取数）
      // R5：用户回看中（视野离开右端）暂停跟随，避免脚下数据被滑窗裁掉
      const cur = rangeRef.current
      const threshold = cur.to - (LOOKAHEAD_BARS / 2) * stepSec
      if (atLiveEdgeRef.current && threshold > 0 && revealTime >= threshold) {
        const to = Math.min(barsLast, revealTime + LOOKAHEAD_BARS * stepSec)
        const from = Math.max(0, cur.from + (to - cur.to))
        fetchWindow(from, to)
      }
      return
    }
    initKeyRef.current = key
    atStartRef.current = false
    // 右界带前瞻：回放推进落在已加载窗口内，不必每根取数（否则浮窗画面卡死）
    const to = Math.min(barsLast > 0 ? barsLast : revealTime + LOOKAHEAD_BARS * stepSec,
      revealTime + LOOKAHEAD_BARS * stepSec)
    const from = Math.max(0, to - windowSpanSec)
    fetchWindow(from, to)
  }, [datasetId, timeframe, revealTime, barsLast, windowSpanSec, stepSec, fetchWindow])

  return { windowRawBars, meta, loadOlder }
}
