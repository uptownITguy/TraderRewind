// ============================================================
// TraderRewind — 副周期 K 线窗（多窗口里除主图以外的那几个小窗）
//
// 为什么要单独一个图表实例：lightweight-charts 一个图表里所有 pane 共用同一条
// 时间轴，同一个 x 只能对应一个时刻。想同时看 M5 和 H1，就只能开两个实例，
// 再把两边的时间范围互相同步 —— 这也是副图（MACD/RSI）留在主图里的原因：
// 那些指标和价格共用一条时间轴，放得下。
//
// 两条硬规矩：
// 1. 只画到当前回放进度（revealTime），绝不把还没走到的 K 线露出来；
// 2. 同步是「主图 ↔ 自己」一条边：跟随主图时双向同步，不跟随就完全不管；
//    程序化推送要用时间戳挡一下回声，否则两边会互相推来推去。
// ============================================================

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { usePaneDataWindow } from '../../hooks/use-pane-data-window'
import { useTrainingStore } from '../../stores/training-store'
import {
  createChart,
  CandlestickSeries,
  HistogramSeries,
  LineSeries,
  LineStyle,
  TickMarkType,
  type CandlestickData,
  type HistogramData,
  type IChartApi,
  type IPriceLine,
  type ITimeScaleApi,
  type ISeriesApi,
  type LineData,
  type MouseEventParams,
  type Time,
  type UTCTimestamp,
  type WhitespaceData
} from 'lightweight-charts'
import { ChevronDown, Link2, PictureInPicture2, Unlink2, X } from 'lucide-react'
import clsx from 'clsx'
import type { Bar, ClosedTrade, Position } from '../../stores/training-store'
import {
  BASE_TIMEFRAMES,
  aggregateBars,
  bucketStart,
  closedRevealCut,
  indexAtTime,
  isPeriodLarger,
  timeframeCode,
  timeframeName,
  timeframeSeconds
} from '@shared/utils/timeframe'
import {
  indicatorTitle,
  overlayLines as calcOverlayLines,
  overlayLinesTail as calcOverlayLinesTail,
  subPaneView as calcSubPaneView,
  subPaneViewTail as calcSubPaneViewTail,
  type IndicatorInstance,
  type IndicatorKind,
  type IndicatorTailPrev,
  type OverlayId,
  type Series,
  type SubPaneId,
  type SubPaneView
} from '@shared/utils/indicators'
import { DEFAULT_CHART_THEME } from '@shared/types/chart-theme'
import { axisBorderColor, useChartThemeStore } from '../../stores/chart-theme-store'
import { useTimezoneStore } from '../../stores/timezone-store'
import { tzPartsFromSec } from '@shared/types/timezone'
import { useT, translateLabel } from '../../i18n'
import { DrawingBridge } from './drawing-bridge'
import { HANDLE_SCALE_NORMAL } from './chart-scale-options'
import {
  TIME_AXIS_HIT_BAND_PX,
  PRICE_AXIS_STUB_PX,
  computeTimeAxisResetSpan
} from './chart-axis-reset'
import { AutoScaleButton } from './AutoScaleButton'
import { followPriceOnReveal } from '../../hooks/usePriceAxisZoom'
import { useDrawingProperties } from './drawing-properties/useDrawingProperties'
import { normalizeInterval } from './drawing-properties/visibility-meta'
import type { DrawingKind } from 'lightweight-charts-drawing'
import type { SavedDrawing } from '../../stores/training-store'
import { drawTrades, focusLogicalRange } from './trade-lines'
import { buildTradeMapping } from './trade-mapping'
import {
  publishCrosshair,
  subscribeCrosshair,
  drawCrosshairBand,
  accentColorOf,
  nextCrosshairSource
} from './chart-crosshair'
import type { ToolKind } from './drawing-toolbar-groups'

/** 刻度 / 十字线星期文案（bug15③ TradingView 式格式）；下标与 tzPartsFromSec().weekday 一致（0 = 周日） */
const WEEKDAY_KEYS = [
  'chart.weekdaySun',
  'chart.weekdayMon',
  'chart.weekdayTue',
  'chart.weekdayWed',
  'chart.weekdayThu',
  'chart.weekdayFri',
  'chart.weekdaySat'
] as const
import {
  ENTRY_BUY_COLOR,
  ENTRY_SELL_COLOR,
  SL_COLOR,
  TP_COLOR,
  TRAIL_COLOR,
  isTrailingStop,
  riskTitle
} from './position-lines'
import { PendingTicket, type PendingOrderView } from './pending-ticket'
import { IndicatorLegend, type IndicatorRow } from './IndicatorLegend'
import { usePriceAxisZoom } from '../../hooks/usePriceAxisZoom'

interface Props {
  /** 1 分钟原始 K 线（本会话全量） */
  rawBars: Bar[]
  /** 当前已揭示到哪一秒（含）—— 副图只能画到这儿 */
  revealTime: number
  /** 这个窗口要显示的周期 */
  timeframe: string
  /**
   * V4：当前回放步长周期（焦点窗周期），null=主图整根口径（消费方回退为 mainTimeframe）。
   * 本窗周期 T > stepTf 时最后一根是进行中；T <= stepTf 时只画已收盘。
   */
  stepTf?: string | null
  digits: number
  symbol: string
  /** 主图实例：用来双向同步时间范围 */
  mainChart: IChartApi | null
  /**
   * 主图的 K 线 series。
   * 跨图十字线要用它换算价格 —— `setCrosshairPosition(price, time, series)` 的第三个
   * 参数就是「按哪个 series 的价格轴来定位」，光有时间轴画不出横线。
   */
  mainSeries: ISeriesApi<'Candlestick'> | null
  /** 这个窗口是不是「选中的那个」：只影响描边、快捷键落点和播放时的独立性 */
  active: boolean
  /** 回放是不是正在播放：副窗自己驱动播放时，主图不要被它的时间范围带走 */
  playing: boolean
  /**
   * 要不要跟随主窗口的时间范围。
   * 开：两边双向同步（在哪个窗口拖，另一个都跟着走）。
   * 关：这个窗口脱钩，主图怎么动都不碰它，它自己也能随便缩放/平移。
   */
  follow: boolean
  /**
   * 「跟随最新 K 线」开关，与 follow 完全解耦。
   * 给没有主图实例可跟随的窗口用（浮窗）：开启后，只要本窗视野还贴着最新一根，
   * 回放推进新根到达时就按新增根数平移；用户已经翻到历史区则一步不动。
   * 只改本窗视野，不广播、不跨窗同步，遵守「各窗缩放互不影响」。
   */
  autoAnchorLatest?: boolean
  /** 本窗口的主图叠加指标（每个窗口各一份，互不影响） */
  overlays: IndicatorInstance[]
  /** 本窗口的副图指标（每个实例独占一块 pane） */
  subPanes: IndicatorInstance[]
  /** 改本窗口某个指标实例的参数（图例里点的） */
  onIndicatorParams?: (kind: IndicatorKind, uid: string, key: string, value: number) => void
  /** 改本窗口某个指标实例某条线的颜色 */
  onIndicatorColor?: (kind: IndicatorKind, uid: string, slot: string, color: string) => void
  /** 本窗口指标参数 + 颜色恢复默认 */
  onIndicatorReset?: (kind: IndicatorKind, uid: string) => void
  /** 从本窗口图例里移除某个指标实例 */
  onIndicatorRemove?: (kind: IndicatorKind, uid: string) => void
  /** 图例小眼睛：隐藏 / 重新显示本窗口的某个指标 */
  onIndicatorHidden?: (kind: IndicatorKind, uid: string, hidden: boolean) => void
  /** 抬头上的名字：窗口 2 / 窗口 3 */
  label: string
  /** 已平仓的历史交易：所有窗口都要看得见 */
  trades: ClosedTrade[]
  /** 当前持仓：三个窗口都要画开仓 / 止损 / 止盈线，并且都能拖 */
  positions: Position[]
  /** 当前操作焦点那笔持仓：线和标签亮一点 */
  activePositionId: string | null
  onSelectPosition: (positionId: string) => void
  onSlChange: (positionId: string, price: number) => void
  onTpChange: (positionId: string, price: number) => void
  /** 止损/止盈轴上金额文案；和主图、持仓卡共用同一套 */
  riskPnlLabel?: (position: Position, kind: 'sl' | 'tp') => string
  /**
   * 待确认下单：只有「当前选中的窗口」会拿到它。
   * 在哪个窗口按 B/S，票面、开仓线和拖动就落在哪个窗口。
   */
  pendingOrder?: PendingOrderView | null
  onPendingSlChange?: (price: number) => void
  onPendingTpChange?: (price: number) => void
  onPendingConfirm?: () => void
  onPendingCancel?: () => void
  /** 报告/日志里点选的那一笔：所有窗口都高亮，并且都各自跳到这笔成交上 */
  focusedTrade: ClosedTrade | null
  /** 定位序号：同一笔被反复点选时用它强制重新定位 */
  focusSeq: number
  /**
   * V26.2：下单完成序号。变化时无条件强制解锁横向缩放——
   * 拖风险线期间若 mouseup 恢复链路丢掉，下单完成这个确定节点保证解开。
   */
  orderSubmitSeq?: number
  /**
   * 「归位」信号：主窗口按空格 / 点归位时 +1。
   * 只有收到信号的那个副窗把视野拉回最新一根 —— 播放过程中绝不自己动。
   */
  recenterSeq: number
  /** V25：本格 id（浮窗传自己的 paneId）；配合 recenterPaneId 做定向归位 */
  paneId?: string
  /** V25：本次归位目标格；不传时只按 active 判定（浮窗用本地序号，不读主窗快照） */
  recenterPaneId?: string
  /** 浮窗归位到最新：解除 usePopupDataWindow 的定位锁与回看锁（分屏格子不用传） */
  onRecenterLatest?: (() => void) | null
  onTimeframeChange: (tf: string) => void
  /** 点抬头那个「跟随 / 独立」按钮 */
  onToggleFollow: () => void
  /**
   * 点抬头「弹出为独立窗口」按钮（多窗口）；不传就不显示这个按钮。
   * 弹出后主窗对应格子显示占位，内容由弹窗接手。
   */
  onPopout?: (() => void) | null
  /**
   * F6：按住抬头拖拽拖出浮窗。参数为松手时的屏幕坐标（已扣掉指针相对抬头的偏移），
   * 不传则不支持拖拽。右上角按钮仍走 onPopout（默认位置）。
   */
  onDragPopout?: ((bounds: { x: number; y: number; width: number; height: number }) => void) | null
  /** 这个格子当前是不是已经弹成独立窗口（按钮高亮用） */
  popped?: boolean
  /** 本窗口的画线（TradingView 式绘图，每窗独立一份） */
  drawings?: SavedDrawing[]
  /** 画线变化（库 → 宿主，宿主持久化到本窗状态） */
  onDrawingsChange?: ((list: SavedDrawing[]) => void) | null
  /** 当前武装的画线工具：bug16④ 全窗武装（与主屏/浮窗一致，无需先点选本窗） */
  activeTool?: ToolKind
  /** bug16：锁定绘图（库 view-only），不分激活态，所有窗统一生效 */
  drawingsLocked?: boolean
  /** 全部隐藏绘图（开=遮盖当前所有线且不可选中），所有窗统一生效 */
  drawingsHidden?: boolean
  /**
   * bug15③验：十字线模式标志（与画线武装解耦）。
   * bug16④ 后 activeTool 已全窗武装，本标志保留为十字线发布的独立门控
   * （画线武装语义变化不影响十字线联动链路）。
   */
  crosshairMode?: boolean
  /** 一次性工具落笔结束后回调宿主撤下武装态（与主图一致） */
  onToolChange?: ((tool: ToolKind) => void) | null
  /** 抬头右侧关闭；不传就不显示（浮窗只用系统 X） */
  onClose?: () => void
  /** 抬头扩展位：浮窗放本地指标按钮；主窗内副图不传 */
  headerExtra?: React.ReactNode
  /** bug17：浮窗顶栏收藏条插槽（attached 态横排；仅浮窗传入） */
  headerFavoriteBar?: React.ReactNode
  /** 抬头形态：popup 用 36px 标题栏（含系统按钮占位），embedded 保持 22px 拖出条 */
  chromeMode?: 'popup' | 'embedded'
  /**
   * 浮窗抬头左扩量（=左侧工具栏列宽，按 scale 推导）。
   * 仅 popup 传入：抬头向左覆盖工具栏让出的顶部 36px，视觉上成为横跨全宽的标题栏；
   * embedded 不传，主窗内副图 22px 抬头与拖出手势保持原样。
   */
  headerInsetLeft?: number
  /**
   * A 方案（浮窗数据窗口化）：窗口元信息。仅浮窗传入；主窗内副图不传 → 行为字节级不变。
   * 结构兼容 popup/use-popup-data-window 的 DataWindowMeta，这里内联窄化避免跨层 import。
   */
  windowMeta?: {
    /** 数据集/会话身份：翻页不变、换数据变；用于区分"翻页保持视野"与"换数据归位" */
    identity?: string
    /** 当前页标识（含窗口左界），翻页变化；用于防连环锚点随翻页重置 */
    pageId?: string
    from: number
    to: number
    hasOlder: boolean
    /** 右侧是否还有更新的已揭示数据（布尔，避免时间戳/下标单位混用，P1-1） */
    hasNewer?: boolean
    windowBars: number
  } | null
  /** 视野接近窗口左界（距左界 < 20%）时回调，宿主据此 loadOlder 补更早数据 */
  onWindowNearLeft?: (() => void) | null
  /** 视野接近当前窗口右界时回调，宿主据此 loadNewer 右补左删（P0-2） */
  onWindowNearRight?: (() => void) | null
  /** 视野是否贴最新端（R5：false=用户回看中，宿主暂停窗口跟随右滑） */
  onWindowLiveEdge?: ((atLive: boolean) => void) | null
  /**
   * 定位目标不在当前数据窗口时回调（宿主 jumpToTime 补数据）。
   * 仅浮窗窗口化模式传；分屏不传（全量数据无需补）。
   */
  onFocusOutOfWindow?: ((time: number) => void) | null
  /** 阶段 3：主窗内分屏格子接入与浮窗同构的恒定窗口（浮窗外层已窗口化，不传） */
  gridWindow?: boolean
  /** BUG-1：数据库里是否还有早于已加载最左端的历史 */
  hasDbOlder?: boolean
  /** BUG-1：触及内存最左端时向 SQLite 补载更早历史 */
  onNeedOlderHistory?: () => void
}

type Range = { from: number; to: number }
/** 只用到时间轴这两个方法 —— 收窄类型就不必关心 lightweight-charts 的泛型 */
type TimeScaleLike = ITimeScaleApi<Time>
/**
 * 程序化推送后的静默窗长度（毫秒）。
 * 够盖住 setVisibleRange 之后图表自己再落定那一两次回调，又不至于把用户紧接着的
 * 一次真实拖动也吞掉。
 */
const SYNC_MUTE_MS = 150
/**
 * 点订单归位后，主图推过来的时间范围要静默这么久。
 *
 * 点一笔成交时所有窗口都会各自定位一次；主图也在同一轮里改了时间范围，
 * 跟随中的副窗如果立刻把主图的范围接过来，就会把本窗刚摆好的「150 根」覆盖掉
 * （M5 的 150 根和 H1 的 150 根根本不是同一段时间）。留一个覆盖两三次绘制循环的
 * 静默窗，让每个窗口先把自己的定位落稳；用户随后真正拖动主图时，事件早已过了窗口期。
 */
const FOCUS_SYNC_MUTE_MS = 400
/** 第一次落图 / 换回测集时，默认给多少根 K 线的视野 */
const DEFAULT_VISIBLE_BARS = 80
/**
 * 问题①：视野右端允许越过数据末位的最多根数（= pinLogicalRange 钳位放行的留白）。
 * 与 BR-EDGE / 方案C 的 minPad 上限（Math.min(30, ...)）保持一致——回放贴边推进时
 * target.to = 数据末位 + minPad，钳位必须放行这段留白，否则最新 K 线会被拉回贴死价格轴。
 * 换窗竞态的旧大索引超出量远大于 30，仍会被钳位砍掉，不会复发「只剩 2 根」。
 */
const PLAYBACK_RIGHT_PAD = 30
/**
 * 「最新一根」右侧预留大约多少**时间**。
 *
 * 两个作用：
 *  1) rightOffset=0 会把最后一根**中心**顶在右边界上，留白后最新一根完整可见；
 *  2) 播放时视野完全不动（不自动跟随），新 K 线只会慢慢填进这段留白，
 *     20 分钟内最新一根仍然在窗口里，不会“刚播几根就溢出到窗户外”。
 *
 * 换算成根数时按周期夹在 2~20 根：M1 是 20 根，M30/H1 只留 2 根，
 * 不会让粗周期窗口右边空出一大段。
 */
const LIVE_MARGIN_SECONDS = 20 * 60
/** 价格线抓取判定 / 真正开始拖动的像素阈值 */
const POS_HIT_TOLERANCE = 9
const POS_DRAG_START_PX = 3
/** 待确认单在命中判定里的伪 id */
const PENDING_ID = '__pending_order__'

type AnySeries = ISeriesApi<'Line'> | ISeriesApi<'Histogram'>

/** 读某个时间轴当前的可视范围；还算不出来时给 null */
function readRange(ts: TimeScaleLike): Range | null {
  const r = ts.getVisibleRange()
  if (!r || r.from == null || r.to == null) return null
  const from = Number(r.from)
  const to = Number(r.to)
  if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) return null
  return { from, to }
}

function pushRange(ts: TimeScaleLike, r: Range): void {
  ts.setVisibleRange({ from: r.from as UTCTimestamp, to: r.to as UTCTimestamp })
}

/** 按周期算右侧留白根数：M1 约 20 根，M5 约 4 根，M30 以上至少 2 根 */
function latestRightPad(tf: string): number {
  const secs = timeframeSeconds(tf)
  if (secs <= 0) return 2
  return Math.max(2, Math.min(20, Math.round(LIVE_MARGIN_SECONDS / secs)))
}

/** 跟随窗口右侧留白：约视窗宽度的 10%，夹在 2~30 根 */
function followPad(span: number): number {
  return Math.max(2, Math.min(30, Math.round(span * 0.1), Math.max(2, Math.floor(span) - 2)))
}

/**
 * 与主图同款的价格轴指纹：取面板顶端和下方 1000px 的价格，两点定一条线性换算。
 * 比单点采样敏感得多（价格轴缩放/自动缩放 settling 都能捕捉到），
 * 成交连线的 y 全靠它对齐。空数据时返回空串占位。
 */
function priceScaleSignature(series: ISeriesApi<'Candlestick'>): string {
  const top = series.coordinateToPrice(0)
  const bottom = series.coordinateToPrice(1000)
  if (top == null || bottom == null) return ''
  return `${top}|${bottom}`
}

/** K 线 pane 相对宿主容器的上下边界（指标 pane 不画成交连线） */
function mainPaneRange(chart: IChartApi, hostRect: DOMRect): { top: number; bottom: number } {
  const el = chart.panes()[0]?.getHTMLElement()
  if (el) {
    const r = el.getBoundingClientRect()
    if (r.height > 0) return { top: r.top - hostRect.top, bottom: r.bottom - hostRect.top }
  }
  return { top: 0, bottom: hostRect.height }
}

/** 把视野落到「最新一根 + 右侧留白」，保持原来的根数（夹在合理范围内） */
function latestLogicalRange(lastIndex: number, span: number, pad: number): Range {
  const n = Math.max(1, Math.min(2000, Math.round(span)))
  const to = lastIndex + pad
  return { from: Math.max(0, to - n), to }
}

export function SecondaryChart({
  rawBars,
  revealTime,
  timeframe,
  stepTf = null,
  digits,
  symbol,
  mainChart,
  mainSeries,
  active,
  playing,
  follow,
  autoAnchorLatest = false,
  label,
  trades,
  positions,
  activePositionId,
  onSelectPosition,
  onSlChange,
  onTpChange,
  riskPnlLabel,
  overlays,
  subPanes,
  onIndicatorParams,
  onIndicatorColor,
  onIndicatorReset,
  onIndicatorRemove,
  onIndicatorHidden,
  pendingOrder,
  onPendingSlChange,
  onPendingTpChange,
  onPendingConfirm,
  onPendingCancel,
  focusedTrade,
  focusSeq,
  orderSubmitSeq,
  recenterSeq,
  paneId,
  recenterPaneId,
  onRecenterLatest = null,
  onTimeframeChange,
  onToggleFollow,
  onPopout = null,
  onDragPopout = null,
  popped = false,
  drawings = [],
  onDrawingsChange = null,
  activeTool = null,
  crosshairMode = false,
  /** bug16：锁定绘图（库 view-only） */
  drawingsLocked = false,
  /** 全部隐藏绘图 */
  drawingsHidden = false,
  onToolChange = null,
  onClose,
  headerExtra = null,
  headerFavoriteBar = null,
  chromeMode = 'embedded',
  headerInsetLeft = 0,
  windowMeta = null,
  onWindowNearLeft = null,
  onWindowNearRight = null,
  onWindowLiveEdge = null,
  onFocusOutOfWindow = null,
  gridWindow = false,
  hasDbOlder = false,
  onNeedOlderHistory
}: Props): React.JSX.Element {
  const { t, locale } = useT()
  const theme = useChartThemeStore((s) => s.theme ?? DEFAULT_CHART_THEME)
  const timezone = useTimezoneStore((s) => s.effective)

  const hostRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  /** 十二轮 P2-2：拖拽中延后翻页，与主图 pointerDownRef 对称 */
  const pointerDownRef = useRef(false)
  // A 方案：窗口边界检测用 ref 读最新有效窗口（见下方 effectiveWindowMeta 赋值）
  const windowMetaRef = useRef(windowMeta)
  /** 上次的数据集/会话身份：窗口化翻页时 rawBars 引用变但 identity 不变，不归位 */
  const prevIdentityRef = useRef<string | null>(null)
  const onWindowNearLeftRef = useRef(onWindowNearLeft)
  const onWindowLiveEdgeRef = useRef(onWindowLiveEdge)
  const lastLiveEdgeRef = useRef(true)
  const chartRef = useRef<IChartApi | null>(null)
  const seriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null)
  /** 画线桥：TradingView 式绘图引擎（与主图同一套桥） */
  const bridgeRef = useRef<DrawingBridge | null>(null)
  // 建桥 effect 不依赖 locale（加依赖会重建整张图）；用 ref 让闭包读到当前语言
  const localeRef = useRef(locale)
  localeRef.current = locale
  // 画线属性框（三端共用同一 hook，与主图行为一致）
  const { onDblClickDrawing, dialogNode } = useDrawingProperties({ bridgeRef, timeframe })
  /** A1：副窗/浮窗补齐就地改字（与主图一致） */
  const [textEdit, setTextEdit] = useState<{ id: string; x: number; y: number; initial: string } | null>(null)
  const textEditCancelRef = useRef(false)
  /** A1：就地改字提交/取消（与主图同一语义） */
  const commitTextEdit = useCallback(
    (value: string) => {
      const edit = textEdit
      if (!edit) return
      setTextEdit(null)
      if (textEditCancelRef.current) {
        textEditCancelRef.current = false
        return
      }
      const label = value.trim()
      if (label === edit.initial) return
      const bridge = bridgeRef.current
      if (!bridge) return
      if (label) bridge.updateText(edit.id, label)
      else bridge.remove(edit.id)
    },
    [textEdit]
  )
  const cancelTextEdit = useCallback(() => {
    textEditCancelRef.current = true
    setTextEdit(null)
  }, [])
  const drawingsRef = useRef<SavedDrawing[]>(drawings)
  const toolRef = useRef<ToolKind>(activeTool)
  /** 锁定/隐藏最新值：建桥 effect 依赖稳定引用，补应用一次（重启后初始 true 时状态 effect 早于建桥会漏掉） */
  const lockedRef = useRef(drawingsLocked)
  lockedRef.current = drawingsLocked
  const hiddenRef = useRef(drawingsHidden)
  hiddenRef.current = drawingsHidden
  /**
   * 进入画线工具前的「非画线态」（null=移动 / 'crosshair'=十字线）。
   * 一次性工具画完归还到此处（与主图同口径）：画线前是移动就回移动、是十字线就回十字线。
   */
  const preDrawToolRef = useRef<ToolKind>(activeTool === 'crosshair' || activeTool === null ? activeTool : 'crosshair')
  /** bug15③验：十字线模式标志（与画线武装解耦，非激活分屏也能发布） */
  const crosshairModeRef = useRef(!!crosshairMode)
  /** bug15③：跨图十字线联动 —— 其他窗的悬停时刻+周期宽度（null = 无高亮）与本窗实例 id */
  const crosshairRemoteRef = useRef<{ time: number; source: string; span: number } | null>(null)
  const crosshairIdRef = useRef(nextCrosshairSource())
  const crosshairRafRef = useRef(0)
  /**
   * 二轮复核后实测修复：收到别人的广播 → 程序化 setCrosshairPosition 会触发本窗
   * crosshairMove，若不再挡一道，onSync 会把这次「回声」再广播出去，形成循环——
   * 表现是所有图（含鼠标所在格）都亮起竖带且跳动。收到广播时设静默窗，
   * onSync 在静默窗内跳过广播，从根上断掉回声链。
   */
  const crosshairEchoMuteRef = useRef(0)
  /** 三轮复核 2.1：广播 effect 闭包不含 timeframe，用随渲染同步的 ref 取最新周期 */
  const timeframeRef = useRef(timeframe)
  timeframeRef.current = timeframe
  const onDrawingsChangeRef = useRef(onDrawingsChange)
  onDrawingsChangeRef.current = onDrawingsChange
  const onToolChangeRef = useRef(onToolChange)
  onToolChangeRef.current = onToolChange
  /**
   * 建图后放进 state：IndicatorLegend 需要 IChartApi 实例来订阅十字线、量 pane 高度。
   * 只放 ref 的话建图不会触发重渲染，图例要等下一次别的状态变化才挂得上来。
   */
  const [chartApi, setChartApi] = useState<IChartApi | null>(null)
  /** 指标 series：key = `${uid}:${lineKey}`，十字线读数和移除时都靠它 */
  const indicatorRefs = useRef<Map<string, AnySeries>>(new Map())
  /** 持仓价格线：每笔一组开仓 / SL / TP，三线都展示在副窗里 */
  const posLinesRef = useRef<
    Map<string, { entry?: IPriceLine; sl?: IPriceLine; tp?: IPriceLine; pending?: IPriceLine }>
  >(new Map())
  const positionsRef = useRef<Position[]>(positions)
  positionsRef.current = positions
  /** 副窗里正在拖的那条持仓线 */
  const posDragRef = useRef<{
    id: string
    key: 'sl' | 'tp' | 'risk'
    mode: 'free' | 'sl' | 'tp'
    startY: number
    moved: boolean
  } | null>(null)
  /**
   * 与主图同一套右轴滚轮缩放：只改本窗自己的价格轴，不碰时间轴，
   * 也不往主图/其它副窗广播 —— 各窗缩放互不影响（只同步「逻辑」，不同步「状态」）。
   */
  usePriceAxisZoom({
    containerRef: hostRef,
    chartRef,
    seriesRef,
    shouldIgnore: () => posDragRef.current !== null
  })
  /** 自由拖开仓线时，第一次确定的方向锁死，避免 1px 抖动先建一条极窄止盈 */
  const riskKindRef = useRef<'sl' | 'tp' | null>(null)
  /** V25：拖线锁死恢复函数（每个图表实例一份），供切周期 effect 兜底调用 */
  const restoreInteractionRef = useRef<(() => void) | null>(null)
  /** V26/Q2：拖线横向锁 owner（组件级，effect 重建不丢锁） */
  const scrollLockedByDragRef = useRef(false)
  /** 待确认单快照 + 价格线；只在当前选中的副窗里存在 */
  const pendingRef = useRef<PendingOrderView | null>(pendingOrder ?? null)
  pendingRef.current = pendingOrder ?? null
  const pendingLinesRef = useRef<{ entry?: IPriceLine; sl?: IPriceLine; tp?: IPriceLine }>({})
  const pendingCbRef = useRef({
    sl: onPendingSlChange,
    tp: onPendingTpChange,
    confirm: onPendingConfirm,
    cancel: onPendingCancel
  })
  pendingCbRef.current = {
    sl: onPendingSlChange,
    tp: onPendingTpChange,
    confirm: onPendingConfirm,
    cancel: onPendingCancel
  }
  /** 上一批数据的第一根时间 / 根数：用来判断「只是最后一根在走」还是「换了一批」 */
  const firstTimeRef = useRef(0)
  const lenRef = useRef(0)
  /**
   * 四大问题·问题4：上一批灌给 LWC 的 bars（setData 之前保存）。
   * 窗口化翻页到跨度上限后，左补1000根同时右裁1000根，bars.length 不再增长，
   * 旧「按 bars.length 增量平移」失效，原样钉回旧索引会让画面每 600ms 瞬移 1000 根。
   * 用时间锚点二分映射：取旧视野中心 K 线的时间，在新 bars 里查新下标，delta = newIdx - oldIdx，
   * 无论左右裁剪多少都严格锁死用户正在看的那段行情。
   */
  const prevBarsRef = useRef<Bar[]>([])
  /**
   * 上一份 1 分钟源数据的引用。
   * 播放推进时 rawBars 是同一个数组；只有换会话 / 重新载入才会换引用 ——
   * 用它区分「新数据要落到最新」和「同一次回放里继续推进，视野必须钉住」。
   */
  const prevRawBarsRef = useRef<Bar[] | null>(null)
  /** bug16③：上一份数据的周期（切周期 = 换数据 → 视野重置，别套旧逻辑范围） */
  const prevTfRef = useRef<string | null>(null)
  /** 这些数据是灌给哪个 series 的。图表重建过（StrictMode 双挂载）就必须整批重灌 */
  const ownerRef = useRef<ISeriesApi<'Candlestick'> | null>(null)
  /** 当前是不是在跟随主图（进 ref，免得数据 effect / 订阅回调因为开关变化重跑） */
  const followRef = useRef(follow)
  followRef.current = follow
  /** 浮窗专用：跟随最新 K 线，与 follow 解耦（没有主图实例可跟） */
  const autoAnchorRef = useRef(autoAnchorLatest)
  autoAnchorRef.current = autoAnchorLatest
  /** 当前选中的窗口 / 是否正在播放：副窗自己驱动播放时，主图 ↔ 副窗互不同步 */
  const activeRef = useRef(active)
  activeRef.current = active
  const playingRef = useRef(playing)
  playingRef.current = playing
  /** 主图进 ref：alignToMain 挂在 rAF 里，闭包读不到最新 props */
  const mainChartRef = useRef<IChartApi | null>(mainChart)
  mainChartRef.current = mainChart
  /** 主图 K 线 series 也进 ref：判断主图是不是贴着最新时要用它的根数 */
  const mainSeriesRef = useRef<ISeriesApi<'Candlestick'> | null>(mainSeries)
  mainSeriesRef.current = mainSeries

  /** 成交连线与定位都读 ref：它们挂在 rAF / 事件回调里，闭包读不到最新 props */
  const tradesRef = useRef<ClosedTrade[]>(trades)
  tradesRef.current = trades
  const focusedRef = useRef<ClosedTrade | null>(focusedTrade)
  focusedRef.current = focusedTrade
  /** 上一次「点订单」给本窗摆视野的时刻（见 FOCUS_SYNC_MUTE_MS）；-Infinity = 还没点过 */
  const focusAtRef = useRef(Number.NEGATIVE_INFINITY)
  const barsRef = useRef<Bar[]>([])
  /** 被定位那笔的开/平仓价格线 */
  const focusLinesRef = useRef<IPriceLine[]>([])
  /** 价格轴自动缩放的探针：拿它换算出的 y 变了就说明纵轴动过，要重画 */
  const probePriceRef = useRef(0)

  const [menuOpen, setMenuOpen] = useState(false)

  // ----- F6：抬头拖拽拖出浮窗 -----
  const DRAG_THRESHOLD = 6
  type DragOrigin = { dx: number; dy: number; w: number; h: number; startX: number; startY: number; moved: boolean }
  const dragOriginRef = useRef<DragOrigin | null>(null)
  const [dragPreview, setDragPreview] = useState<{ x: number; y: number; w: number; h: number } | null>(null)

  const onDragPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!onDragPopout || popped || e.button !== 0) return
      const host = e.currentTarget.closest('[data-subchart-root]') as HTMLElement | null
      const rect = (host ?? e.currentTarget).getBoundingClientRect()
      // 记录指针相对窗口左上角的偏移（C3：避免落点跳到指针右下方）
      dragOriginRef.current = {
        dx: e.clientX - rect.left,
        dy: e.clientY - rect.top,
        w: Math.max(360, Math.round(rect.width)),
        h: Math.max(280, Math.round(rect.height)),
        startX: e.clientX,
        startY: e.clientY,
        moved: false
      }
      e.currentTarget.setPointerCapture(e.pointerId)
    },
    [onDragPopout, popped]
  )

  const onDragPointerMove = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    const o = dragOriginRef.current
    if (!o) return
    // 阈值判定：未超过 6px 不进入拖拽态，避免单击抬头误弹窗
    if (!o.moved) {
      if (Math.abs(e.clientX - o.startX) < DRAG_THRESHOLD && Math.abs(e.clientY - o.startY) < DRAG_THRESHOLD) return
      o.moved = true
      // 拖出浮窗优先于画线：撤下武装并取消未完成的落笔，
      // 否则画线库会把这次手势当成一次落笔，拖出后图上莫名多一条线。
      if (toolRef.current !== null) {
        bridgeRef.current?.cancelPending()
        toolRef.current = null
        onToolChangeRef.current?.(null)
      }
    }
    setDragPreview({ x: e.clientX - o.dx, y: e.clientY - o.dy, w: o.w, h: o.h })
  }, [])

  const finishDrag = useCallback(
    (e: React.PointerEvent<HTMLDivElement>, cancel: boolean) => {
      const o = dragOriginRef.current
      if (!o) return
      dragOriginRef.current = null
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId)
      }
      const preview = dragPreview
      setDragPreview(null)
      // 未越过阈值（单击）或取消时不弹窗
      if (cancel || !o.moved || !preview) return
      onDragPopout?.({ x: preview.x, y: preview.y, width: preview.w, height: preview.h })
    },
    [dragPreview, onDragPopout]
  )

  // Esc 取消拖拽
  useEffect(() => {
    if (!dragPreview) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        dragOriginRef.current = null
        setDragPreview(null)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [dragPreview])

  /**
   * 副周期数据：先二分找到「已揭示」的最后一根原始 K 线，再聚合（V4 按周期层级分流）。
   *
   * 不能直接聚合全量再截断 —— 聚合出来的最后一根会把游标之后的原始 K 线
   * 也算进 high/low/close，等于提前泄露了收盘价。只喂已揭示的部分。
   *
   * V4：本窗周期 T > stepTf S 时，最后一根是"进行中"（原逻辑）；
   * T <= S 时先过 closedRevealCut 闸门，只画已收盘 K 线（浮窗每步一根收盘）。
   * 指标 / series / 成交映射全吃这个 bars，自动跟随同一口径。
   */
  /**
   * bug15②：聚合结果增量缓存。
   * 回放推进时 rawBars 前缀只延长（end 变大）：从「缓存末桶的桶起点」开始只
   * 重聚合尾部（通常 ≤ 一个桶的 M1 根数），头部直接复用 —— 复杂度 O(桶内根数)，
   * 不再每次对数万根 M1 全量切片+聚合。后退（end 变小）/换数据/换周期走全量。
   */
  const aggCacheRef = useRef<{ raw: Bar[]; tf: string; end: number; bars: Bar[] } | null>(null)
  // P2-3：纯追加由「递增代号 + 只读快照」标记，取代一次性布尔标志。
  // 每次 bars 计算生成一个新快照 { gen, appended }：纯追加时 gen++、appended=true；
  // 非追加（后退/换数据/换周期）gen 不变、appended=false。
  // 消费者一律读快照（纯读），不再靠某个 effect 事后把共享布尔清成 false
  // ——消除跨 effect 的时序耦合，StrictMode 双跑/顺序调整都不会误判。
  const appendSnapRef = useRef<{ gen: number; appended: boolean }>({ gen: 0, appended: false })
  /** bug15②：指标 series 增量 update 用——上一次灌数据的 bars 长度与结构签名 */
  const indPrevLenRef = useRef(0)
  const indStructureRef = useRef('')

  const fullBars = useMemo(() => {
    // 默认本次非追加：生成新快照对象（消费者读快照，不做清零）。
    const mark = (appended: boolean): void => {
      const prev = appendSnapRef.current
      appendSnapRef.current = { gen: appended ? prev.gen + 1 : prev.gen, appended }
    }
    if (rawBars.length === 0) {
      aggCacheRef.current = null
      mark(false)
      return []
    }
    let end: number
    if (!revealTime) {
      end = rawBars.length
    } else if (isPeriodLarger(timeframe, stepTf)) {
      const cut = indexAtTime(rawBars, revealTime)
      end = rawBars[cut] && rawBars[cut].time <= revealTime ? cut + 1 : 0
      if (end <= 0) {
        aggCacheRef.current = null
        mark(false)
        return []
      }
    } else {
      const cutTime = closedRevealCut(rawBars, revealTime, timeframe)
      end = indexAtTime(rawBars, cutTime) + 1
    }

    const cache = aggCacheRef.current
    if (cache && cache.raw === rawBars && cache.tf === timeframe && cache.end === end) {
      mark(false) // 同桶内推进：bars 引用不变，结果与上次完全相同
      return cache.bars
    }
    if (
      cache &&
      cache.raw === rawBars &&
      cache.tf === timeframe &&
      cache.end > 0 &&
      end > cache.end &&
      cache.bars.length > 0
    ) {
      // 增量：从缓存末桶的桶起点所在的原始下标开始重聚合尾部
      const lastBucketTime = cache.bars[cache.bars.length - 1].time
      let from = cache.end - 1
      while (from > 0 && bucketStart(rawBars[from].time, timeframe) === lastBucketTime) from -= 1
      const tailFrom = bucketStart(rawBars[from].time, timeframe) === lastBucketTime ? from : from + 1
      const head = tailFrom === 0 ? [] : cache.bars.slice(0, -1)
      const tailAgg = aggregateBars(rawBars.slice(tailFrom, end), timeframe)
      const result = head.concat(tailAgg)
      mark(true)
      aggCacheRef.current = { raw: rawBars, tf: timeframe, end, bars: result }
      return result
    }
    const result = aggregateBars(rawBars.slice(0, end), timeframe)
    mark(false)
    aggCacheRef.current = { raw: rawBars, tf: timeframe, end, bars: result }
    return result
  }, [rawBars, timeframe, revealTime, stepTf])

  /**
   * 阶段 3：主窗分屏格子与浮窗统一使用 usePaneDataWindow 恒定窗口。
   * 在聚合后的显示周期上切片，窗口下游（时间锚点、nearLeft 左翻、指标灌数）
   * 直接复用浮窗已验证的同一套逻辑；浮窗外层已是窗口切片，不重复切片。
   */
  const fullBarsRef = useRef(fullBars)
  fullBarsRef.current = fullBars
  // 十一轮 P0-1：identity 含 sessionId:datasetId 但不含 fullBars[0].time，
  // 避免前置补载触发换会话重置/视野甩回最新
  const sessionIdentity = useTrainingStore((s) => {
    const a = s.activeSession
    return a ? `${a.id}:${a.dataset_id}` : 'none'
  })
  const gridIdentity = `${sessionIdentity}:${paneId}:${timeframe}`
  const gridWindowState = usePaneDataWindow({
    bars: fullBars,
    fullCount: fullBars.length,
    identity: gridIdentity,
    hasDbOlder,
    onNeedOlderHistory
  })
  const bars = gridWindow && gridWindowState.win
    ? fullBars.slice(gridWindowState.win.from, gridWindowState.win.to)
    : fullBars
  const effectiveWindowMeta = gridWindow && gridWindowState.win
    ? {
        identity: gridIdentity,
        pageId: gridWindowState.win.pageId,
        from: gridWindowState.win.from,
        to: gridWindowState.win.to,
        hasOlder: gridWindowState.win.hasOlder,
        hasNewer: gridWindowState.win.hasNewer,
        windowBars: gridWindowState.win.windowBars
      }
    : windowMeta
  const effectiveNearLeft = gridWindow ? gridWindowState.loadOlder : onWindowNearLeft
  // P0-2：分屏格子与独立浮窗统一支持右补左删
  const effectiveNearRight = gridWindow ? gridWindowState.loadNewer : onWindowNearRight
  const effectiveLiveEdge = gridWindow ? gridWindowState.setFollowLive : onWindowLiveEdge
  const effectiveFocusOut = gridWindow ? gridWindowState.jumpToTime : onFocusOutOfWindow
  windowMetaRef.current = effectiveWindowMeta
  onWindowNearLeftRef.current = effectiveNearLeft
  onWindowLiveEdgeRef.current = effectiveLiveEdge
  const onWindowNearRightRef = useRef(effectiveNearRight)
  onWindowNearRightRef.current = effectiveNearRight
  const onRecenterLatestRef = useRef(onRecenterLatest)
  onRecenterLatestRef.current = onRecenterLatest

  barsRef.current = bars

  // ---------- 建图 ----------
  useEffect(() => {
    const el = hostRef.current
    if (!el) return
    const t0 = useChartThemeStore.getState().theme ?? DEFAULT_CHART_THEME

    const chart = createChart(el, {
      autoSize: true,
      layout: {
        background: { color: t0.background },
        textColor: t0.textColor,
        fontSize: 10,
        fontFamily: 'Inter, ui-sans-serif, system-ui, sans-serif'
      },
      grid: {
        vertLines: { color: t0.gridColor, visible: t0.gridVisible },
        horzLines: { color: t0.gridColor, visible: t0.gridVisible }
      },
      rightPriceScale: {
        // 价格轴左沿分隔线：跟随主题（深 #2a2a2a / 浅 #dfe4ed），与 UI --border-subtle 对齐
        borderColor: axisBorderColor(t0),
        scaleMargins: { top: 0.15, bottom: 0.15 }
      },
      // 与主图一致：关掉原生时间轴双击复位，双击走下面的自定义逻辑，
      // 锚点永远落在真实 K 线；价格轴双击保留原生复位。
      handleScale: HANDLE_SCALE_NORMAL,
      timeScale: {
        // 时间轴上沿分隔线：跟随主题（深 #2a2a2a / 浅 #dfe4ed）
        borderColor: axisBorderColor(t0),
        timeVisible: true,
        secondsVisible: false,
        rightOffset: 0,
        /**
         * 新 K 线来了要不要自己把视野往右推。
         *
         * 交给下面的「数据 effect」按窗口角色决定，图表这边一律不动：
         * 只有正在被播放（选中）且贴在最右边的窗口跟着走，其它窗口原地不动。
         * 交给库自己推的话，所有窗口都会跟着动 —— 步进一根，别的窗口的视野就被改了。
         */
        shiftVisibleRangeOnNewBar: false,
        // 坐标轴刻度口径与主图 ReplayChart.fmtTickMark 一致：日界只留年月日（去星期，用户拍板），时刻 HH:mm
        // 星期只留在十字线标签（localization.timeFormatter）里，符合 bug15③ 验收口径
        tickMarkFormatter: (time: Time, type: TickMarkType): string => {
          const parts = tzPartsFromSec(Number(time), useTimezoneStore.getState().effective)
          const p = (n: number): string => String(n).padStart(2, '0')
          if (type === TickMarkType.DayOfMonth) {
            return `${parts.year}-${p(parts.month)}-${p(parts.day)}`
          }
          return `${p(parts.hour)}:${p(parts.minute)}`
        }
      },
      crosshair: {
        mode: t0.crosshairMagnet ? 1 : 0,
        vertLine: {
          color: t0.crosshairColor,
          width: t0.crosshairWidth,
          style: t0.crosshairStyle,
          // 底部时间轴要显示十字线对应的时刻，不能只画线不标时间
          labelVisible: t0.crosshairLabels,
          labelBackgroundColor: '#2a2a2a'
        },
        horzLine: {
          color: t0.crosshairColor,
          width: t0.crosshairWidth,
          style: t0.crosshairStyle,
          labelVisible: t0.crosshairLabels,
          labelBackgroundColor: '#2a2a2a'
        }
      },
      localization: {
        locale: 'zh-CN',
        // bug15③：十字线时间标签 TradingView 式「周一 2026-08-31 19:15」（去逗号）
        timeFormatter: (time: Time): string => {
          const parts = tzPartsFromSec(Number(time), useTimezoneStore.getState().effective)
          const p = (n: number): string => String(n).padStart(2, '0')
          const wd = t(WEEKDAY_KEYS[parts.weekday] ?? 'chart.weekdaySun')
          return `${wd} ${parts.year}-${p(parts.month)}-${p(parts.day)} ${p(parts.hour)}:${p(parts.minute)}`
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
      priceFormat: { type: 'price' as const, precision: 2, minMove: 0.01 }
    })

    chartRef.current = chart
    seriesRef.current = series
    setChartApi(chart)

    // 画线桥：副窗也能画线（每窗独立一份，存到本窗状态）
    bridgeRef.current = new DrawingBridge(chart, series, {
      bars: () => barsRef.current,
      onChange: (list) => {
        drawingsRef.current = list as SavedDrawing[]
        onDrawingsChangeRef.current?.(list as SavedDrawing[])
      },
      // A1：副窗/浮窗补齐就地改字，与主图一致
      onTextEdit: (id, x, y, initial) => {
        textEditCancelRef.current = false
        setTextEdit({ id, x, y, initial })
      },
      // 一次性工具：完成一次画线就撤下武装态，回到进入画线工具前的光标态。
      // 画线前是移动(null)就回移动、是十字线就回十字线（与主图同口径）。
      onGestureEnd: () => {
        if (toolRef.current === null || toolRef.current === 'crosshair') return
        const back = preDrawToolRef.current
        toolRef.current = back
        onToolChangeRef.current?.(back)
      },
      onDblClickDrawing,
      getElement: () => hostRef.current,
      locale: localeRef.current
    })
    bridgeRef.current.syncFromHost(drawingsRef.current)
    bridgeRef.current.setInterval(normalizeInterval(timeframe))
    bridgeRef.current.setTool(toolRef.current === 'crosshair' ? null : (toolRef.current as DrawingKind | null))
    // 补应用锁定/隐藏：首帧状态 effect 早于建桥执行、bridgeRef 为 null 会漏掉；持久化后初始 true 必须补上
    bridgeRef.current.setLocked(lockedRef.current)
    bridgeRef.current.setAllHidden(hiddenRef.current)

    if (import.meta.env.DEV) {
      ;(window as any).__rw_chart2 = { chart, series }
    }

    /**
     * 双击底部时间轴 → 复位到本窗当前 K 线（bars 已截到 revealTime，最后一根就是真实上限）。
     * 与主图同一套口径：禁用原生 time 复位；横向大小一起复位 —— 每根回到默认
     * 6px、可见根数随窗宽自适应（bug14①）。命中区/价格轴宽度口径见 chart-axis-reset.ts。
     */
    const onTimeAxisDblClick = (e: MouseEvent): void => {
      const rect = el.getBoundingClientRect()
      if (e.clientY < rect.bottom - TIME_AXIS_HIT_BAND_PX) return
      if (e.clientX > rect.right - PRICE_AXIS_STUB_PX) return
      const last = barsRef.current.length - 1
      if (last <= 0) return
      const span = computeTimeAxisResetSpan(rect.width, last)
      const to = last + 6
      const from = Math.max(0, to - span)
      // 标记程序化复位，别让这次设定被当成用户平移回推给主图
      muteRef.current.self = performance.now() + SYNC_MUTE_MS
      chart.timeScale().setVisibleLogicalRange({ from, to })
    }
    el.addEventListener('dblclick', onTimeAxisDblClick)

    return () => {
      chartRef.current = null
      seriesRef.current = null
      bridgeRef.current?.destroy()
      bridgeRef.current = null
      setChartApi(null)
      // 图没了，缓存的价格线 / 指标引用也失效；下一张图要靠 effects 重新建
      posLinesRef.current.clear()
      pendingLinesRef.current = {}
      indicatorRefs.current.clear()
      // 调试钩子要一起清掉，否则关掉副窗之后还读得到一个已经 remove 掉的死图表
      if (import.meta.env.DEV) (window as any).__rw_chart2 = null
      el.removeEventListener('dblclick', onTimeAxisDblClick)
      chart.remove()
    }
  }, [])

  // 宿主画线状态 → 画线桥（含旧格式自动迁移；迁移后回写一次宿主）
  useEffect(() => {
    const bridge = bridgeRef.current
    if (!bridge) {
      drawingsRef.current = drawings
      return
    }
    const migrated = bridge.syncFromHost(drawings)
    if (migrated) onDrawingsChangeRef.current?.(bridge.export() as SavedDrawing[])
    drawingsRef.current = bridge.export() as SavedDrawing[]
  }, [drawings])

  // Q3：揭示时间 → 画线桥，与主窗同一门控口径（回归线终点越界则整根隐藏）
  useEffect(() => {
    bridgeRef.current?.setRevealTime(revealTime || null)
  }, [revealTime])

  // 工具武装状态 → 画线桥（bug16④：全窗武装，与主屏/浮窗一致）
  useEffect(() => {
    toolRef.current = activeTool
    // 只在进入非画线态时记前态；画线工具武装期间不覆盖，供画完归还（与主图同口径）
    if (activeTool === null || activeTool === 'crosshair') preDrawToolRef.current = activeTool
    // 光标样式与主图对齐（一致性铁律）：选十字线/画线工具时显示十字光标，
    // 移动光标时恢复默认。此前副图/浮窗只同步了画线桥、漏了 style.cursor，
    // 导致工具已是十字线模式、鼠标却仍是箭头。
    if (hostRef.current) {
      hostRef.current.classList.toggle('drawing-eraser', activeTool === 'eraser')
      hostRef.current.style.cursor = activeTool === 'eraser' ? '' : activeTool ? 'crosshair' : ''
    }
    // bug15③：十字线不是画线工具，bridge 按 null 处理；橡皮擦同理（不落笔）
    bridgeRef.current?.setTool(
      activeTool === 'crosshair' || activeTool === 'eraser' ? null : (activeTool as DrawingKind | null)
    )
  }, [activeTool])

  // bug16：锁定绘图 → 库 view-only（不可选中/拖拽/编辑，也不可画新线）
  useEffect(() => {
    bridgeRef.current?.setLocked(!!drawingsLocked)
  }, [drawingsLocked])

  // 全部隐藏绘图：开关变化时遮盖/恢复当前所有线（方案1：期间新建的线不受影响）
  useEffect(() => {
    bridgeRef.current?.setAllHidden(!!drawingsHidden)
  }, [drawingsHidden])

  // bug15③验：十字线模式开关（与画线武装解耦——非激活分屏也要能发布十字线）
  useEffect(() => {
    crosshairModeRef.current = !!crosshairMode
    if (!crosshairMode) {
      crosshairRemoteRef.current = null
      publishCrosshair(null, crosshairIdRef.current, 0)
    }
  }, [crosshairMode])

  // 界面语言 → 画线库运行时标签（尺子统计框等），浮窗与主窗内副窗同走这条路径
  useEffect(() => {
    bridgeRef.current?.setLocale(locale)
  }, [locale])

  // 主题变了跟着变
  useEffect(() => {
    const chart = chartRef.current
    if (!chart) return
    chart.applyOptions({
      layout: { background: { color: theme.background }, textColor: theme.textColor },
      grid: {
        vertLines: { color: theme.gridColor, visible: theme.gridVisible },
        horzLines: { color: theme.gridColor, visible: theme.gridVisible }
      },
      // 主题切换时两条轴分隔线跟随（深/浅），与 UI --border-subtle 对齐
      timeScale: { borderColor: axisBorderColor(theme) },
      rightPriceScale: { borderColor: axisBorderColor(theme) },
      crosshair: {
        mode: theme.crosshairMagnet ? 1 : 0,
        vertLine: {
          color: theme.crosshairColor,
          width: theme.crosshairWidth,
          style: theme.crosshairStyle,
          labelVisible: theme.crosshairLabels,
          labelBackgroundColor: '#2a2a2a'
        },
        horzLine: {
          color: theme.crosshairColor,
          width: theme.crosshairWidth,
          style: theme.crosshairStyle,
          labelVisible: theme.crosshairLabels,
          labelBackgroundColor: '#2a2a2a'
        }
      }
    })
    seriesRef.current?.applyOptions({
      upColor: theme.upColor,
      downColor: theme.downColor,
      borderUpColor: theme.upColor,
      borderDownColor: theme.downColor,
      wickUpColor: theme.upColor,
      wickDownColor: theme.downColor,
      borderVisible: theme.showBorder,
      wickVisible: theme.showWick
    })
  }, [theme])

  // 精度跟着品种走（5 位小数 vs 3 位）
  useEffect(() => {
    const p = Math.pow(10, -digits)
    seriesRef.current?.applyOptions({
      priceFormat: { type: 'price', precision: digits, minMove: p }
    })
  }, [digits])

  // ---------- 指标计算（和主图同一套：只依赖当前窗口已聚合的 bars） ----------
  /**
   * bug15②：指标尾部增量缓存（uid → 上一份输出的 values/colors/递推状态）。
   * bars 为「前缀一致的追加」（appendSnapRef 只读快照标记）时走尾部重算；其余全量。
   * paramsSig/themeSig 防参数与主题变更后误用旧缓存。
   */
  const overlayTailRef = useRef<Map<string, IndicatorTailPrev & { paramsSig: string }>>(new Map())
  const subTailRef = useRef<Map<string, IndicatorTailPrev & { paramsSig: string; themeSig: string }>>(
    new Map()
  )

  const overlayData = useMemo(() => {
    const out: { key: string; uid: string; slot: string; color: string; values: Series }[] = []
    for (const inst of overlays) {
      // 小眼睛关掉：不画线，也不建 series；参数和颜色都留着
      if (inst.hidden) continue
      const paramsSig = `${inst.id}|${JSON.stringify(inst.params ?? null)}`
      const cache = overlayTailRef.current.get(inst.uid)
      const lines =
        calcOverlayLinesTail(
          inst.id as 'ema' | 'boll',
          bars,
          inst.params,
          inst.colors,
          appendSnapRef.current.appended && cache && cache.paramsSig === paramsSig ? cache : null
        ) ?? calcOverlayLines(inst.id as OverlayId, bars, inst.params, inst.colors)
      overlayTailRef.current.set(inst.uid, {
        barsLen: bars.length,
        paramsSig,
        valuesByKey: Object.fromEntries(lines.map((l) => [l.key, l.values]))
      })
      for (const line of lines) {
        out.push({
          key: `${inst.uid}:${line.key}`,
          uid: inst.uid,
          slot: line.slot,
          color: line.color,
          values: line.values
        })
      }
    }
    return out
  }, [bars, overlays])

  const subPaneData = useMemo(
    () => {
      const themeSig = `${theme.upColor}|${theme.downColor}`
      return subPanes
        .filter((inst) => !inst.hidden)
        .map((inst) => {
          const paramsSig = `${inst.id}|${JSON.stringify(inst.params ?? null)}`
          const cache = subTailRef.current.get(inst.uid)
          const tail = calcSubPaneViewTail(
            inst.id as SubPaneId,
            bars,
            inst.params,
            { upColor: theme.upColor, downColor: theme.downColor },
            inst.colors,
            appendSnapRef.current.appended &&
            cache &&
            cache.paramsSig === paramsSig &&
            cache.themeSig === themeSig
              ? cache
              : null
          )
          let view: SubPaneView
          let rsiState: { avgGain: number; avgLoss: number } | null = null
          let macdState:
            | { emaFast: number; emaSlow: number; dea: number; seen: number }
            | null = null
          if (tail) {
            view = tail
            rsiState = tail.rsiState
            macdState = tail.macdState
          } else {
            // perf（P1-1）：一次 calcSubPaneView 同时产出 view 与 rsi/macd 递推状态。
            // 旧代码在这里先算一遍 view，再为拿 state 把 calcRsi/calcMacd 各算一遍（重复计算）。
            // 复核新发现：必须预置子对象——stateOut?.macdState 若为 undefined，
            // macd/rsi 内部不写入，种子恒为空、增量永远不命中（此前一直全量重算）。
            const seedState: {
              rsiState: { avgGain: number; avgLoss: number }
              macdState: { emaFast: number; emaSlow: number; dea: number; seen: number }
            } = {
              rsiState: { avgGain: 0, avgLoss: 0 },
              macdState: { emaFast: 0, emaSlow: 0, dea: 0, seen: 0 }
            }
            view = calcSubPaneView(
              inst.id as SubPaneId,
              bars,
              inst.params,
              { upColor: theme.upColor, downColor: theme.downColor },
              inst.colors,
              seedState
            )
            rsiState = seedState.rsiState ?? null
            macdState = seedState.macdState ?? null
          }
          subTailRef.current.set(inst.uid, {
            barsLen: bars.length,
            paramsSig,
            themeSig,
            valuesByKey: Object.fromEntries(view.series.map((s) => [s.key, s.values])),
            colorsByKey: Object.fromEntries(
              view.series.filter((s) => s.colors).map((s) => [s.key, s.colors as string[]])
            ),
            rsiState,
            macdState
          })
          return { uid: inst.uid, view }
        })
    },
    [bars, subPanes, theme.upColor, theme.downColor]
  )

  /**
   * 结构签名：只有它变了才需要把 series / pane 拆了重建。
   *
   * 注意不能把 overlayData / subPaneData 整个放进 effect 依赖 —— 回放每走一格
   * 指标数值都会重算，那样每根 K 线都会重建一次所有指标 pane。这里只把
   * 「画几条线、什么颜色、哪些参考线、什么数值轴格式」压进签名。
   */
  const indicatorStructure = useMemo(
    () =>
      JSON.stringify({
        o: overlayData.map((l) => ({ k: l.key, c: l.color })),
        s: subPaneData.map((p) => ({
          u: p.uid,
          f: p.view.format,
          k: p.view.series.map((s) => s.key),
          t: p.view.series.map((s) => s.type),
          c: p.view.series.map((s) => s.color),
          g: p.view.guides
        }))
      }),
    [overlayData, subPaneData]
  )

  /** 图例 / 十字线读数用的行描述；和主图一样，主图实例 pane=0，副图实例顺次 1..n */
  const indicatorRows = useMemo<IndicatorRow[]>(() => {
    const rows: IndicatorRow[] = []
    for (const inst of overlays) {
      rows.push({
        kind: 'overlay',
        inst,
        pane: 0,
        title: translateLabel(locale, indicatorTitle(inst.id, inst.params)),
        format: 'price',
        hidden: inst.hidden === true,
        segs: inst.hidden
          ? []
          : overlayData
              .filter((l) => l.uid === inst.uid)
              .map((l) => ({ key: l.key, color: l.color }))
      })
    }
    subPaneData.forEach((entry, i) => {
      const inst = subPanes.find((p) => p.uid === entry.uid)
      if (!inst) return
      rows.push({
        kind: 'sub',
        inst,
        pane: i + 1,
        title: translateLabel(locale, entry.view.title),
        format: entry.view.format,
        // hist 没有固定单色（逐根按涨跌上色），读数用中性灰
        segs: entry.view.series.map((s) => ({
          key: `${entry.uid}:${s.key}`,
          color: s.color ?? '#94a3b8'
        }))
      })
    })
    for (const inst of subPanes) {
      if (!inst.hidden) continue
      rows.push({
        kind: 'sub',
        inst,
        pane: 0,
        title: translateLabel(locale, indicatorTitle(inst.id, inst.params)),
        format: 'plain',
        hidden: true,
        segs: []
      })
    }
    return rows
  }, [overlays, subPanes, overlayData, subPaneData, locale])

  const getIndicatorSeries = useCallback(
    (key: string): ISeriesApi<any> | undefined => indicatorRefs.current.get(key),
    []
  )

  // ---------- 指标 series：结构变化时整体重建 ----------
  useEffect(() => {
    const chart = chartRef.current
    if (!chart) return

    // 1) 拆掉旧的指标 series
    for (const [, s] of indicatorRefs.current) {
      try {
        chart.removeSeries(s)
      } catch {
        // 已随 pane 一起移除
      }
    }
    indicatorRefs.current.clear()

    // 2) 删掉所有副图 pane（从后往前，保留 index 0 的 K 线主图）
    for (let guard = 0; guard < 16; guard++) {
      const panes = chart.panes()
      if (panes.length <= 1) break
      try {
        chart.removePane(panes.length - 1)
      } catch {
        break
      }
    }

    const ensure = (key: string, make: () => AnySeries): AnySeries => {
      const created = make()
      indicatorRefs.current.set(key, created)
      return created
    }

    // 3) 主图叠加（pane 0）
    for (const line of overlayData) {
      ensure(line.key, () =>
        chart.addSeries(
          LineSeries,
          {
            color: line.color,
            lineWidth: 1,
            priceLineVisible: false,
            lastValueVisible: false,
            crosshairMarkerVisible: false
          },
          0
        )
      )
    }

    // 4) 副图：每个实例独占一块 pane
    subPaneData.forEach((entry, i) => {
      const paneIndex = i + 1
      const isVolume = entry.view.format === 'volume'
      for (const ser of entry.view.series) {
        const key = `${entry.uid}:${ser.key}`
        if (ser.type === 'hist') {
          ensure(key, () =>
            chart.addSeries(
              HistogramSeries,
              {
                priceLineVisible: false,
                lastValueVisible: false,
                ...(isVolume ? { priceFormat: { type: 'volume' as const } } : {})
              },
              paneIndex
            )
          )
        } else {
          ensure(key, () =>
            chart.addSeries(
              LineSeries,
              {
                color: ser.color,
                lineWidth: ser.lineWidth ?? 1,
                priceLineVisible: false,
                lastValueVisible: false
              },
              paneIndex
            )
          )
        }
      }

      // 参考线（RSI 70/30、CCI ±100…）挂在副图第一根 series 上
      const first = entry.view.series[0]
      const holder = first ? indicatorRefs.current.get(`${entry.uid}:${first.key}`) : null
      if (holder && entry.view.guides.length > 0) {
        for (const g of entry.view.guides) {
          try {
            holder.createPriceLine({
              price: g.value,
              color: g.color ?? 'rgba(255,255,255,0.16)',
              lineWidth: 1,
              lineStyle: LineStyle.Dashed,
              axisLabelVisible: false,
              title: ''
            })
          } catch {
            // 参考线画不上不致命
          }
        }
      }
    })

    // 5) 高度分配：K 线主图吃掉剩余，副图总量随个数变多但不超过 66%
    const panes = chart.panes()
    const subCount = Math.max(0, panes.length - 1)
    if (subCount > 0) {
      const subTotal = Math.min(0.34 + 0.14 * (subCount - 1), 0.66)
      panes[0].setStretchFactor(1)
      for (let i = 1; i < panes.length; i++) panes[i].setStretchFactor(subTotal / subCount)
    }
  }, [indicatorStructure])

  // ---------- 指标 series：只灌数据（回放每推进一格走这里，不重建） ----------
  useEffect(() => {
    const toLineData = (values: Series): (LineData | WhitespaceData)[] => {
      const out: (LineData | WhitespaceData)[] = []
      for (let i = 0; i < bars.length; i++) {
        const v = values[i]
        out.push(v == null ? { time: bars[i].time as UTCTimestamp } : { time: bars[i].time as UTCTimestamp, value: v })
      }
      return out
    }

    /**
     * bug15②：增量追加（bars 前缀一致，由 appendSnapRef 只读快照标记）——
     * 只 update [prevLen-1, len)（上一根已完成桶的值变了 + 新桶），不再对每条
     * 指标线整表 setData。结构变化/后退/换数据仍走全量 setData。
     */
    const appended =
      appendSnapRef.current.appended &&
      indPrevLenRef.current > 1 &&
      bars.length > indPrevLenRef.current &&
      indStructureRef.current === indicatorStructure
    const tailFrom = appended ? indPrevLenRef.current - 1 : -1

    for (const line of overlayData) {
      const s = indicatorRefs.current.get(line.key) as ISeriesApi<'Line'> | undefined
      if (!s) continue
      if (appended) {
        for (let i = tailFrom; i < bars.length; i++) {
          const v = line.values[i]
          s.update(
            v == null ? { time: bars[i].time as UTCTimestamp } : { time: bars[i].time as UTCTimestamp, value: v }
          )
        }
      } else {
        s.setData(toLineData(line.values))
      }
    }

    for (const entry of subPaneData) {
      for (const ser of entry.view.series) {
        const api = indicatorRefs.current.get(`${entry.uid}:${ser.key}`)
        if (!api) continue
        if (ser.type === 'hist') {
          if (appended) {
            for (let i = tailFrom; i < bars.length; i++) {
              const v = ser.values[i]
              const color = ser.colors?.[i]
              const pt =
                v == null
                  ? { time: bars[i].time as UTCTimestamp }
                  : color
                    ? { time: bars[i].time as UTCTimestamp, value: v, color }
                    : { time: bars[i].time as UTCTimestamp, value: v }
              ;(api as ISeriesApi<'Histogram'>).update(pt)
            }
          } else {
            const data: HistogramData[] = []
            for (let i = 0; i < bars.length; i++) {
              const v = ser.values[i]
              if (v == null) continue
              const color = ser.colors?.[i]
              data.push(
                color
                  ? { time: bars[i].time as UTCTimestamp, value: v, color }
                  : { time: bars[i].time as UTCTimestamp, value: v }
              )
            }
            ;(api as ISeriesApi<'Histogram'>).setData(data)
          }
        } else {
          const ls = api as ISeriesApi<'Line'>
          if (appended) {
            for (let i = tailFrom; i < bars.length; i++) {
              const v = ser.values[i]
              ls.update(
                v == null ? { time: bars[i].time as UTCTimestamp } : { time: bars[i].time as UTCTimestamp, value: v }
              )
            }
          } else {
            ls.setData(toLineData(ser.values))
          }
        }
      }
    }
    indPrevLenRef.current = bars.length
    indStructureRef.current = indicatorStructure
  }, [bars, overlayData, subPaneData, indicatorStructure])

  // ---------- 历史成交连线 ----------
  // 坐标映射见 trade-mapping.ts：主图与副窗/浮窗共用同一份 buildTradeMapping。

  /** 待确认单票面的 y：跟本窗 K 线 series 的价格轴换算 */
  const pendingPriceToY = useCallback((price: number): number | null => {
    const series = seriesRef.current
    if (!series) return null
    const c = series.priceToCoordinate(price)
    return c == null ? null : (c as number)
  }, [])

  const redraw = useCallback(() => {
    const canvas = canvasRef.current
    const chart = chartRef.current
    const series = seriesRef.current
    if (!canvas || !chart || !series) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    // 量父容器：量画布自己会陷入「设宽度 → 影响下次测量」的循环
    const host = canvas.parentElement
    if (!host) return
    const dpr = window.devicePixelRatio || 1
    const rect = host.getBoundingClientRect()
    const cssW = Math.max(1, Math.round(rect.width))
    const cssH = Math.max(1, Math.round(rect.height))
    if (canvas.style.width !== `${cssW}px`) canvas.style.width = `${cssW}px`
    if (canvas.style.height !== `${cssH}px`) canvas.style.height = `${cssH}px`
    const bmpW = Math.round(cssW * dpr)
    const bmpH = Math.round(cssH * dpr)
    if (canvas.width !== bmpW) canvas.width = bmpW
    if (canvas.height !== bmpH) canvas.height = bmpH

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, cssW, cssH)

    // 与主图同款：成交连线用共用严格映射，并且只画在 K 线 pane 里。
    // 指标 pane 不参与，价格无界算出的 y 不能顺着 overlay 画布漏进下面。
    const tradeMap = buildTradeMapping({ chart, series, bars: barsRef.current })
    const pane = mainPaneRange(chart, rect)
    const top = Math.max(0, pane.top)
    const bottom = Math.max(top + 1, pane.bottom)
    ctx.save()
    ctx.beginPath()
    ctx.rect(0, top, cssW, bottom - top)
    ctx.clip()
    // bug15③：其他窗十字线联动 —— 在对应时间段上画半透明高亮竖带
    const remoteCross = crosshairRemoteRef.current
    if (remoteCross) {
      drawCrosshairBand(
        ctx,
        barsRef.current,
        remoteCross.time,
        remoteCross.span,
        chart,
        top,
        bottom - top,
        accentColorOf(host)
      )
    }
    drawTrades(
      ctx,
      tradesRef.current,
      tradeMap,
      { width: cssW, height: bottom },
      focusedRef.current?.id ?? null,
      null,
      {
        // bug16：三角描边跟随主题文字色（浅色深灰 / 深色亮灰）
        stroke: useChartThemeStore.getState().theme?.textColor || '#8b8b8b'
      }
    )
    ctx.restore()
  }, [])
  // 问题②：定位落位后用 ref 触发强制重绘（避免 effect 闭包拿到旧 redraw）。
  const redrawRef = useRef(redraw)
  redrawRef.current = redraw

  /**
   * bug15③：跨图十字线联动 —— 十字线模式下广播悬停时刻（rAF 节流），
   * 接收其他窗的时刻重画高亮带。挂在 chartApi 上，图表重建时自动重挂。
   */
  useEffect(() => {
    if (!chartApi) return
    // 二轮复核 C：用 pending 保留「最新一帧」的时刻——原写法在 rAF 预约中直接
    // return，会丢掉后来的鼠标事件、广播出本帧最早那根 K 线，导致快速扫动骤停时
    // 其他窗高亮带停在上一根。改为随时更新 pending，rAF 只消费最新值。
    let pendingCrossTime: number | null = null
    const onSync = (param: MouseEventParams): void => {
      if (!crosshairModeRef.current) return
      // 修复：清除广播（鼠标离开，time=null）无条件放行，否则其他窗竖条清不掉。
      // 静默窗只挡「有时刻的回声」。
      const clearing = param.time == null
      if (!clearing && performance.now() < crosshairEchoMuteRef.current) return
      pendingCrossTime = clearing ? null : Number(param.time)
      if (crosshairRafRef.current) return
      crosshairRafRef.current = requestAnimationFrame(() => {
        crosshairRafRef.current = 0
        // bug15③：广播「悬停时刻 + 本窗周期宽度」，接收方圈出整段对应 K 线
        publishCrosshair(pendingCrossTime, crosshairIdRef.current, timeframeSeconds(timeframeRef.current))
      })
    }
    chartApi.subscribeCrosshairMove(onSync)
    const offRemote = subscribeCrosshair((time, source, span) => {
      if (source === crosshairIdRef.current) return
      // 收到别人的广播：将触发本窗程序化设十字线，先设静默窗挡住随之而来的回声广播
      crosshairEchoMuteRef.current = performance.now() + 50
      crosshairRemoteRef.current = time == null ? null : { time, source, span }
      redraw()
    })
    return () => {
      chartApi.unsubscribeCrosshairMove(onSync)
      if (crosshairRafRef.current) cancelAnimationFrame(crosshairRafRef.current)
      offRemote()
      // bug15③验：图表卸载（关浮窗/切布局）时清掉其他窗的本窗高亮，不留残影
      publishCrosshair(null, crosshairIdRef.current, 0)
      crosshairRemoteRef.current = null
    }
  }, [chartApi, redraw])

  /**
   * 尺寸变化立刻补画一次。
   *
   * 光靠下面那个每帧比指纹的循环不够：画布宽高是我们按**父容器**量出来再写上去的，
   * 指纹里如果只有画布自己的 clientWidth/clientHeight，那么「首帧量到 0 尺寸 → 画布
   * 被写成 1×1」之后指纹就再也不会变，画布永远停在 1×1 —— 表现在界面上就是
   * 「副窗一条订单线都没有」。
   */
  useEffect(() => {
    const host = canvasRef.current?.parentElement
    if (!host) return
    const ro = new ResizeObserver(() => redraw())
    ro.observe(host)
    return () => ro.disconnect()
  }, [redraw])

  /**
   * 十二轮 P2-2：捕获拖拽起止，供 tick 的翻页守卫读取。
   * capture 阶段先于画线库 stopPropagation；blur 兜底防松手事件丢失。
   */
  useEffect(() => {
    const el = hostRef.current
    const down = () => { pointerDownRef.current = true }
    const up = () => { pointerDownRef.current = false }
    el?.addEventListener('pointerdown', down, true)
    window.addEventListener('pointerup', up, true)
    window.addEventListener('pointercancel', up, true)
    window.addEventListener('blur', up)
    return () => {
      el?.removeEventListener('pointerdown', down, true)
      window.removeEventListener('pointerup', up, true)
      window.removeEventListener('pointercancel', up, true)
      window.removeEventListener('blur', up)
      pointerDownRef.current = false
    }
  }, [])

  /**
   * 什么时候重画 —— 与主图同一口径。
   *
   * lightweight-charts 不会为「价格轴自动缩放」发事件，而成交连线的 y 全靠价格轴换算 ——
   * 只订阅时间范围变化的话，滚一下纵轴线条就跟 K 线错位了。所以每帧算一个指纹
   * （可视**逻辑**范围 + 尺寸 + K 线 pane 边界 + 成交笔数 + 被定位的那笔 + 与主图同款的价格轴签名），
   * 变了才重画。以前这里用 getVisibleRange（时间）＋单点价格采样，和主图口径不同，
   * 缩放/切周期 settling 的中间帧就会留下错位的线。
   */
  useEffect(() => {
    let raf = 0
    let lastSig = ''
    let lastNearLeftAt = 0
    let lastNearRightAt = 0
    /** 问题4防连环：上次触发 loadOlder 时的视野左沿；只有视野确实继续向左才允许下一次补页 */
    let lastTriggerFrom = Number.POSITIVE_INFINITY
    /** BUG-2 防连环：上次触发 loadNewer 时的视野右沿 */
    let lastTriggerTo = Number.NEGATIVE_INFINITY
    let lastTriggerPageId = ''
    const tick = (): void => {
      const chart = chartRef.current
      const series = seriesRef.current
      const canvas = canvasRef.current
      if (chart && series && canvas) {
        const lr = chart.timeScale().getVisibleLogicalRange()
        // 父容器尺寸也要进指纹 —— 见上面 ResizeObserver 那段注释
        const host = canvas.parentElement
        const pane = host ? mainPaneRange(chart, host.getBoundingClientRect()) : { top: 0, bottom: 0 }
        const sig = [
          lr ? Number(lr.from) : 0,
          lr ? Number(lr.to) : 0,
          host ? host.clientWidth : 0,
          host ? host.clientHeight : 0,
          canvas.width,
          canvas.height,
          Math.round(pane.top),
          Math.round(pane.bottom),
          tradesRef.current.length,
          focusedRef.current?.id ?? '',
          priceScaleSignature(series)
        ].join('|')
        if (sig !== lastSig) {
          lastSig = sig
          redraw()
        }
        // A 方案：视野接近已加载窗口左界（<20%）时通知宿主补更早数据。
        // 用逻辑索引判断（lr.from 相对窗口根数），与周期/时间单位无关。
        const liveCb = onWindowLiveEdgeRef.current
        const wm = windowMetaRef.current
        const totalBars = barsRef.current.length
        const rawLive = !lr || !Number.isFinite(lr.to) || (totalBars > 0 && lr.to >= totalBars - 3)
        // P1-1：用布尔 hasNewer 判定，彻底消除 wm.to（浮窗为秒级时间戳 / 分屏为下标）单位混用
        const nowLive = rawLive && (!wm || wm.hasNewer === false)
        if (liveCb && nowLive !== lastLiveEdgeRef.current) {
          lastLiveEdgeRef.current = nowLive
          liveCb(nowLive)
        }
        const cb = onWindowNearLeftRef.current
        if (wm && cb && lr && Number.isFinite(lr.from)) {
          // 换会话/换窗口/翻页后重置防连环锚点，否则新窗口的 lr.from 可能永远不小于旧值，
          // 或左翻补进 1000 根后视野右移（100→1100），下次左拖到 350 时仍被旧锚点 100 卡住
          const pageKey = `${wm.identity ?? ''}:${wm.pageId ?? ''}`
          if (pageKey !== lastTriggerPageId) {
            lastTriggerPageId = pageKey
            lastTriggerFrom = Number.POSITIVE_INFINITY
            lastTriggerTo = Number.NEGATIVE_INFINITY
          }
          if (lr.to < lastTriggerTo - 100) lastTriggerTo = Number.NEGATIVE_INFINITY
          // 同页内向右拉回（刚完成翻页右移或用户向右平移）也顺手解除旧锚点，
          // 让下一次左拖贴近左界能正常补页；不会导致无人操作连环补页（仍受 600ms + 左界阈值约束）
          if (lr.from > lastTriggerFrom + 100) {
            lastTriggerFrom = Number.POSITIVE_INFINITY
          }
          const now = performance.now()
          /**
           * 四大问题·问题4：主动缩小看全局时禁止自动左翻。
           * 旧逻辑只看 lr.from <= wm.windowBars*0.2，用户缩小看全局时 lr.from 变小也会触发，
           * 叠加「到跨度上限后左补右裁、平移失效」形成每 600ms 瞬移一页的失控。
           * 可见跨度已达当前窗口 80% 以上时停止自动补页（再补只会裁剪右端、看不到更多历史）。
           */
          const visibleSpan = lr.to - lr.from
          const isZoomedOutFull = totalBars > 0 && visibleSpan >= totalBars * 0.8
          // 防连环：只有视野确实比上次触发时更靠左才允许下一次补页，杜绝无人操作时自己滑走
          const movedLeft = lr.from < lastTriggerFrom - 1
          // 十二轮 P2-2：拖拽中跳过翻页，松手后下一帧再补，避免与视野还原抢写
          if (
            !pointerDownRef.current &&
            !isZoomedOutFull &&
            movedLeft &&
            now - lastNearLeftAt > 600 &&
            lr.from <= wm.windowBars * 0.2
          ) {
            lastNearLeftAt = now
            lastTriggerFrom = lr.from
            cb()
          } else if (
            !pointerDownRef.current &&
            !isZoomedOutFull &&
            lr.to > lastTriggerTo + 1 &&
            now - lastNearRightAt > 600 &&
            lr.to >= totalBars - wm.windowBars * 0.2
          ) {
            // BUG-2：分屏格子在历史区间内向右平滑补载（右补左删）
            const rightCb = onWindowNearRightRef.current
            if (rightCb && wm.hasNewer) {
              lastNearRightAt = now
              lastTriggerTo = lr.to
              rightCb()
            }
          }
        }
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [redraw])

  /**
   * 周期 / 数据集切换后强制重画一次。
   *
   * 指纹里没有 timeframe / bars 本身，切周期后有可能可视逻辑范围和价格轴签名都没变，
   * 于是还留着上一周期坐标画出来的线。这里显式失效一次。
   */
  const redrawKeyRef = useRef('')
  useEffect(() => {
    const key = `${timeframe}|${bars.length}|${bars[0]?.time ?? 0}|${bars[bars.length - 1]?.time ?? 0}`
    if (key !== redrawKeyRef.current) {
      redrawKeyRef.current = key
      redraw()
    }
  }, [timeframe, bars, redraw])

  // ---------- 十字线联动 ----------
  /**
   * 鼠标在一个窗口里移动，另一个窗口也画出对应的十字线。
   *
   * 用的是公开 API `setCrosshairPosition(price, time, series)` / `clearCrosshairPosition()`。
   * 两个要点：
   *  1. 传的**不是像素**，是「价格 + 时间」。两个窗口的 x 换算比例、y 换算比例都不一样，
   *     传像素过去只会对不上；传价格和时间过去，各自按自己的坐标轴落点，才对得上同一根 K 线、
   *     同一个价位。
   *  2. 程序化设十字线会反过来触发对方（也就是自己）的 crosshairMove，用静默窗挡一下，
   *     否则两边会互相设、一路抖。
   */
  useEffect(() => {
    const chart = chartRef.current
    const series = seriesRef.current
    if (!chart || !series || !mainChart || !mainSeries) return

    /** 谁被我程序化设过十字线：短时间里它报上来的 crosshairMove 都是回声 */
    const mute = { self: 0, main: 0 }
    const GUARD_MS = 50
    /**
     * 二轮复核 B：双向十字线同步加 rAF 合并——高回报率鼠标一帧内会来多次
     * crosshairMove，同步做 coordinateToPrice + setCrosshairPosition 会拖影卡顿。
     * 事件回调里立即设 mute（回声保护时序不变）+ 存最新 param，每帧只处理一次。
     */
    let selfRaf = 0
    let mainRaf = 0
    let pendingSelf: MouseEventParams | null = null
    let pendingMain: MouseEventParams | null = null

    /** 鼠标位置 → 该传给对方的「时间」。优先用图表算好的 time，取不到再从 x 反推。 */
    const timeAt = (
      param: MouseEventParams,
      ts: ITimeScaleApi<Time>
    ): Time | null => {
      if (param.time != null) return param.time
      if (!param.point) return null
      const t2 = ts.coordinateToTime(param.point.x)
      return t2 == null ? null : t2
    }

    const onSelf = (param: MouseEventParams): void => {
      if (performance.now() < mute.self) return
      mute.main = performance.now() + GUARD_MS // 回声保护立即生效，不等 rAF
      pendingSelf = param
      if (selfRaf) return
      selfRaf = requestAnimationFrame(() => {
        selfRaf = 0
        const p = pendingSelf
        pendingSelf = null
        if (!p) return
        // 三轮复核 2.2：真正设十字线前再续一次 mute，抗掉帧（事件回调那次可能已过期）
        mute.main = performance.now() + GUARD_MS
        // 注意：这里不设 crosshairEchoMuteRef——onSelf 是「用户在本窗移动」触发的，
        // 若在这里设 echo mute 会把本窗 onSync 的正常广播吞掉，导致其他格子竖带迟钝（实测回归）。
        const ts = chart.timeScale()
        const t2 = timeAt(p, ts)
        const price = p.point ? series.coordinateToPrice(p.point.y) : null
        if (t2 == null || price == null) {
          // 鼠标离开 / 停在空白处：另一边的十字线也要一起消失
          mainChart.clearCrosshairPosition()
          return
        }
        mainChart.setCrosshairPosition(Number(price), t2, mainSeries)
      })
    }

    const onMain = (param: MouseEventParams): void => {
      if (performance.now() < mute.main) return
      mute.self = performance.now() + GUARD_MS
      pendingMain = param
      if (mainRaf) return
      mainRaf = requestAnimationFrame(() => {
        mainRaf = 0
        const p = pendingMain
        pendingMain = null
        if (!p) return
        // 三轮复核 2.2：真正设十字线前续期 mute，抗掉帧
        mute.self = performance.now() + GUARD_MS
        // 注意：不设 crosshairEchoMuteRef（同 onSelf，避免吞掉本窗正常广播导致竖带迟钝）
        const ts = mainChart.timeScale()
        const t2 = timeAt(p, ts)
        const price = p.point ? mainSeries.coordinateToPrice(p.point.y) : null
        if (t2 == null || price == null) {
          chart.clearCrosshairPosition()
          return
        }
        chart.setCrosshairPosition(Number(price), t2, series)
      })
    }

    chart.subscribeCrosshairMove(onSelf)
    mainChart.subscribeCrosshairMove(onMain)

    return () => {
      chart.unsubscribeCrosshairMove(onSelf)
      mainChart.unsubscribeCrosshairMove(onMain)
      if (selfRaf) cancelAnimationFrame(selfRaf)
      if (mainRaf) cancelAnimationFrame(mainRaf)
      // 拆掉的时候把留在对方身上的十字线擦干净，否则关掉副窗会留一根线挂在那儿
      mute.main = performance.now() + GUARD_MS
      try {
        mainChart.clearCrosshairPosition()
      } catch {
        // 主图可能已经先一步销毁了
      }
    }
  }, [mainChart, mainSeries])

  /** 被定位的那一笔：两边都画开/平仓价格线（视野归位在下面单独的 effect 里） */
  useEffect(() => {
    const series = seriesRef.current
    if (!series) return
    for (const pl of focusLinesRef.current) {
      try {
        series.removePriceLine(pl)
      } catch {
        // 已经随图表一起没了
      }
    }
    focusLinesRef.current = []
    if (!focusedTrade) {
      redraw()
      return
    }
    focusLinesRef.current.push(
      series.createPriceLine({
        price: focusedTrade.entryPrice,
        color: '#38bdf8',
        lineWidth: 1,
        lineStyle: 2,
        axisLabelVisible: true,
        title: t('chart.entryLineTitle')
      })
    )
    focusLinesRef.current.push(
      series.createPriceLine({
        price: focusedTrade.exitPrice,
        color: '#eab308',
        lineWidth: 1,
        lineStyle: 2,
        axisLabelVisible: true,
        title: t('chart.exitLineTitle')
      })
    )
    redraw()
  }, [focusedTrade?.id, redraw, t])

  // ---------- 持仓：开仓 / 止损 / 止盈线（每个副窗都要画，也都能拖） ----------
  /**
   * 结构指纹只关心「有几笔、哪一边、开仓价、有没有 SL/TP、手数」。
   * 拖动时价格每帧都变，不能靠重建线条；价格更新走下面那个 applyOptions。
   */
  const posLineSig = positions
    .map(
      (p) =>
        `${p.id}:${p.side}:${p.entryPrice}:${p.sl != null ? 1 : 0}${p.tp != null ? 1 : 0}:${p.lot}`
    )
    .join('|')

  useEffect(() => {
    const series = seriesRef.current
    if (!series) return
    for (const lines of posLinesRef.current.values()) {
      for (const line of Object.values(lines)) {
        try {
          series.removePriceLine(line)
        } catch {
          // 已随图表一起移除
        }
      }
    }
    posLinesRef.current.clear()

    for (const p of positions) {
      const lines: { entry?: IPriceLine; sl?: IPriceLine; tp?: IPriceLine; pending?: IPriceLine } = {}
      const isActive = p.id === activePositionId
      const tag = t('chart.sideLotTag', {
        side: p.side === 'buy' ? t('chart.sideBuy') : t('chart.sideSell'),
        lot: p.lot.toFixed(2)
      })

      /**
       * 和主图完全同一套语义：
       *  - 两线未设全：开仓价上一条「待定性」线，拖上/拖下决定是 TP 还是 SL；
       *  - 两线设全：开仓线正常显示；SL/TP 各自一条可拖线。
       */
      const needRisk = p.sl == null || p.tp == null
      if (needRisk) {
        const lossSide = p.side === 'buy' ? t('chart.sideDown') : t('chart.sideUp')
        const profitSide = p.side === 'buy' ? t('chart.sideUp') : t('chart.sideDown')
        const only =
          p.sl == null && p.tp == null
            ? t('chart.pendingBoth', { profitSide, lossSide })
            : p.sl == null
              ? t('chart.pendingSl', { lossSide })
              : t('chart.pendingTp', { profitSide })
        lines.pending = series.createPriceLine({
          price: p.entryPrice,
          color: isActive ? '#cbd5e1' : '#7b8494',
          lineWidth: 1,
          lineStyle: 2,
          axisLabelVisible: true,
          title: `${tag} · ${only}`
        })
      } else {
        lines.entry = series.createPriceLine({
          price: p.entryPrice,
          color: p.side === 'buy' ? ENTRY_BUY_COLOR : ENTRY_SELL_COLOR,
          lineWidth: 1,
          lineStyle: 2,
          axisLabelVisible: true,
          title: tag
        })
      }

      if (p.sl != null) {
        lines.sl = series.createPriceLine({
          price: p.sl,
          color: isTrailingStop(p) ? TRAIL_COLOR : SL_COLOR,
          lineWidth: 1,
          lineStyle: 2,
          axisLabelVisible: true,
          title: riskTitle(p, 'sl', riskPnlLabel, t('chart.trailingStop'))
        })
      }
      if (p.tp != null) {
        lines.tp = series.createPriceLine({
          price: p.tp,
          color: TP_COLOR,
          lineWidth: 1,
          lineStyle: 2,
          axisLabelVisible: true,
          title: riskTitle(p, 'tp', riskPnlLabel, t('chart.trailingStop'))
        })
      }
      posLinesRef.current.set(p.id, lines)
    }
  }, [activePositionId, posLineSig, t])

  /** 拖动 / 价格推进时只改线的属性和标签，不重建（每帧重建会掉帧） */
  useEffect(() => {
    for (const p of positions) {
      const lines = posLinesRef.current.get(p.id)
      if (!lines) continue
      if (lines.sl && p.sl != null) {
        lines.sl.applyOptions({
          price: p.sl,
          color: isTrailingStop(p) ? TRAIL_COLOR : SL_COLOR,
          title: riskTitle(p, 'sl', riskPnlLabel, t('chart.trailingStop'))
        })
      }
      if (lines.tp && p.tp != null) {
        lines.tp.applyOptions({
          price: p.tp,
          title: riskTitle(p, 'tp', riskPnlLabel, t('chart.trailingStop'))
        })
      }
    }
  }, [positions, riskPnlLabel, t])

  /** 副窗卸载：把线摘干净，别留在别的会话/别的图里 */
  useEffect(() => {
    return () => {
      const series = seriesRef.current
      if (series) {
        for (const lines of posLinesRef.current.values()) {
          for (const line of Object.values(lines)) {
            try {
              series.removePriceLine(line)
            } catch {
              // 图表已经一起销毁
            }
          }
        }
      }
      posLinesRef.current.clear()
    }
  }, [])

  // ---------- 待确认下单：开仓线 / SL / TP（只画在当前选中的副窗） ----------
  const pendingSig = pendingOrder
    ? `${pendingOrder.side}|${pendingOrder.entry}|${pendingOrder.sl}|${pendingOrder.tp}|${pendingOrder.slLabel ?? ''}|${pendingOrder.tpLabel ?? ''}`
    : ''
  useEffect(() => {
    const series = seriesRef.current
    if (!series) return
    for (const line of Object.values(pendingLinesRef.current)) {
      try {
        series.removePriceLine(line)
      } catch {
        // 已随图表一起移除
      }
    }
    pendingLinesRef.current = {}

    const p = pendingRef.current
    if (!p) return
    const sideColor = p.side === 'buy' ? ENTRY_BUY_COLOR : ENTRY_SELL_COLOR
    pendingLinesRef.current.entry = series.createPriceLine({
      price: p.entry,
      color: sideColor,
      lineWidth: 1,
      lineStyle: 2,
      axisLabelVisible: true,
      title: ''
    })
    if (p.sl != null) {
      pendingLinesRef.current.sl = series.createPriceLine({
        price: p.sl,
        color: SL_COLOR,
        lineWidth: 1,
        lineStyle: 2,
        axisLabelVisible: true,
        title: p.slLabel ? `SL ${p.slLabel}` : 'SL'
      })
    }
    if (p.tp != null) {
      pendingLinesRef.current.tp = series.createPriceLine({
        price: p.tp,
        color: TP_COLOR,
        lineWidth: 1,
        lineStyle: 2,
        axisLabelVisible: true,
        title: p.tpLabel ? `TP ${p.tpLabel}` : 'TP'
      })
    }
  }, [pendingSig])

  /** 待确认单卸载 / 切走时把线清干净 */
  useEffect(() => {
    return () => {
      const series = seriesRef.current
      if (series) {
        for (const line of Object.values(pendingLinesRef.current)) {
          try {
            series.removePriceLine(line)
          } catch {
            // 图表已经一起销毁
          }
        }
      }
      pendingLinesRef.current = {}
    }
  }, [])

  /**
   * 副窗里拖持仓的 SL/TP 线。
   *
   * 命中、夹取规则跟主图完全一致；区别只是坐标从本窗的 series 换算。
   * 拖动结果直接写回全局 store，所以主图和另一个副窗会立刻跟着更新。
   */
  useEffect(() => {
    const host = hostRef.current
    if (!host) return

    /**
     * V25：只有「本实例因为拖风险线而关掉横向交互」时才恢复。
     * 画线库的 holdChart() 会保存/恢复同一组开关；没有 owner 标记就一律不碰，
     * 免得画完一笔把库的锁死状态固化或反过来踩踏正在进行的画线。
     *
     * V26.1：移除「库持锁就不恢复」的仲裁——savedScroll 残留时会把恢复挡死。
     * 宿主拖风险线时 onDown 已用 bridge.isActive() 给画线让路，两者不会同时持锁。
     */
    const restoreInteraction = (): void => {
      if (!scrollLockedByDragRef.current) return
      scrollLockedByDragRef.current = false
      posDragRef.current = null
      riskKindRef.current = null
      host.style.cursor = ''
      chartRef.current?.applyOptions({
        handleScroll: true,
        // 与主图/副图初始化一致：时间轴原生双击复位保持关闭，价格轴保留原生
        handleScale: HANDLE_SCALE_NORMAL
      })
    }
    restoreInteractionRef.current = restoreInteraction

    const hitLine = (y: number): { id: string; key: 'sl' | 'tp' | 'risk' } | null => {
      const series = seriesRef.current
      const chart = chartRef.current
      if (!series) return null
      /**
       * 指标副图是本窗里新加的 pane；持仓价格线只画在 pane 0（K 线主图）。
       * 点在下面的指标 pane 里不能被判成抓住了价格线，否则拖 MACD/RSI 会改掉止损。
       */
      const pane0Height = chart?.panes()[0]?.getHeight()
      if (pane0Height != null && y >= pane0Height) return null
      // 用对象包一层：闭包里给裸变量赋值，TS 的控制流收窄会把它当成永远是 null
      const hit: { best: { id: string; key: 'sl' | 'tp' | 'risk'; dist: number } | null } = {
        best: null
      }
      const consider = (id: string, key: 'sl' | 'tp' | 'risk', price: number | null): void => {
        if (price == null) return
        const coord = series.priceToCoordinate(price)
        if (coord == null) return
        const dist = Math.abs((coord as number) - y)
        if (dist <= POS_HIT_TOLERANCE && (!hit.best || dist < hit.best.dist)) {
          hit.best = { id, key, dist }
        }
      }
      // 待确认单盖在持仓线之上：先考虑它，同价位时优先抓住票面这条线
      const pend = pendingRef.current
      if (pend) {
        if (pend.sl == null || pend.tp == null) consider(PENDING_ID, 'risk', pend.entry)
        consider(PENDING_ID, 'sl', pend.sl)
        consider(PENDING_ID, 'tp', pend.tp)
      }
      for (const pos of positionsRef.current) {
        if (pos.sl == null || pos.tp == null) consider(pos.id, 'risk', pos.entryPrice)
        consider(pos.id, 'sl', pos.sl)
        consider(pos.id, 'tp', pos.tp)
      }
      return hit.best ? { id: hit.best.id, key: hit.best.key } : null
    }

    const onDown = (e: MouseEvent): void => {
      if (e.button !== 0) return
      const target = e.target as HTMLElement | null
      if (target?.closest('button, input, textarea, select, a, [data-pending-ticket]')) return
      // 橡皮擦：连续删除——命中即删、保持武装；须在 isActive() 让路前处理
      if (toolRef.current === 'eraser') {
        if (bridgeRef.current?.eraseHovered()) {
          e.preventDefault()
          e.stopPropagation()
        }
        return
      }
      const chart = chartRef.current
      const series = seriesRef.current
      if (!chart || !series) return
      const rect = host.getBoundingClientRect()
      const y = e.clientY - rect.top
      // 时间轴那一条不算价格区，别把轴上的点当成价格线
      if (y < 0 || y > rect.height - chart.timeScale().height()) return

      // 画线桥活跃（工具已武装 / 悬停在画线上）时，手势让给库的事件流
      if (bridgeRef.current?.isActive()) return

      const hit = hitLine(y)
      if (!hit) return
      const pending = hit.id === PENDING_ID
      const src = pending
        ? pendingRef.current
        : positionsRef.current.find((p) => p.id === hit.id) ?? null
      if (!src) return
      /**
       * 待确认单只认「先止损、再止盈」：没设止损时这一拖只改止损；
       * 持仓还是老规则（两边都空时拖到哪边设哪边）。
       */
      const mode: 'free' | 'sl' | 'tp' = pending
        ? src.sl == null
          ? 'sl'
          : 'tp'
        : src.sl == null && src.tp == null
          ? 'free'
          : src.sl == null
            ? 'sl'
            : 'tp'
      posDragRef.current = { id: hit.id, key: hit.key, mode, startY: y, moved: false }
      riskKindRef.current = null
      if (!pending) onSelectPosition(hit.id)
      scrollLockedByDragRef.current = true
      // V26.1：无条件关锁；宿主与画线库不会同时持锁（上方 isActive() 已让路）
      chart.applyOptions({ handleScroll: false, handleScale: false })
      host.style.cursor = 'ns-resize'
      e.preventDefault()
      e.stopPropagation()
    }

    const onMove = (e: MouseEvent): void => {
      const drag = posDragRef.current
      if (!drag) return
      const chart = chartRef.current
      const series = seriesRef.current
      if (!chart || !series) return
      const rect = host.getBoundingClientRect()
      const y = e.clientY - rect.top
      // 点一下不拖：避免点选持仓时手抖带出一条极窄的止损/止盈
      if (!drag.moved) {
        if (Math.abs(y - drag.startY) < POS_DRAG_START_PX) return
        drag.moved = true
      }
      const price = series.coordinateToPrice(y)
      if (price == null) return

      if (drag.id === PENDING_ID) {
        const pend = pendingRef.current
        if (!pend) return
        /**
         * 和主图同一套规则：先止损、再止盈。
         * 抓住开仓线时只改按下那一刻缺的那一条（drag.mode 定死），
         * 拖到另一侧不改价 —— 不在开仓价旁边夹出一条极窄止盈/止损。
         */
        let kind: 'sl' | 'tp'
        if (drag.key === 'sl' || drag.key === 'tp') kind = drag.key
        else kind = drag.mode === 'tp' ? 'tp' : 'sl'
        const value = Number(price)
        // 多头的止损在下方、止盈在上方；空头反过来。正好压在开仓价上时两边都不算
        const lossSide = pend.side === 'buy' ? value < pend.entry : value > pend.entry
        const profitSide = pend.side === 'buy' ? value > pend.entry : value < pend.entry
        if (kind === 'sl' ? !lossSide : !profitSide) return
        if (kind === 'sl') pendingCbRef.current.sl?.(value)
        else pendingCbRef.current.tp?.(value)
        e.preventDefault()
        return
      }

      const pos = positionsRef.current.find((p) => p.id === drag.id)
      if (!pos) return

      if (drag.key === 'sl') {
        onSlChange(pos.id, Number(price))
      } else if (drag.key === 'tp') {
        onTpChange(pos.id, Number(price))
      } else {
        const point = Math.pow(10, -pos.digits)
        if (Math.abs(Number(price) - pos.entryPrice) < point) return
        const up = Number(price) > pos.entryPrice
        const byDir: 'sl' | 'tp' =
          pos.side === 'buy' ? (up ? 'tp' : 'sl') : up ? 'sl' : 'tp'
        let kind: 'sl' | 'tp'
        if (drag.mode === 'sl' || drag.mode === 'tp') kind = drag.mode
        else {
          if (!riskKindRef.current) riskKindRef.current = byDir
          kind = riskKindRef.current
        }
        if (kind === 'sl') onSlChange(pos.id, Number(price))
        else onTpChange(pos.id, Number(price))
      }
      e.preventDefault()
    }

    const onUp = (): void => {
      restoreInteraction()
    }

    host.addEventListener('mousedown', onDown, true)
    window.addEventListener('mousemove', onMove)
    // 去掉 dragRef 守卫：mouseup 在窗外丢失时也靠 owner 标记恢复；失焦同理
    window.addEventListener('mouseup', onUp)
    window.addEventListener('blur', onUp)
    return () => {
      host.removeEventListener('mousedown', onDown, true)
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
      window.removeEventListener('blur', onUp)
      // V26.1：不再在 cleanup 里归还锁、也不清拖拽状态。owner 与 posDragRef 都是组件级 ref，
      // effect 重建（浮窗快照 150ms 一刷就会触发）不该中断正在进行的拖拽——
      // 之前这里清空 posDragRef 正是「拖止盈止损线很卡」的根源。
      // 真正的恢复交给新 effect 的 mouseup / blur / 切周期兜底。
      if (restoreInteractionRef.current === restoreInteraction) restoreInteractionRef.current = null
    }
  }, [digits, onSelectPosition, onSlChange, onTpChange])

  /** V25：拖线中切周期也恢复横向交互，避免锁死残留到下一周期 */
  useEffect(() => {
    restoreInteractionRef.current?.()
  }, [timeframe])

  /**
   * V26.2：下单完成强制解锁。鼠标恢复链路不可靠，但「下单完成」是确定发生的业务节点。
   * 无条件打开本窗横向缩放，不依赖 owner、不依赖鼠标事件。
   */
  useEffect(() => {
    if (!orderSubmitSeq) return
    const chart = chartRef.current
    scrollLockedByDragRef.current = false
    posDragRef.current = null
    riskKindRef.current = null
    const host = hostRef.current
    if (host) host.style.cursor = ''
    chart?.applyOptions({
      handleScroll: true,
      handleScale: HANDLE_SCALE_NORMAL
    })
  }, [orderSubmitSeq])

  /**
   * V26.1：只读自检兜底 —— 无人持锁但选项残留 false 时，滚一下滚轮自愈。
   * capture 阶段先于图表自身 wheel 处理；不 preventDefault / stopPropagation。
   * 改用 isActive()（工具武装 / 悬停画线）判断，不再读库的私有 savedScroll。
   */
  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    const onWheel = (): void => {
      if (scrollLockedByDragRef.current || bridgeRef.current?.isActive()) return
      const chart = chartRef.current
      const opts = chart?.options()
      if (!opts || (opts.handleScroll !== false && opts.handleScale !== false)) return
      chart?.applyOptions({
        handleScroll: true,
        handleScale: HANDLE_SCALE_NORMAL
      })
    }
    host.addEventListener('wheel', onWheel, true)
    return () => host.removeEventListener('wheel', onWheel, true)
  }, [])

  // 定位：每个窗口都自己挪到这笔成交上（不再只让「选中的那个窗口」动）
  /**
   * 时间轴 + 价格轴一起归位。
   * 时间：本窗按自己的周期给「左右一共 150 根」，这笔成交正好落在中间
   *       （口径和主图共用 ./trade-lines 里的 focusLogicalRange）。
   * 价格：只挪时间轴的话，纵轴可能还停在用户上次手动缩放的位置，订单线会跑到
   *       屏幕外，或者被压成贴着上下边框的一条细缝。这里把价格轴恢复成自动缩放，
   *       效果和双击一下右侧价格尺完全一样（autoScale 打开后按可视 K 线重算）。
   *
   * 主图同一轮也会改自己的时间范围；跟随中的副窗先静默一会儿，
   * 别让主图推过来的范围把本窗刚摆好的「150 根」覆盖掉（见 FOCUS_SYNC_MUTE_MS）。
   */
  /** 已为哪个 focusSeq 完成定位（防 bars 更新导致重复定位） */
  const focusDoneRef = useRef(-1)
  /** Q-7：每个 focusSeq 最多换窗一次，避免长单进出场无法同时在窗内而反复 jumpToTime */
  const focusJumpedSeqRef = useRef(-1)
  useEffect(() => {
    const chart = chartRef.current
    const series = seriesRef.current
    const trade = focusedRef.current
    const list = barsRef.current
    if (!chart || !series || !trade || list.length < 2) return
    if (focusDoneRef.current === focusSeq) return // 本次定位已完成

    // A 方案窗口化：目标交易不在当前数据窗口时，indexAtTime 会钳位到窗口边缘，
    // 直接定位会落到错误位置。先请宿主把窗口平移到目标时间（替换式取数，窗口恒定）。
    if (effectiveFocusOut && windowMetaRef.current) {
      const t = trade.entryTime
      const tOut = trade.exitTime
      const last = list[list.length - 1].time
      const entryIn = t >= list[0].time && t <= last
      const exitIn = tOut >= list[0].time && tOut <= last
      // Q-7：与主窗同口径——进出场任一端不在当前窗口内都先原子换窗，
      // 但每个 focusSeq 最多跳一次：跨窗长单不可能双端同时在窗内，跳完后按 entry 落位
      if ((!entryIn || !exitIn) && focusJumpedSeqRef.current !== focusSeq) {
        focusJumpedSeqRef.current = focusSeq
        effectiveFocusOut(t)
        return // 不标记 done，等补数据后 bars 更新重跑本 effect
      }
      if (!entryIn) return // 已跳过一次但入场仍未到位，等数据，不重复跳窗
    }

    const idxIn = indexAtTime(list, trade.entryTime)
    const idxOut = indexAtTime(list, trade.exitTime)
    const range = focusLogicalRange({
      total: list.length,
      // 本窗的 bars 已经只到回放进度，最后一根就是上限
      lastRevealed: list.length - 1,
      idxIn,
      idxOut
    })
    if (!range) return
    focusDoneRef.current = focusSeq
    focusAtRef.current = performance.now()
    // V28/D3：归位只挪时间轴，不碰价格轴缩放模式（Auto/Manual 由 A 按钮与用户操作决定）
    chart.timeScale().setVisibleLogicalRange(range)
    /**
     * 问题②：窗口外换窗定位后强制重绘成交连线。
     * 根因：换窗会先灌入新 bars（barsRef.current 更新），定位 effect 再设视野；
     * 但每帧指纹循环里 redraw 可能在「bars 还是旧的 / 视野还没落定」时先跑了一次，
     * 用旧 bars 算出错误的 trade mapping；之后视野与 focused.id 都不再变，指纹稳定，
     * redraw 不再触发 → 连线一直不显示（实测第一次点订单无连线、第二次才出现）。
     * 这里在视野设好后连续两帧强制 redraw，确保用新 bars + 新视野重画一次。
     */
    requestAnimationFrame(() => {
      redrawRef.current()
      requestAnimationFrame(() => redrawRef.current())
    })
  }, [focusedTrade?.id, focusSeq, bars, effectiveFocusOut])

  /**
   * 手动「归位」：只有收到 recenterSeq 的那个窗口把视野拉回最新一根。
   *
   * 播放过程中的数据 effect 一根都不动；用户想回最新时按空格，落点就是这里。
   * 保留当前根数，右边按周期留一点空白，确保最新 K 线完整落在窗口内。
   */
  const seenRecenterRef = useRef(recenterSeq)
  /** Q-6：归位已触发但新窗口数据尚未到位，等 bars 更新后再按局部末根摆视野 */
  const pendingRecenterRef = useRef(false)
  const setGridFollowLive = gridWindowState.setFollowLive
  useEffect(() => {
    if (recenterSeq === seenRecenterRef.current) return
    seenRecenterRef.current = recenterSeq
    // V25：只有目标格动；浮窗不传 recenterPaneId（用本地序号），不受主窗快照影响
    if (recenterPaneId && paneId && recenterPaneId !== paneId) return
    // 三个窗口都收到同一个序号，但只有当前选中的那个负责动
    if (!active) return
    // Q-6：只有「窗口本身已跟随最新」才直接按当前 bars 摆视野；
    // 否则先解除回看锁触发换窗，保持 pending 等新 bars 到达后再摆，避免旧窗口瞬跳
    const alreadyFollowing = gridWindow
      ? gridWindowState.win?.following === true
      : windowMetaRef.current?.hasNewer === false
    if (!alreadyFollowing) {
      if (gridWindow) setGridFollowLive(true)
      else onRecenterLatestRef.current?.()
      pendingRecenterRef.current = true
      return
    }
    pendingRecenterRef.current = false
    const chart = chartRef.current
    const list = barsRef.current
    if (chart && list.length > 0) {
      const r = chart.timeScale().getVisibleLogicalRange()
      const span = r ? r.to - r.from : DEFAULT_VISIBLE_BARS
      const next = latestLogicalRange(list.length - 1, span, latestRightPad(timeframe))
      muteRef.current.self = 0
      chart.timeScale().setVisibleLogicalRange(next)
    }
  }, [active, recenterSeq, timeframe, paneId, recenterPaneId, gridWindow, setGridFollowLive])

  // ---------- 时间范围同步：主图是唯一的基准，跟随它的窗口围着它转 ----------
  /**
   * 程序化推送的「静默窗」：推给哪个窗口，就在接下来这段时间里把它的变化当成自己的回声吞掉。
   *
   * 为什么不能比数值：
   * 以前的做法是「把刚推过去的范围存下来，对方报回来的如果一模一样就忽略一次」。
   * 但两个窗口的桶不一样粗 —— 把主图 M5 的 [21:00, 23:58] 推给 M30 副窗，副窗的
   * 可视范围会**被夹到自己最近的那根 K 线上**，比如 [21:30, 23:30]。这个被夹窄的
   * 范围跟推过去的不相等，于是判定「不是回声」，又推回主图；主图再夹一次、再推回来……
   * 每一轮左右两条边都往里缩一格，视野就一路收窄 —— 用户看到的就是「往右看自动放大」。
   *
   * 按来源挡就没有这个问题：谁被我推过，谁在静默窗内报什么我都不信。
   */
  const muteRef = useRef({ self: 0, main: 0 })

  const pushToSelf = useCallback((r: Range): void => {
    const chart = chartRef.current
    if (!chart) return
    muteRef.current.self = performance.now() + SYNC_MUTE_MS
    pushRange(chart.timeScale(), r)
  }, [])

  /**
   * 跟随主图时，右侧再留一点「未来空间」。
   *
   * 主图的可见范围右端常常正好落在最后一根 K 线上（甚至更靠左），
   * 直接按这个时间范围设给副窗，副窗的最后一根就贴死在右边框上，
   * 看起来没有行情要走的空间。这里只在副窗本来就处在最新附近时，
   * 把右端再加宽视窗宽度的约 10%（夹在 2~30 根）：
   * 不改变左端看的历史位置，只在右边露出一段空白。
   *
   * 用户翻到历史区间（右端离最新还差很多）时不做这件事 —— 那是「跟随同一段」，
   * 硬加未来空白会把主图的历史位置也带偏。
   */
  const ensureFollowSpace = useCallback((): void => {
    const chart = chartRef.current
    const list = barsRef.current
    if (!chart || list.length === 0) return
    const lr = chart.timeScale().getVisibleLogicalRange()
    if (!lr) return
    const last = list.length - 1
    // 只有本来就在看最新附近才补未来空白
    if (lr.to < last - 1) return
    const span = lr.to - lr.from
    if (!Number.isFinite(span) || span <= 0) return
    const pad = followPad(span)
    if (lr.to >= last + pad) return
    muteRef.current.self = performance.now() + SYNC_MUTE_MS
    chart.timeScale().setVisibleLogicalRange({
      from: last + pad - span,
      to: last + pad
    })
  }, [])

  /** 主图是不是已经贴着它自己的最新一根（= 主图在播最新，不是在翻历史） */
  const mainAtLiveEdge = useCallback((): boolean => {
    const main = mainChartRef.current
    const series = mainSeriesRef.current
    if (!main || !series) return false
    const data = series.data()
    if (data.length === 0) return false
    const lr = main.timeScale().getVisibleLogicalRange()
    if (!lr) return false
    return lr.to >= data.length - 3
  }, [])

  /**
   * 把主图的视野推给本窗。
   *
   * 推完的下一帧再补右侧：主图贴最新时，按本窗自己的最新一根重新落位
   * （避免粗周期主图把细周期副窗的最新几根挡在右边界外）；主图在翻历史时
   * 只补未来空白，保持同一段历史。
   */
  const applyMainRange = useCallback(
    (r: Range): void => {
      const chart = chartRef.current
      const list = barsRef.current
      if (!chart || list.length === 0) return

      /**
       * 主图在播最新、而本窗周期更细时，主图推过来的右端只是它自己的桶时间。
       * 如果先按这个时间推过去、下一帧再跳到本窗最新，画面会“闪一下才归位”。
       * 这里直接一步落到本窗最新一根，同一个事件循环内完成，不经过中间态。
       */
      if (followRef.current && mainAtLiveEdge()) {
        const lr = chart.timeScale().getVisibleLogicalRange()
        const span = lr ? lr.to - lr.from : DEFAULT_VISIBLE_BARS
        if (!Number.isFinite(span) || span <= 0) return
        const next = latestLogicalRange(list.length - 1, span, followPad(span))
        muteRef.current.self = performance.now() + SYNC_MUTE_MS
        chart.timeScale().setVisibleLogicalRange({ from: next.from, to: next.to })
        requestAnimationFrame(() => {
          if (!followRef.current) return
          chart.timeScale().setVisibleLogicalRange({ from: next.from, to: next.to })
        })
        return
      }

      pushToSelf(r)
      requestAnimationFrame(ensureFollowSpace)
    },
    [ensureFollowSpace, mainAtLiveEdge, pushToSelf]
  )

  /**
   * 把本窗拉齐到主图的视野。建图、换数据、打开「跟随」时各调用一次。
   * 不跟随的时候什么都不做 —— 用户自己摆好的视野不该被主图拽走。
   */
  const alignToMain = useCallback((): void => {
    const chart = chartRef.current
    const main = mainChartRef.current
    if (!chart || !main || !followRef.current) return
    // 刚点过订单：这一段是各窗自己「归位」的视野，主图的范围不能把它盖掉
    if (performance.now() < focusAtRef.current + FOCUS_SYNC_MUTE_MS) return
    const r = readRange(main.timeScale())
    if (r) applyMainRange(r)
  }, [applyMainRange])

  /**
   * 把视野原样钉住。
   *
   * 这里用**逻辑范围**（第几根到第几根），不用时间范围：
   * 逻辑范围就是“我正在看这几十根”，`setData` 之后原样设回去即可，
   * 不受右偏移重算、时间轴夹取的影响；新 K 线来了就老老实实呆在右边外面 ——
   * 这才叫“不自动跟随”。
   */
  const pinLogicalRange = useCallback((r: Range): void => {
    const chart = chartRef.current
    if (!chart) return
    muteRef.current.self = performance.now() + SYNC_MUTE_MS
    /**
     * 通用保险：视野 logical 索引不许越出当前 series 的数据范围。
     * 换窗/换数据竞态时，旧的大索引（如 2175）会被钉到只有 1239 根的新数据上，
     * 画面只剩边缘 2 根、右侧全空。这里统一按数据末端钳位，保证任何调用方
     * （主图同步 / delta 平移 / 原样钉死 / 定位）都不会把视野摆到数据之外。
     *
     * 问题①修复：右侧允许保留一段留白（PLAYBACK_RIGHT_PAD），因为回放贴边推进
     * 时 BR-EDGE / 方案C 会把 target.to 算成「数据末位 + minPad(5~30)」。旧实现
     * 只要 to > maxIdx 就砍到 maxIdx，把这段留白吃掉，导致最新 K 线永远贴死
     * 右侧价格轴（实测：补到 1721 后下一帧 prev.to 又回到数据末位 1702）。
     * 现在只砍「超过末位 + 允许留白」的真正越界，例如换窗旧索引 2175 落到
     * 1239 根数据（超 930+ 根）仍会被砍回，不会复发「只剩 2 根」。
     */
    const series = seriesRef.current
    const dataLen = series ? series.data().length : 0
    let { from, to } = r
    if (dataLen > 0) {
      const maxIdx = dataLen - 1 // 最后一根的逻辑索引
      const span = to - from
      if (span > 0) {
        // 右端越过「数据末位 + 允许留白」：整体左移，跨度不变（与 focusLogicalRange 同口径）
        // 留白上限取 30（= BR-EDGE/方案C 的 minPad 上限），确保合法留白不被砍
        const allowedMaxTo = maxIdx + PLAYBACK_RIGHT_PAD
        if (to > allowedMaxTo) {
          to = allowedMaxTo
          from = to - span
          if (from < 0) { to -= from; from = 0 }
        }
        // 左端为负：整体右移（贴开头的边界保护）
        if (from < 0) { to -= from; from = 0 }
      }
    }
    chart.timeScale().setVisibleLogicalRange({ from, to })
  }, [])

  // 数据换了一批：先灌数据，再把视野按原样钉住（或落到最新）
  useEffect(() => {
    const series = seriesRef.current
    const chart = chartRef.current
    if (!series || !chart) return
    if (bars.length === 0) {
      series.setData([])
      firstTimeRef.current = 0
      lenRef.current = 0
      return
    }

    const head = bars[0].time
    const tail = bars[bars.length - 1]
    /**
     * 图表是不是新建的。
     * 开发模式下 StrictMode 会把 effect 跑两遍：第一次灌进旧图表，图表被 remove 之后
     * 第二次面对的是一张空图 —— 这时如果还按「根数没变就 update 最后一根」走，
     * 屏幕上就只剩一根 K 线。
     */
    const freshChart = ownerRef.current !== series
    ownerRef.current = series
    const prevLenFast = lenRef.current
    const sameHead = firstTimeRef.current === head
    /**
     * 只是最后一根在往前走（回放每推进一格就一次）：
     * 就地 update，不碰时间轴，也不碰视野。
     */
    if (!freshChart && prevLenFast === bars.length && sameHead) {
      series.update(toCandle(tail))
      probePriceRef.current = tail.close
      // V28/D2：回放逐格推进时越界跟随——Manual 等距平移（缩放/模式不变），Auto 交 LWC
      followPriceOnReveal(series, tail.time as UTCTimestamp)
      return
    }
    /**
     * bug15②：增量追加（聚合缓存保证与旧数据前缀一致）——依次 update
     * 「刚完成的上一根 + 新增桶」，不再整表 setData（数万根 M1 全量重灌是卡顿主因）。
     * 视野处理与全量路径同一套规则：贴边右移 delta，历史/后退原样钉死。
     */
    if (
      !freshChart &&
      sameHead &&
      prevLenFast > 0 &&
      prevLenFast < bars.length &&
      appendSnapRef.current.appended &&
      prevRawBarsRef.current === rawBars
    ) {
      for (let i = prevLenFast - 1; i < bars.length; i++) series.update(toCandle(bars[i]))
      // P2-3：不再清零共享标志——快照由 bars 计算时生成、只读，天然无时序耦合
      probePriceRef.current = tail.close
      firstTimeRef.current = head
      lenRef.current = bars.length
      prevRawBarsRef.current = rawBars
      const ts = chart.timeScale()
      const prev = ts.getVisibleLogicalRange()
      const selfDriving = playingRef.current && activeRef.current
      const followMainLive = followRef.current && mainAtLiveEdge()
      const wasAtLiveEdge = prev != null && prevLenFast > 0 && prev.to >= prevLenFast - 3
      const autoAnchorLive = autoAnchorRef.current && wasAtLiveEdge
      if ((followMainLive || selfDriving || autoAnchorLive) && wasAtLiveEdge) {
        const span = prev.to - prev.from
        const delta = bars.length - prevLenFast
        const target = { from: prev.from + delta, to: prev.to + delta }
        // 主窗同款最小右留白：span 的 6%，夹在 5~30 根
        const minPad = Math.max(5, Math.min(30, Math.round(span * 0.06)))
        const minTo = bars.length - 1 + minPad
        if (target.to < minTo) {
          const add = minTo - target.to
          target.from += add
          target.to += add
        }
        pinLogicalRange(target)
        requestAnimationFrame(() => pinLogicalRange(target))
      } else if (prev) {
        // 历史区 / 独立窗口：update 本身不改视野，钉一次保险
        pinLogicalRange({ from: prev.from, to: prev.to })
      }
      followPriceOnReveal(series, tail.time as UTCTimestamp)
      return
    }

    /**
     * setData 之前先记下当前视野（逻辑范围）、旧根数和这份源数据是不是换过。
     *
     *  · 跟随 + 本来就贴着最新：整体右移这一格新增的根数，最新 K 线不会溢出右边框；
     *  · 独立 / 跟随但已经翻到历史：把逻辑范围原样设回去，一步都不动；
     *  · 第一次落图 / 换了会话：落到「最新一根 + 右侧留白」，保证一打开就能看见最新 K 线。
     *
     * 跟随窗口靠主图的时间范围同步只能覆盖“主图自己动了”的情况；
     * 主图不动、数据自己在长的时候，必须由这里按新增根数平移，否则最新 K 线会从右边溢出去。
     */
    const ts = chart.timeScale()
    const prev = ts.getVisibleLogicalRange()
    // 更新前的根数：判断「本窗视野是否还贴着最新」要用旧口径比，别用刚写进去的新长度
    const prevLen = lenRef.current
    // 问题4：setData 前保存旧 bars，供窗口化翻页做时间锚点映射
    const prevBars = prevBarsRef.current
    // bug16③：切周期（timeframe 变化）也算换数据——rawBars 是同一份 M1 源，引用不变，
    // 旧判定会漏掉切周期，导致旧逻辑范围套在新周期数据上（K 线挤最左、右侧大片空白）
    const tfChanged = prevTfRef.current !== timeframe
    /**
     * A 方案窗口化：浮窗翻页会换 rawBars 引用，但不是换数据集——若按旧逻辑判 datasetChanged
     * 会"落回最新一根"，用户拖看历史时被跳到最新（实测回归）。
     * 窗口化模式改用 identity（datasetId:timeframe）变化判定真正换会话/数据集；
     * 分屏（无 windowMeta）沿用 rawBars 引用判定，行为不变。
     */
    const wm = windowMetaRef.current
    const identityChanged =
      !!wm && prevIdentityRef.current !== null && prevIdentityRef.current !== wm.identity
    const rawChanged =
      prevRawBarsRef.current !== null && prevRawBarsRef.current !== rawBars
    const datasetChanged = (wm ? identityChanged : rawChanged) || tfChanged
    prevIdentityRef.current = wm?.identity ?? null
    prevRawBarsRef.current = rawBars
    prevTfRef.current = timeframe
    firstTimeRef.current = head
    lenRef.current = bars.length
    probePriceRef.current = tail.close

    // 灌数据本身也会触发一次 range 回调，先静音，别把它当成用户操作推给主图
    muteRef.current.self = performance.now() + SYNC_MUTE_MS
    series.setData(bars.map((b) => toCandle(b)))
    prevBarsRef.current = bars

    // Q-6：归位后窗口已切回最新，按窗口局部末根摆视野（不受 focus mute 影响）
    if (pendingRecenterRef.current) {
      pendingRecenterRef.current = false
      const r = ts.getVisibleLogicalRange()
      const span = r ? r.to - r.from : DEFAULT_VISIBLE_BARS
      pinLogicalRange(latestLogicalRange(bars.length - 1, span, latestRightPad(timeframe)))
      return // 已归位到最新，避免同帧后续分支重复 pinLogicalRange
    }

    if (!prev || freshChart || datasetChanged) {
      /**
       * 刚点过订单定位（含窗口外 jumpToTime 换窗）时，定位 effect 已把视野摆到
       * 目标交易。换窗让 bars 变化会走到这个「新数据落回最新一根」分支，若照常
       * 落到末尾，就会把刚摆好的视野覆盖掉（实测连线偏 892 根、第二次点才出现）。
       * 400ms 内只灌数据、不动视野，让定位结果保留。
       */
      if (performance.now() < focusAtRef.current + FOCUS_SYNC_MUTE_MS) {
        return
      }
      // 新数据：落回最新一根，保留用户原来的根数（第一次就给默认根数）
      const span = prev ? prev.to - prev.from : DEFAULT_VISIBLE_BARS
      const next = latestLogicalRange(bars.length - 1, span, latestRightPad(timeframe))
      pinLogicalRange(next)
      requestAnimationFrame(() => pinLogicalRange(next))
      // 跟随模式在换数据时对齐一次主图；播放推进时不会再对齐
      if (followRef.current) requestAnimationFrame(alignToMain)
      return
    }

    // 同一次回放：三窗统一主窗同款 delta 平移——贴边按新增根数右移，后退 delta=0 原样钉死
    const selfDriving = playingRef.current && activeRef.current
    const followMainLive = followRef.current && mainAtLiveEdge()
    /**
     * 问题②：定位静默窗。刚点过订单（含窗口外 jumpToTime 换窗）时，定位 effect 已把
     * 视野摆到开仓K线；换窗回填那一帧 prev 还是旧视野（贴着最新端），若此时走贴边推进
     * 分支会把视野平移到数据末端、覆盖定位（实测第一次点订单定位失败、第二次才成功）。
     * 提前计算，供下面所有分支共用（原仅在 delta/兜底分支用到，BR-EDGE 漏了）。
     */
    const justFocused = performance.now() < focusAtRef.current + FOCUS_SYNC_MUTE_MS
    /**
     * 浮窗专用：没有主图实例可跟，就用「本窗视野是否贴着最新一根」当开关。
     * prev 是 setData 之前读到的可视逻辑范围和旧根数，正好用来判断推进前用户在不在右端。
     */
    const wasAtLiveEdge = prev != null && prevLen > 0 && prev.to >= prevLen - 3
    const autoAnchorLive = autoAnchorRef.current && wasAtLiveEdge
    if ((followMainLive || selfDriving || autoAnchorLive) && wasAtLiveEdge && !justFocused) {
      /**
       * Q4：不再每次重新落位到最新——那会让后退/前进都"重新定位一下"。
       * 与主窗完全一致：贴边时只按新增根数平移，宽度与右留白不变；
       * 后退时 bars 变短，delta=0 → 视野原样钉死。
       */
      const span = prev.to - prev.from
      const delta = Math.max(0, bars.length - prevLen)
      const target = { from: prev.from + delta, to: prev.to + delta }
      // 主窗同款最小右留白：span 的 6%，夹在 5~30 根
      const minPad = Math.max(5, Math.min(30, Math.round(span * 0.06)))
      const minTo = bars.length - 1 + minPad
      if (target.to < minTo) {
        const add = minTo - target.to
        target.from += add
        target.to += add
      }
      pinLogicalRange(target)
      requestAnimationFrame(() => pinLogicalRange(target))
      return
    }
    /**
     * 四大问题·问题4（时间锚点二分平移）：
     * 浮窗回看翻页（loadOlder）后，旧做法按 bars.length 增量平移，只在「左侧补进且右侧不裁」
     * 时成立；一旦缩到窗口跨度上限，loadOlder 左补 1000 根同时右裁约 1000 根，
     * bars.length 不再增长，平移失效 → 原样钉回旧逻辑索引，而索引 0 已前移 1000 根，
     * 画面每 600ms 向历史瞬移一页直到撞上数据起点。
     *
     * 改为时间锚点：取 setData 前视野中心那根 K 线的时间戳，在新 bars 中二分查新下标，
     * delta = newIdx - oldIdx，按 delta 平移视野。无论左侧补多少、右侧裁多少、
     * bars.length 变长/变短/不变，视野都严格锁死在同一段行情上。
     */
    if (wm && !datasetChanged && !justFocused && prevBars.length > 0 && bars.length > 0) {
      const oldIdx = Math.max(0, Math.min(prevBars.length - 1, Math.round((prev.from + prev.to) / 2)))
      const anchorTime = prevBars[oldIdx]?.time
      if (anchorTime != null) {
        const newIdx = indexAtTime(bars, anchorTime)
        const delta = newIdx - oldIdx
        if (delta !== 0) {
          const target = { from: prev.from + delta, to: prev.to + delta }
          pinLogicalRange(target)
          requestAnimationFrame(() => pinLogicalRange(target))
          return
        }
      }
    }
    /**
     * 刚点过订单定位（含窗口外的 jumpToTime 换窗）时，定位 effect 已经把视野摆到
     * 目标交易；此时 bars 因换窗变短，若在这里把 setData 之前读到的旧逻辑索引
     * prev（可能是旧窗口的大索引，如 2175）原样钉回去，就会把刚摆好的视野冲掉，
     * 画面只剩边缘 2 根。与上面的 delta 分支同款 400ms 门控：只灌数据，不动视野。
     */
    // 问题一方案C：播放态兜底——本窗在播放、且视野右端已贴到数据末端时，
    // 强制补一段右侧留白，避免最新K线顶死右边界。
    // 判定用「右端贴末端」而非 wasAtLiveEdge：用户回看历史时 to 远小于 bars.length-1，
    // 不会触发；定位后 400ms 内也不动视野。
    const playingHere = playingRef.current && activeRef.current
    if (playingHere && !justFocused && prev && prev.to >= bars.length - 1) {
      const span = Math.max(1, prev.to - prev.from)
      const minPad = Math.max(5, Math.min(30, Math.round(span * 0.06)))
      const targetTo = bars.length - 1 + minPad
      const add = targetTo - prev.to
      const target = { from: prev.from + add, to: prev.to + add }
      pinLogicalRange(target)
      requestAnimationFrame(() => pinLogicalRange(target))
      return
    }
    if (justFocused) {
      return
    }
    // 历史区 / 独立窗口 / 后退：逻辑范围原样钉死，一步都不动
    const target = { from: prev.from, to: prev.to }
    pinLogicalRange(target)
    requestAnimationFrame(() => pinLogicalRange(target))
  }, [alignToMain, bars, mainAtLiveEdge, pinLogicalRange, rawBars, timeframe])

  // ---------- 同步：只让「主图 → 自己」单向流动 ----------
  /**
   * 主图是唯一的基准，副窗跟随它；主图永远不接受副窗的时间范围。
   *
   * 以前跟随窗口也会把自己的范围推回主图（双向同步），结果副窗没有未来空白时
   * 会把主图的留白一起抹掉，主图最后一根贴死在右边框上。现在只保留单向：
   * 主图怎么变，跟随副窗跟过来；副窗自己拖动/播放，不改主图的视野。
   */
  useEffect(() => {
    const chart = chartRef.current
    if (!mainChart || !chart) return
    const mainTs = mainChart.timeScale()

    const onMain = (): void => {
      if (performance.now() < muteRef.current.main) return
      // 刚点过订单：主图这一轮的变化来自「各窗各自归位」，不是用户在拖它
      if (performance.now() < focusAtRef.current + FOCUS_SYNC_MUTE_MS) return
      // 副窗在驱动播放时也不让主图把它拉回自己的范围
      if (playingRef.current && activeRef.current) return
      if (!followRef.current) return
      const r = readRange(mainTs)
      if (!r) return
      applyMainRange(r)
    }

    // 刚建图 / 主图刚重建：先对齐一次，再开始跟
    const raf = requestAnimationFrame(alignToMain)
    mainTs.subscribeVisibleTimeRangeChange(onMain)

    return () => {
      cancelAnimationFrame(raf)
      mainTs.unsubscribeVisibleTimeRangeChange(onMain)
    }
  }, [alignToMain, applyMainRange, mainChart])

  // 打开「跟随」的那一刻立刻对齐；关掉时保持现状，把视野还给用户
  useEffect(() => {
    if (!follow) return
    const raf = requestAnimationFrame(alignToMain)
    return () => cancelAnimationFrame(raf)
  }, [alignToMain, follow])

  const tfMenu = (
    <div className="absolute left-0 top-full z-40 mt-1 w-[136px] rounded-md border border-[var(--border-strong)] bg-[var(--surface-1)] p-1 shadow-2xl">
      {BASE_TIMEFRAMES.map((o) => (
        <button
          key={o.id}
          // 抬头挂了拖出浮窗的 pointer 手势：菜单选项不阻断就会被拖拽逻辑吞掉，
          // 表现为「展开但点了没反应」（与主窗内其它抬头按钮一致）。
          // bug16①：实测 stopPropagation 后 click 仍会被吞（sub-tf 日志只有 toggle 没有
          // pick）——直接在 pointerdown 里完成切换，不再依赖 click 序列。
          onPointerDown={(e) => {
            e.stopPropagation()
            e.preventDefault()
            onTimeframeChange(o.id)
            setMenuOpen(false)
          }}
          className={clsx(
            'flex w-full items-center justify-between rounded px-2 py-1 text-[11.5px] transition-colors',
            o.id === timeframe
              ? 'bg-[var(--c-accent-tint)] text-[var(--c-accent)]'
              : 'text-[var(--text-secondary)] hover:bg-[var(--surface-3)] hover:text-[var(--text-primary)]'
          )}
        >
          <span>{timeframeCode(o.id)}</span>
          <span className="text-[10.5px] text-[var(--text-faint)]">
            {translateLabel(locale, timeframeName(o.id))}
          </span>
        </button>
      ))}
    </div>
  )

  return (
    <div
      data-subchart-root="1"
      className={clsx(
        'relative flex h-full w-full flex-col',
        // 浮窗全宽抬头要用负 margin 向左盖过工具栏让出的 36px；根节点若继续
        // overflow-hidden 会把左扩部分裁掉。最外层 PopupApp 已有 overflow-hidden
        // 兜底，窗口边界依然安全。主窗内副图不扩，保持原裁切。
        chromeMode === 'popup' && headerInsetLeft > 0 ? 'overflow-visible' : 'overflow-hidden'
      )}
    >
      {/* 选中的窗口描一圈主色边：快捷键、滚轮、平移作用在哪一边，一眼看得出来。
          C：浮窗抬头已左扩到全宽，边框若从 top=0 起会在 x=toolbarW 处留下一条竖线穿过标题文字；
          所以浮窗的 top 用 --titlebar-h（DIP，随系统缩放，与 overlay 36 同口径），从标题栏下方才描边。
          主窗内副图保持整条 inset-0，拖出手势与外观不变。 */}
      {/* bug9③：浮窗抬头已有 border-b 主色线 + PopupApp 外层 ring 表达焦点，
          这里再描一条会在 y=titlebar-h 重叠成双线；按 V12 选 A 浮窗不渲染内部描边。 */}
      {active && chromeMode !== 'popup' && (
        <div
          className="pointer-events-none absolute inset-0 z-20 border border-[var(--c-accent)]"
        />
      )}
      {/* 抬头：这个窗口展示哪个周期、跟不跟主图，都在这儿设 —— 不用回工具栏找 */}
      <div
        style={
          chromeMode === 'popup' && headerInsetLeft > 0
            ? { marginLeft: -headerInsetLeft, width: `calc(100% + ${headerInsetLeft}px)` }
            : undefined
        }
        onPointerDown={chromeMode === 'popup' ? undefined : onDragPointerDown}
        onPointerMove={chromeMode === 'popup' ? undefined : onDragPointerMove}
        onPointerUp={chromeMode === 'popup' ? undefined : (e) => finishDrag(e, false)}
        onPointerCancel={chromeMode === 'popup' ? undefined : (e) => finishDrag(e, true)}
        className={clsx(
          'relative flex shrink-0 items-center gap-1',
          // 浮窗：这一行就是标题栏（36px + 右侧 138 DIP 系统按钮占位）；
          // 主窗内副图：保持 22px 拖出条，手势不变。
          chromeMode === 'popup'
            ? 'title-bar popup-header h-9 pl-2 pr-[var(--caption-w)]'
            // 优化1 Q1=A：去掉主窗内副图抬头栏的下边框（用户说的“黑线”）。
            // 横条本身/文字/周期/跟随/弹窗按钮全部保留，只少一条 border-b。
            // 浮窗走 popup 分支（title-bar），本来就没有这条边，不受影响。
            : 'h-[22px] px-1.5',
          chromeMode === 'embedded' && onDragPopout && !popped
            ? 'cursor-grab active:cursor-grabbing'
            : '',
          active
            ? 'bg-[var(--c-accent-tint)]'
            : 'bg-[var(--surface-2)]'
        )}
      >
        <span
          className={clsx(
            'shrink-0 text-[10px] font-medium',
            active ? 'text-[var(--c-accent)]' : 'text-[var(--text-faint)]'
          )}
        >
          {label}
        </span>
        <button
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => setMenuOpen((v) => !v)}
          title={t('chart.secondaryTfHint')}
          className="flex shrink-0 items-center gap-0.5 rounded px-1 py-[1px] text-[11px] font-semibold text-[var(--c-accent)] transition-colors hover:bg-[var(--surface-3)]"
        >
          {timeframeCode(timeframe)}
          <ChevronDown size={10} />
        </button>
        {/* 浮窗抬头扩展位：本地指标按钮，紧跟周期按钮（V3 A2）；主窗内副图不传，布局不变 */}
        {headerExtra}
        {/* bug17：浮窗顶栏收藏条（attached 态；拖出后由 PopupApp 渲染到图表区） */}
        {headerFavoriteBar}
        {/* 品种和周期名只是提示，窄窗口先让它缩到 0，别把右边两个按钮挤出去 */}
        <span className="pane-hint min-w-0 flex-1 truncate text-[10px] text-[var(--text-muted)]">
          {symbol} · {translateLabel(locale, timeframeName(timeframe))}
        </span>
        {/* 跟随主图的时间范围：开着跟主图一起动，关掉就能自己看自己那一段 */}
        <button
          onPointerDown={(e) => e.stopPropagation()}
          onClick={onToggleFollow}
          title={follow ? t('chart.followOnHint') : t('chart.followOffHint')}
          aria-pressed={follow}
          className={clsx(
            // 两种状态都要有边框和底色：以前「独立」只是暗灰文字，
            // 看起来像状态标签，用户根本不知道它能点。
            'flex shrink-0 items-center gap-0.5 rounded border px-1.5 py-[2px] text-[10px] font-medium leading-none shadow-[0_1px_2px_rgba(0,0,0,0.35)] transition-colors',
            follow
              ? 'border-[var(--c-accent-border)] bg-[var(--c-accent-tint)] text-[var(--c-accent)] hover:brightness-110'
              : 'border-[var(--border-strong)] bg-[var(--surface-4)] text-[var(--text-primary)] hover:border-[var(--c-accent)] hover:text-[var(--c-accent)]'
          )}
        >
          {follow ? <Link2 size={10} /> : <Unlink2 size={10} />}
          <span>{follow ? t('chart.followOn') : t('chart.followOff')}</span>
        </button>
        {/* 弹出为独立 OS 窗口：可拖出主窗、拖到副屏；主窗格子显示占位 */}
        {onPopout && (
          <button
            onPointerDown={(e) => e.stopPropagation()}
            onClick={onPopout}
            title={popped ? t('chart.popoutRestoreHint') : t('chart.popoutHint')}
            aria-pressed={popped}
            className={clsx(
              'flex h-4 w-4 shrink-0 items-center justify-center rounded transition-colors',
              popped
                ? 'bg-[var(--c-accent)] text-white'
                : 'text-[var(--text-faint)] hover:bg-[var(--surface-3)] hover:text-[var(--c-accent)]'
            )}
          >
            <PictureInPicture2 size={11} />
          </button>
        )}
        {onClose && (
          <button
            onPointerDown={(e) => e.stopPropagation()}
            onClick={onClose}
            title={t('chart.closeSubPane')}
            className="flex h-4 w-4 shrink-0 items-center justify-center rounded text-[var(--text-faint)] transition-colors hover:bg-[var(--surface-3)] hover:text-[var(--c-neg)]"
          >
            <X size={11} />
          </button>
        )}
        {menuOpen && tfMenu}
        {menuOpen && (
          <div className="fixed inset-0 z-30" onMouseDown={() => setMenuOpen(false)} />
        )}
      </div>
      {/* 浮窗顶栏底线：画在标题栏下方第 37px（overlay 只遮 0–36px），
          替换原抬头 border-b，全程只有一条线，不与 bug9 内部焦点边框叠加。
          左扩区用负 margin 覆盖到窗口最左；active 用主色，非 active 用 subtle。 */}
      {chromeMode === 'popup' && (
        <div
          className={clsx('h-px w-full shrink-0', active ? 'bg-[var(--c-accent)]' : 'bg-[var(--border-subtle)]')}
          style={
            headerInsetLeft > 0
              ? { marginLeft: -headerInsetLeft, width: `calc(100% + ${headerInsetLeft}px)` }
              : undefined
          }
        />
      )}

      <div className="relative min-h-0 flex-1">
        <div ref={hostRef} data-secondary-chart="1" className="h-full w-full" />
        <AutoScaleButton
          chartRef={chartRef}
          hostRef={hostRef}
          onToggle={() => redraw()}
        />
        {/* 成交连线画在图表上面一层：跟主图同一套 drawTrades，两边看起来才是同一张图。
            这里必须显式给 z-index —— lightweight-charts 自己的画布是 position:absolute 且
            z-index:1/2，我们这块只写 absolute 的话处于 z-index:auto(0)，会整块被压在
            蜡烛底下，像素明明画上去了、用户却一条也看不见。 */}
        <canvas
          ref={canvasRef}
          data-secondary-overlay="1"
          className="pointer-events-none absolute inset-0 z-10 h-full w-full"
        />
        {/* 指标图例：跟主图同一套 chip / 参数面板；这里没有画图工具条，贴着顶部放 */}
        <IndicatorLegend
          rows={indicatorRows}
          chart={chartApi}
          getSeries={getIndicatorSeries}
          digits={digits}
          overlayTop={4}
          onParams={onIndicatorParams}
          onColor={onIndicatorColor}
          onReset={onIndicatorReset}
          onRemove={onIndicatorRemove}
          onHidden={onIndicatorHidden}
        />
        {pendingOrder && (
          <PendingTicket
            order={pendingOrder}
            priceToY={pendingPriceToY}
            onConfirm={() => pendingCbRef.current.confirm?.()}
            onCancel={() => pendingCbRef.current.cancel?.()}
          />
        )}
      </div>
      {/* F6：拖拽预览框（纯色无渐变，跟随指针；松手打开浮窗） */}
      {dragPreview && (
        <div
          className="pointer-events-none fixed z-50 flex items-center justify-center rounded border border-[var(--border-strong)] bg-[var(--surface-2)]/90 text-[11px] text-[var(--text-secondary)]"
          style={{
            left: dragPreview.x,
            top: dragPreview.y,
            width: dragPreview.w,
            height: dragPreview.h
          }}
        >
          {label}
        </div>
      )}

      {/* A1：就地改字输入框（副窗/浮窗与主图一致） */}
      {textEdit && (
        <input
          data-draw-menu="1"
          data-text-edit="1"
          autoFocus
          defaultValue={textEdit.initial}
          onFocus={(e) => e.currentTarget.select()}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commitTextEdit((e.target as HTMLInputElement).value)
            if (e.key === 'Escape') cancelTextEdit()
            if (e.key === ' ') e.stopPropagation()
          }}
          onBlur={(e) => commitTextEdit(e.target.value)}
          className="absolute z-30 rounded border border-[var(--c-accent)] bg-[var(--surface-1)] px-1.5 py-0.5 font-semibold text-[11.5px] text-[var(--text-primary)] shadow-lg outline-none"
          style={{
            left: textEdit.x - 3,
            top: textEdit.y - 14,
            width: Math.max(60, textEdit.initial.length * 8 + 16)
          }}
        />
      )}

      {/* 画线属性框（双击触发，portal 到 body，三端一致） */}
      {dialogNode}
    </div>
  )
}

function toCandle(b: Bar): CandlestickData {
  return {
    time: b.time as UTCTimestamp,
    open: b.open,
    high: b.high,
    low: b.low,
    close: b.close
  }
}
