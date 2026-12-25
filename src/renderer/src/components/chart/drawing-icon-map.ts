// ============================================================
// TraderRewind — 画线工具 kind → 图标 id 映射（v2 统一描边图标包）
//
// 图标来自「标准化交易软件绘图图标库」v1.1.0（103 个 24×24 描边 SVG，
// 1.5px stroke / round / currentColor，见 assets/drawing-icons-v2/）。
// 该包授权 Personal / Non-Commercial Use，仅用于自研自用。
// 这里只做 kind → 图标 id 的映射，id 与 svg 文件名一致（5 个历史改名用别名对齐）。
// 图标经 import.meta.glob('?raw') 内联，currentColor 继承文字色。
// ============================================================

/** 85 种 DrawingKind → v2 图标 id（全部有对应，无文字兜底） */
export const KIND_TO_SVG: Record<string, string> = {
  // 线条
  'trend-line': 'trend-line',
  ray: 'ray',
  'extended-line': 'extended-line',
  'horizontal-line': 'horizontal-line',
  'horizontal-ray': 'horizontal-ray',
  'vertical-line': 'vertical-line',
  'cross-line': 'cross-line',
  'info-line': 'info-line',
  'trend-angle': 'trend-angle',
  // 通道
  'parallel-channel': 'parallel-channel',
  'disjoint-channel': 'disjoint-channel',
  'fib-channel': 'fib-channel',
  pitchfork: 'pitchfork',
  'schiff-pitchfork': 'schiff-pitchfork',
  'modified-schiff-pitchfork': 'modified-schiff-pitchfork',
  'inside-pitchfork': 'inside-pitchfork',
  'flat-top-bottom': 'flat-top-bottom',
  // 斐波那契
  'fib-retracement': 'fib-retracement',
  'trend-based-fib-extension': 'fib-extension',
  'fib-time-zone': 'fib-time-zone',
  'fib-circles': 'fib-circles',
  'fib-speed-resistance-fan': 'fib-speed-fan',
  'fib-speed-resistance-arcs': 'fib-speed-resistance-arcs',
  'fib-spiral': 'fib-spiral',
  'fib-wedge': 'fib-wedge',
  'trend-based-fib-time': 'trend-based-fib-time',
  // 江恩
  'gann-fan': 'gann-fan',
  'gann-box': 'gann-box',
  'gann-square': 'gann-square',
  'gann-square-fixed': 'gann-square-fixed',
  // 形态
  'abcd-pattern': 'abcd-pattern',
  'xabcd-pattern': 'xabcd-pattern',
  'cypher-pattern': 'cypher-pattern',
  'head-and-shoulders': 'head-and-shoulders',
  'triangle-pattern': 'triangle-pattern',
  'three-drives-pattern': 'three-drives-pattern',
  // 艾略特
  'elliott-impulse': 'elliott-impulse',
  'elliott-correction': 'elliott-correction',
  'elliott-triangle': 'elliott-triangle',
  'elliott-double-combo': 'elliott-double-combo',
  'elliott-triple-combo': 'elliott-triple-combo',
  // 形状
  rectangle: 'rectangle',
  'rotated-rectangle': 'rotated-rectangle',
  ellipse: 'ellipse',
  circle: 'circle',
  triangle: 'triangle',
  sector: 'sector',
  arc: 'arc',
  curve: 'curve',
  'double-curve': 'double-curve',
  // 标注
  text: 'text',
  note: 'note',
  pin: 'pin',
  comment: 'comment',
  callout: 'callout',
  signpost: 'signpost',
  'price-label': 'price-label',
  'price-note': 'price-note',
  'flag-mark': 'flag-mark',
  'arrow-mark-up': 'arrow-mark-up',
  'arrow-mark-down': 'arrow-mark-down',
  'arrow-marker': 'arrow-marker',
  'font-icon': 'font-icon',
  image: 'image',
  table: 'table',
  // 测量
  'price-range': 'price-range',
  'date-range': 'date-range',
  'date-and-price-range': 'date-price-range',
  'regression-trend': 'regression-trend',
  'anchored-vwap': 'anchored-vwap',
  'fixed-range-volume-profile': 'fixed-range-volume-profile',
  'anchored-volume-profile': 'anchored-volume-profile',
  // 仓位
  'long-position': 'long-position',
  'short-position': 'short-position',
  'position-forecast': 'forecast',
  // 其他
  arrow: 'arrow',
  polyline: 'polyline',
  path: 'path',
  brush: 'brush',
  highlighter: 'highlighter',
  'sine-line': 'sine-line',
  'cyclic-lines': 'cyclic-lines',
  'time-cycles': 'time-cycles',
  'bar-pattern': 'bars-pattern',
  'ghost-feed': 'ghost-feed'
}

/** 内联加载 v2 SVG（?raw，eager），键为 ../../assets/drawing-icons-v2/<id>.svg */
const RAW = import.meta.glob<string>('../../assets/drawing-icons-v2/*.svg', {
  query: '?raw',
  import: 'default',
  eager: true
})

/**
 * 按图标 id 取 v2 SVG 原始内容（去掉外层 <svg>，保留内部描边元素）。
 * v2 图标自带规范属性（viewBox 24 / stroke 1.5 / currentColor），
 * 由渲染方包裹 <svg> 时提供同样的属性。
 */
export function getDrawingIconById(id: string): string | null {
  if (!id) return null
  const raw = RAW[`../../assets/drawing-icons-v2/${id}.svg`]
  if (!raw) return null
  const m = raw.match(/<svg[^>]*>([\s\S]*)<\/svg>/i)
  return m ? m[1] : raw
}

/**
 * 取某个 kind 的图标 SVG 字符串（去掉外层 <svg>）。
 * 现在全部 kind 都有对应图标，不会返回 null。
 */
export function getDrawingIconRaw(kind: string): string | null {
  const id = KIND_TO_SVG[kind]
  if (!id) return null
  return getDrawingIconById(id)
}
