// ============================================================
// TraderRewind — 图表外观主题
// ============================================================

/** lightweight-charts 的 LineStyle：0 实线 / 1 点线 / 2 虚线 / 3 长虚线 / 4 稀疏点线 */
export type CrosshairStyle = 0 | 1 | 2 | 3 | 4

export interface ChartTheme {
  /** 上涨颜色 */
  upColor: string
  /** 下跌颜色 */
  downColor: string
  /** 图表背景 */
  background: string
  /** 坐标轴文字 */
  textColor: string
  /** 网格线 */
  gridVisible: boolean
  gridColor: string
  /** 十字线 */
  crosshairColor: string
  crosshairStyle: CrosshairStyle
  crosshairWidth: 1 | 2
  crosshairLabels: boolean
  /** 十字线是否吸附到最近 K 线（默认跟随鼠标自由移动） */
  crosshairMagnet: boolean
  /** K 线细节 */
  showWick: boolean
  showBorder: boolean
  /** 时间轴刻度上是否带星期几（日刻度 / 日界刻度后追加「周一」这种） */
  axisWeekday: boolean
  /**
   * 右侧预留的「未来」根数。
   *
   * 图表会为这些位置补上**只有时间、没有 K 线**的点：时间轴照样能往右拖、能看见
   * 未来的日期刻度，但那段里一根蜡烛都不会画 —— 用来把趋势线 / 预测线画到未来。
   * 0 = 不许看到未来时间（旧行为）。
   */
  futureBars: number
  /**
   * 训练开始前额外加载多少天的历史 K 线（左侧能回看多远）。
   *
   * 打开会话时会把这几天的 1 分钟数据一起读进来再按显示周期聚合：用户一上来就能
   * 往前翻前高前低、趋势结构，指标也有足够长的预热段。这些 K 线只是背景 ——
   * 回放游标仍然从会话起点开始，前面那截永远不会被推进到，也就不可能在里边下单。
   * 0 = 只留指标预热要用的最小下限（见 warmupSeconds）。
   */
  historyDays: number
  /**
   * 浮窗一次渲染的 K 线窗口根数（按浮窗显示周期）。
   * 浮窗采用数据窗口化（只加载/渲染一个恒定窗口），这是核心性能旋钮：
   * 越大回看越宽但缩放重绘越慢；实测 1000 根已流畅，2000 留余量。
   * 只影响浮窗，主窗与主窗内分屏不走窗口化。
   */
  popupWindowBars: number
  /**
   * 浮窗窗口右界超出回放游标的前瞻根数。
   * 回放推进落在已加载窗口内才不会卡住；越大越不必频繁取数，但窗口总长随之增加。
   */
  popupLookaheadBars: number
}

/** 浮窗渲染窗口的允许范围（根）：上限 4000 是 8GB 内存基线与实测流畅度的折中 */
export const POPUP_WINDOW_BARS_MIN = 500
export const POPUP_WINDOW_BARS_MAX = 4000
/** 浮窗前瞻余量的允许范围（根） */
export const POPUP_LOOKAHEAD_BARS_MIN = 200
export const POPUP_LOOKAHEAD_BARS_MAX = 2000

/** 未来空白的允许范围（再多拖起来就飘了） */
export const FUTURE_BARS_MIN = 0
export const FUTURE_BARS_MAX = 600

/** 训练前历史的允许范围（天）：再多就是整库扫，打开会话会明显变慢 */
export const HISTORY_DAYS_MIN = 0
export const HISTORY_DAYS_MAX = 365

/** 默认主题：白涨灰跌 + 无网格（用户调好的这套作为出厂默认） */
export const DEFAULT_CHART_THEME: ChartTheme = {
  upColor: '#ffffff',
  downColor: '#757575',
  background: '#0b0b0b',
  textColor: '#8b8b8b',
  gridVisible: false,
  gridColor: 'rgba(255,255,255,0.05)',
  crosshairColor: 'rgba(255,255,255,0.25)',
  crosshairStyle: 3,
  crosshairWidth: 1,
  crosshairLabels: true,
  crosshairMagnet: false,
  showWick: true,
  showBorder: true,
  axisWeekday: true,
  futureBars: 60,
  // 5 天：够看清趋势位置，又不至于打开会话要等（两个月在 M1 下要渲染数万根，明显卡）
  historyDays: 5,
  // 浮窗数据窗口化：2000 渲染 + 1000 前瞻，实测流畅且留余量
  popupWindowBars: 2000,
  popupLookaheadBars: 1000
}

/** 预设配色 */
export const THEME_PRESETS: { id: string; label: string; patch: Partial<ChartTheme> }[] = [
  {
    id: 'mono-default',
    label: '白灰涨跌（默认）',
    patch: { upColor: '#ffffff', downColor: '#757575', gridVisible: false }
  },
  {
    id: 'red-up',
    label: '红涨绿跌（中国习惯）',
    patch: { upColor: '#ef4444', downColor: '#22c55e' }
  },
  {
    id: 'green-up',
    label: '绿涨红跌（欧美习惯）',
    patch: { upColor: '#22c55e', downColor: '#ef4444' }
  },
  {
    id: 'light',
    label: '浅色背景',
    // bug15②验：切主题时十字线默认色跟随（浅色背景用深色虚线，否则看不见）
    patch: {
      background: '#ffffff',
      textColor: '#334155',
      gridColor: 'rgba(0,0,0,0.06)',
      crosshairColor: 'rgba(42,42,42,0.35)'
    }
  },
  {
    id: 'dark',
    label: '深色背景',
    patch: {
      background: '#0b0b0b',
      textColor: '#8b8b8b',
      gridColor: 'rgba(255,255,255,0.05)',
      crosshairColor: 'rgba(255,255,255,0.25)'
    }
  }
]

export const CROSSHAIR_STYLES: { value: CrosshairStyle; label: string }[] = [
  { value: 0, label: '实线' },
  { value: 1, label: '点线' },
  { value: 2, label: '虚线' },
  { value: 3, label: '长虚线' },
  { value: 4, label: '稀疏点线' }
]

const HEX_RE = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i
const RGBA_RE = /^rgba?\([\d\s.,%]+\)$/i

/** 颜色是否合法（#hex 或 rgb(a)） */
export function isValidColor(v: unknown): v is string {
  return typeof v === 'string' && (HEX_RE.test(v) || RGBA_RE.test(v))
}

/**
 * 「白灰涨跌」方案的两套配色：深底用白涨灰跌，浅底用中灰涨深灰跌（阳浅阴深）。
 * 浅底对比度：涨 #6b7280 ≈ 4.8:1、跌 #1f2937 ≈ 14.7:1，均可见（纯白在白底为 1:1 看不见）。
 * 通过 normalizeTheme 按背景亮度自动切换，三端（主窗/副图/浮窗）共用同一函数故天然一致。
 */
const MONO_UP_DOWN = {
  dark: { up: '#ffffff', down: '#757575' },
  light: { up: '#6b7280', down: '#1f2937' }
} as const

function isMonoUpDown(up: string, down: string): boolean {
  const u = up.toLowerCase()
  const d = down.toLowerCase()
  return (
    (u === MONO_UP_DOWN.dark.up && d === MONO_UP_DOWN.dark.down) ||
    (u === MONO_UP_DOWN.light.up && d === MONO_UP_DOWN.light.down)
  )
}

/** 背景亮度 > 0.5 视为浅色背景（bug15③验二：十字线默认色跟随主题用） */
function isLightBackground(bg: string): boolean {
  const hex = /#([0-9a-f]{6})$/i.exec(bg) ?? /#([0-9a-f]{3})$/i.exec(bg)
  if (hex) {
    const h = hex[1].length === 3 ? hex[1].split('').map((c) => c + c).join('') : hex[1]
    const r = parseInt(h.slice(0, 2), 16)
    const g = parseInt(h.slice(2, 4), 16)
    const b = parseInt(h.slice(4, 6), 16)
    return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.5
  }
  const rgb = /rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/.exec(bg)
  if (rgb) {
    return (0.299 * Number(rgb[1]) + 0.587 * Number(rgb[2]) + 0.114 * Number(rgb[3])) / 255 > 0.5
  }
  return false
}

/** 合并并校验主题，非法字段回退默认值 */
export function normalizeTheme(input: unknown): ChartTheme {
  const base = { ...DEFAULT_CHART_THEME }
  if (!input || typeof input !== 'object') return base
  const raw = input as Record<string, unknown>
  const out = { ...base }

  for (const key of ['upColor', 'downColor', 'background', 'textColor', 'gridColor', 'crosshairColor'] as const) {
    if (isValidColor(raw[key])) out[key] = raw[key] as string
  }
  if (typeof raw.gridVisible === 'boolean') out.gridVisible = raw.gridVisible
  if (typeof raw.crosshairLabels === 'boolean') out.crosshairLabels = raw.crosshairLabels
  if (typeof raw.crosshairMagnet === 'boolean') out.crosshairMagnet = raw.crosshairMagnet
  if (typeof raw.showWick === 'boolean') out.showWick = raw.showWick
  if (typeof raw.showBorder === 'boolean') out.showBorder = raw.showBorder
  if (typeof raw.axisWeekday === 'boolean') out.axisWeekday = raw.axisWeekday
  if (typeof raw.futureBars === 'number' && Number.isFinite(raw.futureBars)) {
    out.futureBars = Math.min(FUTURE_BARS_MAX, Math.max(FUTURE_BARS_MIN, Math.round(raw.futureBars)))
  }
  // historyDays 为新字段。旧配置里的 historyMonths 不再读取（用户拍板：一律回默认 5 天），
  // 读不到合法 historyDays 时保留 DEFAULT_CHART_THEME.historyDays = 5。
  if (typeof raw.historyDays === 'number' && Number.isFinite(raw.historyDays)) {
    out.historyDays = Math.min(
      HISTORY_DAYS_MAX,
      Math.max(HISTORY_DAYS_MIN, Math.round(raw.historyDays))
    )
  }
  // 浮窗窗口化：新字段，旧配置读不到时用默认值（2000/1000），并夹在硬上限内
  if (typeof raw.popupWindowBars === 'number' && Number.isFinite(raw.popupWindowBars)) {
    out.popupWindowBars = Math.min(
      POPUP_WINDOW_BARS_MAX,
      Math.max(POPUP_WINDOW_BARS_MIN, Math.round(raw.popupWindowBars))
    )
  }
  if (typeof raw.popupLookaheadBars === 'number' && Number.isFinite(raw.popupLookaheadBars)) {
    out.popupLookaheadBars = Math.min(
      POPUP_LOOKAHEAD_BARS_MAX,
      Math.max(POPUP_LOOKAHEAD_BARS_MIN, Math.round(raw.popupLookaheadBars))
    )
  }
  if (typeof raw.crosshairWidth === 'number' && (raw.crosshairWidth === 1 || raw.crosshairWidth === 2)) {
    out.crosshairWidth = raw.crosshairWidth
  }
  if (
    typeof raw.crosshairStyle === 'number' &&
    raw.crosshairStyle >= 0 &&
    raw.crosshairStyle <= 4
  ) {
    out.crosshairStyle = raw.crosshairStyle as CrosshairStyle
  }
  // bug15③验二：出厂默认/历史存档的白系十字线在浅色背景下看不见——按背景亮度
  // 自动换深色；用户显式选择的中性/深色不受影响。深浅预设切换也会带正确默认值。
  const whiteLike =
    out.crosshairColor === DEFAULT_CHART_THEME.crosshairColor ||
    /^#ffffff$/i.test(out.crosshairColor) ||
    /^rgba\(\s*255,\s*255,\s*255/.test(out.crosshairColor)
  if (whiteLike && isLightBackground(out.background)) {
    out.crosshairColor = 'rgba(42,42,42,0.4)'
  }
  // 「白灰涨跌」方案跟随背景亮度换色组：点该预设写入深底组后切浅色背景会自动换浅底组，
  // 反之亦然。只识别这两组精确色，红涨绿跌等其它方案不受影响（避免误伤用户手选配色）。
  if (isMonoUpDown(out.upColor, out.downColor)) {
    const scheme = isLightBackground(out.background) ? MONO_UP_DOWN.light : MONO_UP_DOWN.dark
    out.upColor = scheme.up
    out.downColor = scheme.down
  }
  return out
}
