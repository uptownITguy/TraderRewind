// ============================================================
// TraderRewind — 画线属性「每工具字段白名单」数据层
//
// 来源：deepentropy/opentrader · src/window/drawings/settings/kind-config.ts
//       commit efbe9d46f2e66e155a93a67877f6b7f396a17fae（2026-12-07）
//       MIT License, Copyright (c) 2026 OpenTrader contributors
// 改写：仅把 translateWith(...) 的英文标题换成中文、去掉 app 内部依赖，
//       白名单条目、顺序、常量值与原文件逐条一致。
//
// 本文件只描述「每个工具显示哪些行、哪些页」，不含控件渲染（见 row-controls）。
// ============================================================

import type { DrawingStyle } from 'lightweight-charts-drawing'

/** 标签页 id（visible = 该工具实际有的页） */
export type PropTabId = 'inputs' | 'style' | 'text' | 'coords' | 'visibility'
export const TAB_LABELS: Record<PropTabId, string> = {
  inputs: '输入',
  style: '样式',
  text: '文字',
  coords: '坐标',
  visibility: '可见范围'
}

/** 有「输入」页的工具（幽灵回放 / 回归 / 仓位 / VWAP / 成交量分布） */
export const INPUTS_KINDS = new Set<string>([
  'ghost-feed', 'regression-trend', 'long-position', 'short-position',
  'anchored-vwap', 'fixed-range-volume-profile', 'anchored-volume-profile'
])

/** 没有样式页的工具（文字是首页） */
export const NO_STYLE_KINDS = new Set<string>(['text', 'callout', 'comment'])

/** 没有坐标页的工具 */
export const NO_COORDINATES_KINDS = new Set<string>([
  'path', 'polyline', 'bar-pattern',
  'fib-wedge', 'brush', 'highlighter', 'rotated-rectangle', 'ellipse', 'arc', 'font-icon',
  'flat-top-bottom', 'disjoint-channel', 'long-position', 'short-position', 'anchored-vwap', 'text',
  'table', 'image'
])

/** 字号列表 */
export const FONT_SIZES = ['10', '11', '12', '14', '16', '20', '24', '28', '32', '40']
export function sizeOptions(list: readonly string[], value: string): string[] {
  return list.includes(value) ? [...list] : [...list, value].sort((a, b) => parseFloat(a) - parseFloat(b))
}
/** 荧光笔线宽（px） */
export const HIGHLIGHTER_PX = ['4px', '8px', '12px', '16px', '20px', '24px', '30px', '40px']

/** 线条工具通用行 */
export const LINE_TOOL_ROWS = ['line+ends:Line', 'extend', 'middlePoint', 'priceLabel:Price labels', 'stats']
/** 分叉线通用行 */
export const PITCHFORK_ROWS = ['pitchforkExtend', 'line:Median', 'levels', 'pitchforkStyle']

/**
 * 每工具样式页的行 id（显示顺序）。`id:标题` 形式的 id 携带行标题。
 * 86 个工具，与原文件逐条一致。
 */
export const STYLE_ROWS: Record<string, string[]> = {
  'trend-line': LINE_TOOL_ROWS,
  ray: LINE_TOOL_ROWS,
  'info-line': LINE_TOOL_ROWS,
  'extended-line': LINE_TOOL_ROWS,
  arrow: LINE_TOOL_ROWS,
  'trend-angle': ['line:Line', 'extend', 'middlePoint', 'priceLabel:Price labels', 'stats'],
  'horizontal-line': ['line:Line', 'priceLabel:Price label'],
  'horizontal-ray': ['line:Line', 'priceLabel:Price label'],
  'vertical-line': ['line:Line', 'vlineExtend', 'timeLabel'],
  'cross-line': ['line:Line', 'priceLabel:Price label', 'timeLabel'],
  'parallel-channel': ['levels', 'extend', 'background'],
  'regression-trend': ['regressionLines', 'regressionExtend', 'pearsons', 'background'],
  'flat-top-bottom': ['line+ends:Line', 'extend', 'channelPrices', 'background'],
  'disjoint-channel': ['line+ends:Line', 'extend', 'channelPrices', 'background'],
  pitchfork: PITCHFORK_ROWS,
  'schiff-pitchfork': [...PITCHFORK_ROWS, 'background'],
  'modified-schiff-pitchfork': [...PITCHFORK_ROWS, 'background'],
  'inside-pitchfork': [...PITCHFORK_ROWS, 'background'],
  'fib-retracement': ['fibTrendLine', 'levels', 'reverse', 'fibLabels', 'fibLog', 'background'],
  'trend-based-fib-extension': ['fibTrendLine', 'levels', 'reverse', 'fibLabels', 'fibLog', 'background'],
  'fib-channel': ['levels', 'fibChannelLabels', 'background'],
  'fib-time-zone': ['levels', 'ftzLabels', 'background'],
  'fib-speed-resistance-fan': ['speedFan', 'background'],
  'trend-based-fib-time': ['fibTrendLine', 'levels', 'ftzLabels', 'background'],
  'fib-circles': ['fibTrendLine', 'levels', 'showCoeffs', 'coeffsAsPercents', 'background'],
  'fib-spiral': ['line:Line', 'counterclockwise'],
  'fib-speed-resistance-arcs': ['fibTrendLine', 'levels', 'showCoeffs', 'fullCircles', 'background'],
  'fib-wedge': ['fibTrendLine', 'levels', 'showCoeffs', 'background'],
  pitchfan: ['line:Median', 'levels'],
  'gann-box': ['gannBox', 'background'],
  'gann-square-fixed': ['gannSquare', 'background'],
  'gann-square': ['gannSquare', 'background'],
  'gann-fan': ['levels', 'labels', 'background'],
  'xabcd-pattern': ['patternLabel', 'lineNoStyle:Border', 'background'],
  'cypher-pattern': ['patternLabel', 'lineNoStyle:Border', 'background'],
  'head-and-shoulders': ['patternLabel', 'lineNoStyle:Border', 'background'],
  'abcd-pattern': ['patternLabel', 'lineNoStyle:Border'],
  'triangle-pattern': ['patternLabel', 'lineNoStyle:Border', 'background'],
  'three-drives-pattern': ['patternLabel', 'lineNoStyle:Border'],
  'elliott-impulse': ['color:Color', 'wave', 'degree'],
  'elliott-correction': ['color:Color', 'wave', 'degree'],
  'elliott-triangle': ['color:Color', 'wave', 'degree'],
  'elliott-double-combo': ['color:Color', 'wave', 'degree'],
  'elliott-triple-combo': ['color:Color', 'wave', 'degree', 'background'],
  'cyclic-lines': ['line:Lines'],
  'time-cycles': ['line:Line', 'background'],
  'sine-line': ['line:Lines'],
  'long-position': ['position'],
  'short-position': ['position'],
  'position-forecast': ['lineNoStyle:Line', 'forecastColors', 'background'],
  'bar-pattern': ['color:Color', 'barPattern'],
  'ghost-feed': ['ghostFeed', 'background'],
  sector: ['sector'],
  'anchored-vwap': ['lineNoStyle:VWAP', 'vwapBands', 'background'],
  'fixed-range-volume-profile': ['vpStyle'],
  'anchored-volume-profile': ['vpStyle'],
  'price-range': ['lineNoStyle:Line', 'background', 'rangeExtend', 'rangeStats', 'rangeLabel'],
  'date-range': ['lineNoStyle:Line', 'background', 'rangeExtend', 'rangeStats', 'rangeLabel'],
  'date-and-price-range': ['lineNoStyle:Line', 'rangeBorder', 'background', 'rangeStats', 'rangeLabel'],
  brush: ['line+endsNoStyle:Line', 'background'],
  highlighter: ['color:Line', 'thickness'],
  'arrow-marker': ['color:Color'],
  'arrow-mark-up': ['color:Arrow'],
  'arrow-mark-down': ['color:Arrow'],
  rectangle: ['extend', 'line:Border', 'rectMiddleLine', 'background'],
  'rotated-rectangle': ['line:Border', 'background'],
  path: ['line+ends:Line'],
  circle: ['line:Border', 'background'],
  ellipse: ['line:Border', 'background'],
  polyline: ['lineNoStyle:Border', 'background'],
  triangle: ['line:Border', 'background'],
  arc: ['line:Border', 'background'],
  curve: ['line+ends:Line', 'extend', 'background'],
  'double-curve': ['line+ends:Line', 'extend', 'background'],
  note: ['noteLabel'],
  'price-note': ['priceNote'],
  pin: ['color:Label'],
  table: ['table'],
  'price-label': ['priceLabelTool', 'background'],
  signpost: ['emojiPin'],
  'flag-mark': ['color:Flag'],
  image: ['image'],
  'font-icon': ['color:Color'],
  // 无专属白名单的工具走下面的兜底（见 styleRowsFor）
}

/** 无样式行工具（其对话框首屏是文字页） */
export const NO_STYLE_KINDS_FALLBACK: string[] = []

/** 延伸选项：哪两个字段可勾 + 空态文案 */
export const EXTEND_TITLES: Record<string, [string, string]> = {
  'trend-line': ['向左延伸', '向右延伸'],
  ray: ['向右延伸', '向左延伸'],
  rectangle: ['向左延伸', '向右延伸'],
  'price-range': ['向左延伸', '向右延伸'],
  'date-range': ['向上延伸', '向下延伸']
}
const EXTEND_FALLBACK: [string, string] = ['向左延伸', '向右延伸']
export function extendTitles(kind: string): [string, string] {
  return EXTEND_TITLES[kind] ?? EXTEND_FALLBACK
}
/** 哪些工具有「延伸」行 */
export const EXTEND_KINDS = new Set<string>([
  'trend-line', 'ray', 'extended-line', 'info-line',
  'fib-retracement', 'trend-based-fib-extension', 'fib-channel',
  'curve', 'double-curve'
])

/** 有逐档网格的工具 */
export const LEVELS_LINE_KINDS = new Set<string>(['fib-retracement', 'trend-based-fib-extension', 'fib-channel'])
export const LEVEL_FRAGMENT_KINDS = new Set<string>(['fib-retracement', 'trend-based-fib-extension', 'fib-channel', 'gann-box'])

/** 档位默认值（系数 + 颜色 + 显隐）；库 specs 未从主入口导出，这里内嵌同值 */
type Lv = { coeff: number; color: string; visible: boolean; label?: string }
const lv = (coeffs: number[], color = '#2962ff'): Lv[] => coeffs.map((coeff) => ({ coeff, color, visible: true }))
export const FIB_LEVELS = lv([0, 0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.272, 1.618, 2.618, 3.236, 4.236])
export const FIB_TIMEZONE_LEVELS = lv([0.382, 0.5, 0.618, 1, 1.382, 1.618])
export const GANN_FAN_LEVELS = lv([1, 0.75, 0.5, 0.25, 0.125, 2, 3, 4, 8], '#9b6cff')
export const PITCHFORK_LEVELS = lv([0.382, 0.5, 0.618])
export const PITCHFAN_LEVELS = lv([0.382, 0.5, 0.618])
export const GANN_BOX_LEVELS = lv([0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875], '#9b6cff')
export const PARALLEL_CHANNEL_LEVELS = lv([0.382, 0.5, 0.618])
export const FIB_CIRCLE_LEVELS = lv([0.382, 0.5, 0.618, 1, 1.618])
export const FIB_WEDGE_LEVELS = lv([0.382, 0.5, 0.618, 1, 1.618])
export const SPEED_FAN_LEVELS = lv([0.125, 0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4])
export const SPEED_ARC_LEVELS = lv([0.125, 0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4])
export const TREND_FIB_TIME_LEVELS = lv([0.382, 0.5, 0.618, 1, 1.382, 1.618])
export const VWAP_BAND_LEVELS = lv([1, 2, 3], '#4caf50')

export const LEVEL_KIND_DEFAULTS: Record<string, Lv[]> = {
  'fib-retracement': FIB_LEVELS,
  'trend-based-fib-extension': FIB_LEVELS,
  'fib-channel': FIB_LEVELS,
  'fib-time-zone': FIB_TIMEZONE_LEVELS,
  'trend-based-fib-time': TREND_FIB_TIME_LEVELS,
  'gann-fan': GANN_FAN_LEVELS,
  pitchfork: PITCHFORK_LEVELS,
  'schiff-pitchfork': PITCHFORK_LEVELS,
  'modified-schiff-pitchfork': PITCHFORK_LEVELS,
  'inside-pitchfork': PITCHFORK_LEVELS,
  pitchfan: PITCHFAN_LEVELS,
  'gann-box': GANN_BOX_LEVELS,
  'parallel-channel': PARALLEL_CHANNEL_LEVELS,
  'fib-circles': FIB_CIRCLE_LEVELS,
  'fib-wedge': FIB_WEDGE_LEVELS,
  'fib-speed-resistance-fan': SPEED_FAN_LEVELS,
  'fib-speed-resistance-arcs': SPEED_ARC_LEVELS,
  'anchored-vwap': VWAP_BAND_LEVELS
}

/** 统计多选字段 */
export const STAT_FIELDS: ReadonlyArray<readonly [keyof DrawingStyle, string]> = [
  ['showPriceRange', '价格范围'],
  ['showPercentPriceRange', '百分比变化'],
  ['showPipsPriceRange', '点数范围'],
  ['showBarsRange', 'K 线范围'],
  ['showDateTimeRange', '日期时间范围'],
  ['showDistance', '距离'],
  ['showAngle', '角度']
]
export const STATS_POSITIONS = ['左', '中', '右', '自动'] as const

/** 分叉线样式选项 */
export const PITCHFORK_STYLES: [string, string][] = [
  ['pitchfork', '原始'],
  ['schiff-pitchfork', 'Schiff'],
  ['modified-schiff-pitchfork', 'Modified Schiff'],
  ['inside-pitchfork', 'Inside']
]
/** 柱形样式组合模式 */
export const BAR_PATTERN_MODE_VALUES = ['bars', 'oc', 'line', 'line-open', 'line-high', 'line-low', 'line-hl2'] as const
export const BAR_PATTERN_MODE_LABELS = ['HL 柱', 'OC 柱', '线 - 收盘', '线 - 开盘', '线 - 最高', '线 - 最低', '线 - HL/2'] as const
/** 椭圆 / 波浪等级名 */
export const ELLIOTT_DEGREE_NAMES = ['Minor', 'Intermediate', 'Primary', 'Cycle', 'Wave degree']
export const ELLIOTT_DEFAULT_DEGREE = 2

/** 价格来源 */
export const VWAP_SOURCES = ['open', 'high', 'low', 'close', 'hl2', 'hlc3', 'ohlc4', 'hlcc4'] as const
export const PRICE_SOURCE_LABELS: Record<string, string> = {
  open: '开盘', high: '最高', low: '最低', close: '收盘',
  hl2: '(H+L)/2', hlc3: '(H+L+C)/3', ohlc4: '(O+H+L+C)/4', hlcc4: '(H+L+C+C)/4'
}

/** 文字页相关工具集 */
export const TEXT_BOX_KINDS = new Set<string>(['text', 'callout', 'comment', 'pin'])
export const TEXT_BOX_TRANSPARENCY: Record<string, number> = { text: 75, callout: 50, comment: 0, pin: 0 }
export const TEXT_BORDER_DEFAULT: Record<string, string> = { text: '#707070', comment: '#2962ff', pin: '#4a4a4a' }
export const LINE_LABEL_KINDS = new Set<string>([
  'trend-line', 'ray', 'extended-line', 'info-line',
  'horizontal-line', 'horizontal-ray', 'vertical-line', 'arrow-marker',
  'parallel-channel', 'flat-top-bottom', 'disjoint-channel', 'arrow'
])
export const RANGE_TEXT_KINDS = new Set<string>(['price-range', 'date-range', 'date-and-price-range'])
export const TEXT_ANNOTATION_KINDS = new Set<string>(['text', 'note', 'pin', 'comment', 'price-note', 'signpost', 'callout'])
export const SHAPE_TEXT_KINDS = new Set<string>(['rectangle', 'circle', 'ellipse', 'arrow-mark-up', 'arrow-mark-down'])
export const TEXT_KINDS = new Set<string>([
  ...LINE_LABEL_KINDS, ...TEXT_ANNOTATION_KINDS, ...SHAPE_TEXT_KINDS, ...RANGE_TEXT_KINDS
])

/** 坐标行模式 */
export const COORD_MODES: Record<string, 'price' | 'bar' | 'price, bar' | 'vertical position %, bar'> = {
  signpost: 'vertical position %, bar',
  'horizontal-line': 'price',
  'vertical-line': 'bar',
  'regression-trend': 'bar',
  'fixed-range-volume-profile': 'bar',
  'anchored-volume-profile': 'bar'
}

/** 垂直对齐显示名（存储的 bottom 显示为「上」） */
export const VERT_ALIGN_TITLE: Record<string, string> = { top: '下', middle: '中', bottom: '上' }
export function vertAlignFromTitle(t: string): 'top' | 'middle' | 'bottom' {
  return t === '上' ? 'bottom' : t === '下' ? 'top' : 'middle'
}
export function vertTitle(v: string, kind: string): string {
  return v === 'middle' && kind === 'rectangle' ? '内' : VERT_ALIGN_TITLE[v] ?? '中'
}
export function labelVertDefault(kind: string): string {
  return kind === 'horizontal-line' || kind === 'vertical-line' || kind === 'rectangle' ? 'middle'
    : kind === 'horizontal-ray' ? 'top' : 'bottom'
}

/** 布局：某 kind 的样式行（未列入白名单的工具给通用兜底） */
export function styleRowsFor(kind: string): string[] {
  return STYLE_ROWS[kind] ?? ['line:Line', 'background']
}

/** 布局：某 kind 实际拥有的标签页（顺序固定：输入 → 样式 → 文字 → 坐标 → 可见范围） */
export function tabsFor(kind: string): PropTabId[] {
  const tabs: PropTabId[] = []
  if (INPUTS_KINDS.has(kind)) tabs.push('inputs')
  if (!NO_STYLE_KINDS.has(kind)) tabs.push('style')
  if (TEXT_KINDS.has(kind)) tabs.push('text')
  if (!NO_COORDINATES_KINDS.has(kind)) tabs.push('coords')
  tabs.push('visibility')
  return tabs
}
