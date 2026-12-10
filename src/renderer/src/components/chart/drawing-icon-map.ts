// ============================================================
// TraderRewind — 画线工具 kind → TradingView 官方 SVG 图标映射
//
// F2/D1：图标来自官方 charting library（84 个 28×28 currentColor SVG，
// 位于 assets/drawing-icons/）。这里只做 kind → svgId 的映射，
// 无对应图标的工具返回 undefined，由 DrawingToolbar 用文字标签兜底。
// 图标在渲染时通过 import.meta.glob('?raw') 内联，currentColor 继承文字色。
// ============================================================

/** 85 种 DrawingKind 中能对应到官方 SVG 的映射 */
export const KIND_TO_SVG: Record<string, string> = {
  // 线条
  'trend-line': 'LineToolTrendLine',
  ray: 'LineToolRay',
  'extended-line': 'LineToolExtended',
  'horizontal-line': 'LineToolHorzLine',
  'horizontal-ray': 'LineToolHorzRay',
  'vertical-line': 'LineToolVertLine',
  'cross-line': 'LineToolCrossLine',
  'info-line': 'LineToolInfoLine',
  'trend-angle': 'LineToolTrendAngle',
  // 通道
  'parallel-channel': 'LineToolParallelChannel',
  'disjoint-channel': 'LineToolDisjointAngle',
  'fib-channel': 'LineToolFibChannel',
  pitchfork: 'LineToolPitchfork',
  'schiff-pitchfork': 'LineToolSchiffPitchfork',
  'modified-schiff-pitchfork': 'LineToolSchiffPitchfork2',
  'inside-pitchfork': 'LineToolInsidePitchfork',
  'flat-top-bottom': 'LineToolFlatBottom',
  // 斐波那契
  'fib-retracement': 'LineToolFibRetracement',
  'trend-based-fib-extension': 'LineToolTrendBasedFibExtension',
  'fib-time-zone': 'LineToolFibTimeZone',
  'fib-circles': 'LineToolFibCircles',
  'fib-speed-resistance-fan': 'LineToolFibSpeedResistanceFan',
  'fib-speed-resistance-arcs': 'LineToolFibSpeedResistanceArcs',
  'fib-spiral': 'LineToolFibSpiral',
  'fib-wedge': 'LineToolFibWedge',
  'trend-based-fib-time': 'LineToolTrendBasedFibTime',
  // 江恩
  'gann-fan': 'LineToolGannFan',
  'gann-box': 'LineToolGannSquare',
  'gann-square': 'LineToolGannComplex',
  'gann-square-fixed': 'LineToolGannFixed',
  // 形态
  'abcd-pattern': 'LineToolABCD',
  'xabcd-pattern': 'LineTool5PointsPattern',
  'cypher-pattern': 'LineToolCypherPattern',
  'head-and-shoulders': 'LineToolHeadAndShoulders',
  'triangle-pattern': 'LineToolTrianglePattern',
  'three-drives-pattern': 'LineToolThreeDrivers',
  // 艾略特
  'elliott-impulse': 'LineToolElliottImpulse',
  'elliott-correction': 'LineToolElliottCorrection',
  'elliott-triangle': 'LineToolElliottTriangle',
  'elliott-double-combo': 'LineToolElliottDoubleCombo',
  'elliott-triple-combo': 'LineToolElliottTripleCombo',
  // 形状
  rectangle: 'LineToolRectangle',
  'rotated-rectangle': 'LineToolRotatedRectangle',
  ellipse: 'LineToolEllipse',
  circle: 'LineToolCircle',
  triangle: 'LineToolTriangle',
  sector: 'LineToolProjection',
  arc: 'LineToolArc',
  curve: 'LineToolBezierCubic',
  'double-curve': 'LineToolBezierQuadro',
  // 标注
  text: 'LineToolText',
  note: 'LineToolNote',
  pin: 'LineToolNoteAbsolute',
  comment: 'LineToolBalloon',
  callout: 'LineToolCallout',
  signpost: 'LineToolSignpost',
  'price-label': 'LineToolPriceLabel',
  'price-note': 'LineToolPriceNote',
  'flag-mark': 'LineToolFlagMark',
  'arrow-mark-up': 'LineToolArrowMarkUp',
  'arrow-mark-down': 'LineToolArrowMarkDown',
  'arrow-marker': 'LineToolArrowMarker',
  'font-icon': '', // 无对应官方图标：文字兜底
  image: '', // 无对应官方图标：文字兜底
  table: '', // 无对应官方图标：文字兜底
  // 测量
  'price-range': 'LineToolPriceRange',
  'date-range': 'LineToolDateRange',
  'date-and-price-range': 'LineToolDateAndPriceRange',
  'regression-trend': 'LineToolRegressionTrend',
  'anchored-vwap': '', // manifest 为 literal 空值：文字兜底
  'fixed-range-volume-profile': 'LineToolFixedRangeVolumeProfile',
  'anchored-volume-profile': '', // 无精确对应：文字兜底
  // 仓位
  'long-position': 'LineToolRiskRewardLong',
  'short-position': 'LineToolRiskRewardShort',
  'position-forecast': 'LineToolPrediction',
  // 其他
  arrow: 'LineToolArrow',
  polyline: 'LineToolPolyline',
  path: 'LineToolPath',
  brush: 'LineToolBrush',
  highlighter: 'LineToolHighlighter',
  'sine-line': 'LineToolSineLine',
  'cyclic-lines': 'LineToolCircleLines',
  'time-cycles': 'LineToolTimeCycles',
  'bar-pattern': 'LineToolBarsPattern',
  'ghost-feed': 'LineToolGhostFeed'
}

/** 内联加载官方 SVG（?raw，eager），键为 ./LineToolXxx.svg */
const RAW = import.meta.glob<string>('../../assets/drawing-icons/*.svg', {
  query: '?raw',
  import: 'default',
  eager: true
})

/**
 * 按官方 SVG 文件名取图标原始内容（去掉外层 <svg> 与写死的 fill/color）。
 * 用于「库无对应 kind、但官方有素材」的缺项（如左右箭头 LineToolArrowMarkLeft/Right）。
 */
export function getDrawingIconById(id: string): string | null {
  if (!id) return null
  const raw = RAW[`../../assets/drawing-icons/${id}.svg`]
  if (!raw) return null
  const m = raw.match(/<svg[^>]*>([\s\S]*)<\/svg>/i)
  let inner = m ? m[1] : raw
  inner = inner.replace(/\s*fill="(?!none)[^"]*"/g, '')
  inner = inner.replace(/\s*stroke="(?!none)[^"]*"/g, '')
  return inner
}

/**
 * 取某个 kind 的官方图标原始 SVG 字符串（去掉外层 <svg> 与写死的 fill/color）。
 * 返回 null 表示该工具没有对应图标，调用方用文字标签兜底。
 */
export function getDrawingIconRaw(kind: string): string | null {
  const id = KIND_TO_SVG[kind]
  if (!id) return null
  return getDrawingIconById(id)
}
