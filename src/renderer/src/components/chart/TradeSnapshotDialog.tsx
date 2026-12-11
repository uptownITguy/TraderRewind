// ============================================================
// TraderRewind — 交易截图（独立 K 线图 + 照相机）
//
// 日志 / 训练页点「添加截图」时弹出来：只读地读一小段该笔交易前后的行情，
// 在独立图表上画出开平仓价格线和交易连线，用户调好视野后按照相机截图，
// 图片交给上层存进这笔交易的附件里。
//
// 这里刻意不复用回放图表：回放图有游标、画线、指标、下单票面一堆状态，
// 为了截一张图去动它，既容易把用户正在打的回放弄乱，也没必要。
// ============================================================

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import clsx from 'clsx'
import { Camera, Loader2, RotateCcw, X } from 'lucide-react'
import {
  CandlestickSeries,
  LineStyle,
  TickMarkType,
  createChart,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type Time,
  type UTCTimestamp
} from 'lightweight-charts'
import { isChartTimeframe, timeframeCode, type Bar } from '@shared/utils/timeframe'
import { DEFAULT_CHART_THEME } from '@shared/types/chart-theme'
import { tzPartsFromSec } from '@shared/types/timezone'
import { type ClosedTrade } from '../../stores/training-store'
import { useChartThemeStore } from '../../stores/chart-theme-store'
import { useT } from '../../i18n'
import { formatPrice, formatSigned } from '../../utils/format'
import { composeTradeShot, loadTradeBars, snapBarTime, stampTime } from './trade-shot'
// bug16：标记风格与主图统一（尖锚定三角 + 尖到尖连线），复用同一套绘制函数与配色
import { drawTriangle, TRADE_WIN_COLOR, TRADE_LOSS_COLOR } from './trade-lines'

/** 可选周期：数据本身是 M1 才能往上聚合 */
const ALL_TIMEFRAMES = ['M1', 'M5', 'M15', 'M30', 'H1', 'H4', 'D1']

export interface TradeShotPayload {
  dataUrl: string
  width: number
  height: number
  /** 这张图对应的周期（列进 Excel 时用作表头） */
  timeframe: string
}

interface Props {
  trade: ClosedTrade
  datasetId: number
  /** 会话显示周期，作为默认值 */
  timeframe?: string | null
  /** 展示时区（会话时区，缺省全局） */
  tz: string
  onClose: () => void
  /** 返回 true 表示已存进这笔交易（对话框可以关掉） */
  onCapture: (shot: TradeShotPayload) => Promise<boolean>
}

export function TradeSnapshotDialog({
  trade,
  datasetId,
  timeframe,
  tz,
  onClose,
  onCapture
}: Props): React.JSX.Element {
  const { t } = useT()
  const theme = useChartThemeStore((s) => s.theme) ?? DEFAULT_CHART_THEME

  const hostRef = useRef<HTMLDivElement>(null)
  const chartRef = useRef<IChartApi | null>(null)
  const seriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null)
  /** bug16：自绘标记层（尖锚定三角 + 尖到尖连线），替代 LWC 原生 marker */
  const overlayRef = useRef<HTMLCanvasElement | null>(null)
  const priceLinesRef = useRef<IPriceLine[]>([])
  /** 持有最新的重画函数（视野变化订阅在建图 effect 里，避免闭包过期） */
  const paintMarkOverlayRef = useRef<() => void>(() => {})

  /** 数据集的原始周期（决定能聚合成哪些周期） */
  const [baseTf, setBaseTf] = useState<string | null>(null)
  const [tf, setTf] = useState<string>(() =>
    isChartTimeframe(timeframe) ? timeframe : 'M5'
  )
  const [bars, setBars] = useState<Bar[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  /** 图表实例的「第几次建好」：StrictMode 下 effect 会重跑，用它确保重画覆盖层 */
  const [chartSeq, setChartSeq] = useState(0)

  const digits = trade.digits
  const sideText = trade.side === 'buy' ? t('report.side.long') : t('report.side.short')
  const pnlColor = trade.pnl >= 0 ? '#ef4444' : '#22c55e'

  const availableTfs = useMemo(
    () => (baseTf && baseTf !== 'M1' ? [baseTf] : ALL_TIMEFRAMES),
    [baseTf]
  )

  // ---------- bug16：自绘标记层（尖锚定三角 + 尖到尖连线，与主图成交连线同风格） ----------
  const paintMarkOverlay = useCallback((): void => {
    const chart = chartRef.current
    const series = seriesRef.current
    const overlay = overlayRef.current
    if (!chart || !series || !overlay) return
    const el = hostRef.current
    const dpr = window.devicePixelRatio || 1
    const cssW = el?.clientWidth || overlay.width
    const cssH = el?.clientHeight || overlay.height
    if (cssW < 2 || cssH < 2) return
    if (overlay.width !== Math.round(cssW * dpr)) overlay.width = Math.round(cssW * dpr)
    if (overlay.height !== Math.round(cssH * dpr)) overlay.height = Math.round(cssH * dpr)
    const octx = overlay.getContext('2d')
    if (!octx) return
    octx.setTransform(dpr, 0, 0, dpr, 0, 0)
    octx.clearRect(0, 0, cssW, cssH)
    if (bars.length === 0) return
    const entryT = snapBarTime(bars, trade.entryTime)
    const exitT = snapBarTime(bars, Math.max(trade.exitTime, trade.entryTime))
    const ex = entryT != null ? chart.timeScale().timeToCoordinate(entryT as UTCTimestamp) : null
    const xx = exitT != null ? chart.timeScale().timeToCoordinate(exitT as UTCTimestamp) : null
    const ey = series.priceToCoordinate(trade.entryPrice)
    const xy = series.priceToCoordinate(trade.exitPrice)
    if (ex == null || ey == null || xx == null || xy == null) return
    const lineColor = trade.pnl >= 0 ? TRADE_WIN_COLOR : TRADE_LOSS_COLOR
    const stroke = theme.textColor || '#8b8b8b'
    octx.strokeStyle = lineColor
    octx.fillStyle = lineColor
    octx.lineWidth = 1
    octx.setLineDash([4, 3])
    octx.beginPath()
    octx.moveTo(ex as number, ey as number)
    octx.lineTo(xx as number, xy as number)
    octx.stroke()
    octx.setLineDash([])
    const entryUp = trade.side === 'buy'
    drawTriangle(octx, ex as number, ey as number, entryUp ? -1 : 1, false, stroke)
    drawTriangle(octx, xx as number, xy as number, entryUp ? 1 : -1, false, stroke)
  }, [bars, theme, trade])
  paintMarkOverlayRef.current = paintMarkOverlay

  // Esc 只关这张截图弹窗。编辑交易框的 Esc 在它外面，不拦的话会连编辑框一起关掉
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      onClose()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose])

  // ---------- 建图：只建一次 ----------
  useEffect(() => {
    const el = hostRef.current
    if (!el) return
    const t0 = useChartThemeStore.getState().theme ?? DEFAULT_CHART_THEME
    const chart = createChart(el, {
      autoSize: true,
      layout: {
        background: { color: t0.background },
        textColor: t0.textColor,
        fontSize: 11,
        fontFamily: 'Inter, ui-sans-serif, system-ui, sans-serif'
      },
      grid: {
        vertLines: { color: t0.gridColor, visible: t0.gridVisible },
        horzLines: { color: t0.gridColor, visible: t0.gridVisible }
      },
      rightPriceScale: {
        borderColor: '#2a2a2a',
        scaleMargins: { top: 0.16, bottom: 0.16 }
      },
      timeScale: {
        borderColor: '#2a2a2a',
        timeVisible: true,
        secondsVisible: false,
        rightOffset: 3,
        barSpacing: 7,
        tickMarkFormatter: (time: Time, type: TickMarkType): string => {
          const p = tzPartsFromSec(Number(time), tz)
          const n = (v: number): string => String(v).padStart(2, '0')
          if (type === TickMarkType.Year) return String(p.year)
          if (type === TickMarkType.Month) return `${p.year}-${n(p.month)}`
          if (type === TickMarkType.DayOfMonth) return `${n(p.month)}-${n(p.day)}`
          if (type === TickMarkType.TimeWithSeconds) {
            return `${n(p.hour)}:${n(p.minute)}:${n(p.second)}`
          }
          return `${n(p.hour)}:${n(p.minute)}`
        }
      },
      crosshair: { mode: 0 },
      localization: {
        locale: 'zh-CN',
        timeFormatter: (time: Time): string => {
          const p = tzPartsFromSec(Number(time), tz)
          const n = (v: number): string => String(v).padStart(2, '0')
          return `${p.year}-${n(p.month)}-${n(p.day)} ${n(p.hour)}:${n(p.minute)}`
        }
      }
    })

    const series = chart.addSeries(CandlestickSeries, {
      upColor: t0.upColor,
      downColor: t0.downColor,
      borderUpColor: t0.upColor,
      borderDownColor: t0.downColor,
      wickUpColor: t0.upColor,
      wickDownColor: t0.downColor,
      borderVisible: t0.showBorder,
      wickVisible: t0.showWick,
      // 截图是给复盘看的：不要「最新价」那条灰线，避免和开平仓线混在一起
      priceLineVisible: false,
      lastValueVisible: false,
      priceFormat: { type: 'price', precision: digits, minMove: Math.pow(10, -digits) }
    })

    // bug16：开→平连线改到自绘 overlay（与主图成交连线同风格），不再用 LWC LineSeries

    chartRef.current = chart
    seriesRef.current = series
    // bug16：自绘标记层 —— 尖锚定三角 + 尖到尖连线，覆盖在图表上
    const overlay = document.createElement('canvas')
    overlay.style.cssText = 'position:absolute;inset:0;pointer-events:none;z-index:5;'
    el.appendChild(overlay)
    overlayRef.current = overlay
    setChartSeq((n) => n + 1)

    // 视野变化（fitContent / 缩放 / 平移）时坐标会漂移，跟着重画标记层
    const repaintOnRange = (): void => {
      requestAnimationFrame(() => paintMarkOverlayRef.current())
    }
    chart.timeScale().subscribeVisibleLogicalRangeChange(repaintOnRange)

    // bug16②：容器尺寸就绪/变化时补画（首帧容器可能还是 0 尺寸，首画会早退）
    const ro = new ResizeObserver(() => paintMarkOverlayRef.current())
    ro.observe(el)

    return () => {
      ro.disconnect()
      chart.timeScale().unsubscribeVisibleLogicalRangeChange(repaintOnRange)
      try {
        overlay.remove()
      } catch {
        // 图表已经销毁时忽略
      }
      overlayRef.current = null
      priceLinesRef.current = []
      chart.remove()
      chartRef.current = null
      seriesRef.current = null
    }
  }, [digits, tz])

  // ---------- 读数据集：确认原始周期 ----------
  useEffect(() => {
    let alive = true
    void window.api
      .getDataset(datasetId)
      .then((ds: any) => {
        if (!alive) return
        if (!ds) {
          setError('no-data')
          setLoading(false)
          return
        }
        const base = isChartTimeframe(ds.timeframe) ? ds.timeframe : 'M1'
        setBaseTf(base)
        // 数据集本身不是 M1 时没有聚合的意义，直接锁成原始周期
        if (base !== 'M1') setTf(base)
      })
      .catch(() => {
        if (!alive) return
        setError('load-failed')
        setLoading(false)
      })
    return () => {
      alive = false
    }
  }, [datasetId])

  // ---------- 读这一笔前后的 K 线 ----------
  useEffect(() => {
    if (!baseTf) return
    let alive = true
    setLoading(true)
    setError(null)
    void (async () => {
      try {
        // 和自动截图共用同一段取数逻辑：开仓前至少 150 根，平仓后 60 根
        const list = await loadTradeBars(
          datasetId,
          trade.entryTime,
          trade.exitTime,
          tf,
          baseTf
        )
        if (!alive) return
        setBars(list)
        setError(list.length === 0 ? 'no-data' : null)
      } catch {
        if (alive) setError('load-failed')
      } finally {
        if (alive) setLoading(false)
      }
    })()
    return () => {
      alive = false
    }
  }, [datasetId, tf, baseTf, trade.entryTime, trade.exitTime])

  // ---------- 数据到位后画 K 线、开平仓线、自绘标记层 ----------
  useEffect(() => {
    const chart = chartRef.current
    const series = seriesRef.current
    if (!chartSeq || !chart || !series) return

    series.setData(
      bars.map((b) => ({
        time: b.time as UTCTimestamp,
        open: b.open,
        high: b.high,
        low: b.low,
        close: b.close
      }))
    )

    for (const line of priceLinesRef.current) {
      try {
        series.removePriceLine(line)
      } catch {
        // 图已经换过数据，线可能不在了
      }
    }
    priceLinesRef.current = []

    if (bars.length === 0) {
      paintMarkOverlay()
      return
    }

    const lineColor = trade.pnl >= 0 ? TRADE_WIN_COLOR : TRADE_LOSS_COLOR

    priceLinesRef.current.push(
      series.createPriceLine({
        price: trade.entryPrice,
        color: lineColor,
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: true,
        title: t('tradeShot.entry')
      }),
      series.createPriceLine({
        price: trade.exitPrice,
        color: lineColor,
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: true,
        title: t('tradeShot.exit')
      })
    )

    // bug16：标记与连线已迁到自绘 overlay（见 paintMarkOverlay），视野变化订阅重画
    chart.timeScale().fitContent()
    requestAnimationFrame(() => paintMarkOverlay())
  }, [bars, chartSeq, trade, digits, t, paintMarkOverlay])

  /** 重置视野：把整段重新铺满 */
  const resetView = useCallback(() => {
    chartRef.current?.timeScale().fitContent()
  }, [])

  /**
   * 截图：图表画布 + 顶部信息条。
   *
   * 合成逻辑和自动截图共用（见 ./trade-shot），保证手动 / 自动两个入口
   * 出来的图片一模一样。
   */
  const capture = useCallback(async (): Promise<void> => {
    const chart = chartRef.current
    const host = hostRef.current
    if (!chart || saving) return
    setSaving(true)
    setSaveError(null)
    try {
      // bug16：合成前先按当前视野重画一遍标记层，保证截图与屏幕所见一致
      paintMarkOverlay()
      const shot = chart.takeScreenshot()
      if (!shot || shot.width === 0 || shot.height === 0) throw new Error('empty-shot')
      // bug16：takeScreenshot 只含 LWC 画布，把自绘标记层合成进输出图
      const overlay = overlayRef.current
      let source: HTMLCanvasElement = shot
      if (overlay && overlay.width > 0) {
        const merged = document.createElement('canvas')
        merged.width = shot.width
        merged.height = shot.height
        const mctx = merged.getContext('2d')
        if (mctx) {
          mctx.drawImage(shot, 0, 0)
          mctx.drawImage(overlay, 0, 0, shot.width, shot.height)
          source = merged
        }
      }
      const image = composeTradeShot(source, {
        trade,
        timeframe: tf,
        tz,
        theme,
        sideText,
        cssWidth: host?.clientWidth || shot.width
      })
      if (!image.dataUrl) throw new Error('no-canvas')
      const ok = await onCapture({ ...image, timeframe: tf })
      if (!ok) setSaveError(t('tradeShot.failed'))
    } catch {
      setSaveError(t('tradeShot.failed'))
    } finally {
      setSaving(false)
    }
  }, [saving, theme, trade, sideText, tf, tz, onCapture, t, paintMarkOverlay])

  const pill = (id: string): React.JSX.Element => {
    const on = id === tf
    const disabled = !availableTfs.includes(id)
    return (
      <button
        key={id}
        onClick={() => !disabled && setTf(id)}
        disabled={disabled}
        className={clsx(
          'h-6 rounded px-1.5 font-mono text-[11px] transition-colors',
          on
            ? 'bg-[var(--c-accent)] text-white'
            : disabled
              ? 'cursor-not-allowed text-[var(--text-faint)] opacity-40'
              : 'text-[var(--text-secondary)] hover:bg-[var(--surface-3)] hover:text-[var(--text-primary)]'
        )}
      >
        {timeframeCode(id)}
      </button>
    )
  }

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="flex h-full max-h-[860px] w-full max-w-[1120px] flex-col overflow-hidden rounded-xl border border-[var(--border-strong)] bg-[var(--surface-1)] shadow-2xl">
        <div className="flex shrink-0 items-start gap-3 border-b border-[var(--border-subtle)] px-4 py-2.5">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Camera size={14} className="text-[var(--c-accent)]" />
              <span className="text-[13.5px] font-semibold text-[var(--text-primary)]">
                {t('tradeShot.title')}
              </span>
              <span className="rounded bg-[var(--surface-3)] px-1.5 py-[1px] text-[10.5px] text-[var(--text-muted)]">
                {trade.symbol}
              </span>
            </div>
            <p className="mt-0.5 truncate font-mono text-[10.5px] text-[var(--text-muted)]">
              {sideText} · {trade.lot.toFixed(2)} {t('report.col.lots')} ·{' '}
              {formatPrice(trade.entryPrice, digits)} → {formatPrice(trade.exitPrice, digits)} ·{' '}
              <span style={{ color: pnlColor }}>{formatSigned(trade.pnl)}</span> ·{' '}
              {stampTime(trade.entryTime, tz)} → {stampTime(trade.exitTime, tz)}
            </p>
          </div>
          <button
            onClick={onClose}
            className="ml-auto rounded p-1 text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-3)] hover:text-[var(--text-primary)]"
          >
            <X size={15} />
          </button>
        </div>

        <div className="relative min-h-0 flex-1 bg-[#0b0b0b]">
          <div ref={hostRef} className="relative h-full w-full" />
          {loading && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center gap-2 bg-black/40 text-[12px] text-[var(--text-muted)]">
              <Loader2 size={14} className="animate-spin" />
              {t('tradeShot.loading')}
            </div>
          )}
          {!loading && error && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-[12px] text-[var(--text-faint)]">
              {error === 'no-data' ? t('tradeShot.noData') : t('tradeShot.loadFailed')}
            </div>
          )}
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2 border-t border-[var(--border-subtle)] px-4 py-2">
          <div className="flex items-center gap-0.5 rounded-md border border-[var(--border-subtle)] px-1 py-0.5">
            {ALL_TIMEFRAMES.map(pill)}
          </div>
          <button
            onClick={resetView}
            title={t('tradeShot.reset')}
            className="flex h-6 items-center gap-1 rounded px-1.5 text-[11px] text-[var(--text-secondary)] transition-colors hover:bg-[var(--surface-3)] hover:text-[var(--text-primary)]"
          >
            <RotateCcw size={12} />
            {t('tradeShot.reset')}
          </button>
          <span className="text-[10.5px] text-[var(--text-faint)]">{t('tradeShot.hint')}</span>

          <div className="ml-auto flex items-center gap-2">
            {saveError && <span className="text-[10.5px] text-[var(--c-pos)]">{saveError}</span>}
            <button
              onClick={onClose}
              className="rounded-md border border-[var(--border-subtle)] px-2.5 py-1 text-[12px] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
            >
              {t('tradeEdit.cancel')}
            </button>
            <button
              onClick={() => void capture()}
              disabled={saving || loading || !!error}
              className="flex items-center gap-1.5 rounded-md border border-[var(--c-accent)] bg-[var(--c-accent-tint)] px-3 py-1 text-[12px] font-medium text-[var(--c-accent)] transition-colors hover:bg-[var(--c-accent)] hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
            >
              {saving ? <Loader2 size={12} className="animate-spin" /> : <Camera size={12} />}
              {saving ? t('tradeShot.capturing') : t('tradeShot.capture')}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
