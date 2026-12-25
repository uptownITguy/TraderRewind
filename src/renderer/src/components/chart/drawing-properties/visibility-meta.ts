// ============================================================
// TraderRewind — 画线可见性（复用库原生 IntervalVisibility）
//
// 库 DrawingManager 原生支持 per-drawing 可见性矩阵：
//  · drawing.visibility?: IntervalVisibility（随画线持久化，无需旁挂 store）
//  · manager.setInterval(interval) + isVisibleOnInterval(v, interval)
// 本模块只做「周期字符串 → 库 visibility 矩阵」的转换与切换，
// 库内部负责渲染过滤，被隐藏的线仍在数据/同步里，切回周期自动恢复。
//
// 周期字符串用库约定的 TV 格式：裸数字=分钟("1","5","240")，"1D"/"1W"/"1M" 等。
// ============================================================

/** 与资料 §2.6 对齐的周期列表（库格式） */
export const VISIBILITY_INTERVALS = [
  '1', '2', '3', '5', '10', '15', '30', '45',
  '60', '120', '180', '240', '360', '720', '1D', '3D', '1W', '1M'
] as const

/** 界面显示标签 */
export const INTERVAL_LABELS: Record<string, string> = {
  '1': '1m', '2': '2m', '3': '3m', '5': '5m', '10': '10m', '15': '15m',
  '30': '30m', '45': '45m', '60': '1h', '120': '2h', '180': '3h',
  '240': '4h', '360': '6h', '720': '12h', '1D': '1D', '3D': '3D',
  '1W': '1W', '1M': '1M'
}

/** 库 UnitVisibility 结构（ticks/ranges 为 bool，其余为单位→布尔表） */
type UnitVisibility = Record<string, boolean>

export interface IntervalVisibility {
  ticks: boolean
  seconds: UnitVisibility
  minutes: UnitVisibility
  hours: UnitVisibility
  days: UnitVisibility
  weeks: UnitVisibility
  months: UnitVisibility
  ranges: boolean
}

/** 全显示矩阵（默认） */
export function allVisibleMatrix(): IntervalVisibility {
  return {
    ticks: true,
    seconds: {},
    minutes: {},
    hours: {},
    days: {},
    weeks: {},
    months: {},
    ranges: true
  }
}

/** 把项目周期字符串（如 M30 / H1 / D1）归一到库的 interval 格式 */
export function normalizeInterval(tf: string): string {
  if (!tf) return ''
  const s = tf.trim().toUpperCase()
  if (/^\d+S$/.test(s)) return `${parseInt(s, 10)}S`
  if (/^\d+T$/.test(s)) return `${parseInt(s, 10)}T`
  if (/^MN\d*$/.test(s)) return `${parseInt(s.slice(2), 10) || 1}M`
  if (/^W\d*$/.test(s)) return `${parseInt(s.slice(1), 10) || 1}W`
  if (/^D\d*$/.test(s)) return `${parseInt(s.slice(1), 10) || 1}D`
  if (/^H\d+$/.test(s)) return String(parseInt(s.slice(1), 10) * 60)
  if (/^M\d+$/.test(s)) return String(parseInt(s.slice(1), 10))
  return tf
}

/**
 * 切换某周期在矩阵中的显示/隐藏。
 * 分钟/小时周期写 minutes/hours 表；日/周/月写 days/weeks/months 表。
 * 未显式列出的单位默认显示（库 isVisibleOnInterval 的语义）。
 */
export function toggleInterval(
  current: IntervalVisibility | undefined,
  interval: string,
  show: boolean
): IntervalVisibility {
  const m: IntervalVisibility = current
    ? {
        ticks: current.ticks,
        seconds: { ...current.seconds },
        minutes: { ...current.minutes },
        hours: { ...current.hours },
        days: { ...current.days },
        weeks: { ...current.weeks },
        months: { ...current.months },
        ranges: current.ranges
      }
    : allVisibleMatrix()

  if (/^\d+S$/.test(interval)) m.seconds[String(parseInt(interval, 10))] = show
  else if (/^\d+T$/.test(interval)) m.ticks = show
  else if (/^\d+M$/.test(interval)) m.months[String(parseInt(interval, 10))] = show
  else if (/^\d+W$/.test(interval)) m.weeks[String(parseInt(interval, 10))] = show
  else if (/^\d+D$/.test(interval)) m.days[String(parseInt(interval, 10))] = show
  else if (/^[NS]$/.test(interval) || interval === 'R') m.ranges = show
  else if (/^\d+$/.test(interval)) {
    const n = Number(interval)
    if (n % 1440 === 0) m.days[String(n / 1440)] = show
    else if (n % 60 === 0) m.hours[String(n / 60)] = show
    else m.minutes[String(n)] = show
  }
  return m
}

/** 判断某周期在矩阵里是否显示（UI 勾选态用；默认显示） */
export function isIntervalShown(v: IntervalVisibility | undefined, interval: string): boolean {
  if (!v) return true
  if (/^\d+S$/.test(interval)) return v.seconds[String(parseInt(interval, 10))] ?? true
  if (/^\d+T$/.test(interval)) return v.ticks
  if (/^\d+M$/.test(interval)) return v.months[String(parseInt(interval, 10))] ?? true
  if (/^\d+W$/.test(interval)) return v.weeks[String(parseInt(interval, 10))] ?? true
  if (/^\d+D$/.test(interval)) return v.days[String(parseInt(interval, 10))] ?? true
  if (/^\d+$/.test(interval)) {
    const n = Number(interval)
    if (n % 1440 === 0) return v.days[String(n / 1440)] ?? true
    if (n % 60 === 0) return v.hours[String(n / 60)] ?? true
    return v.minutes[String(n)] ?? true
  }
  return true
}
