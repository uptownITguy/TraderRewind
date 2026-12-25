// ============================================================
// TraderRewind — 技术指标计算（基于已聚合的 K 线）
// 全部只依赖当前及历史 K 线，不存在未来函数
//
// 这里同时是「指标清单 + 参数 schema」的唯一来源：
//  · 菜单里显示什么、参数弹窗里有几项、默认值是多少，全部从 OVERLAYS / SUB_PANES 推导
//  · 主图叠加和副图都支持多选，参数由用户自己调，不再写死
// ============================================================

import type { Bar } from './timeframe'

/** 与 bars 等长的指标值序列，预热期为 null */
export type Series = (number | null)[]

/** 某根 K 线的典型价格 */
function tp(b: Bar): number {
  return (b.high + b.low + b.close) / 3
}

// ------------------------------------------------------------
// 基础算法
// ------------------------------------------------------------

export function sma(bars: Bar[], period: number): Series {
  const out: Series = new Array(bars.length).fill(null)
  if (period <= 0) return out
  let sum = 0
  for (let i = 0; i < bars.length; i++) {
    sum += bars[i].close
    if (i >= period) sum -= bars[i - period].close
    if (i >= period - 1) out[i] = sum / period
  }
  return out
}

export function ema(bars: Bar[], period: number): Series {
  const out: Series = new Array(bars.length).fill(null)
  if (period <= 0 || bars.length === 0) return out
  const k = 2 / (period + 1)
  let prev: number | null = null
  for (let i = 0; i < bars.length; i++) {
    const price = bars[i].close
    prev = prev == null ? price : price * k + prev * (1 - k)
    if (i >= period - 1) out[i] = prev
  }
  return out
}

export function boll(
  bars: Bar[],
  period = 20,
  mult = 2
): { upper: Series; middle: Series; lower: Series } {
  const middle = sma(bars, period)
  const upper: Series = new Array(bars.length).fill(null)
  const lower: Series = new Array(bars.length).fill(null)

  for (let i = 0; i < bars.length; i++) {
    if (middle[i] == null) continue
    let sum = 0
    for (let j = i - period + 1; j <= i; j++) {
      const d = bars[j].close - (middle[i] as number)
      sum += d * d
    }
    const sd = Math.sqrt(sum / period)
    upper[i] = (middle[i] as number) + mult * sd
    lower[i] = (middle[i] as number) - mult * sd
  }
  return { upper, middle, lower }
}

export function macd(
  bars: Bar[],
  fast = 12,
  slow = 26,
  signalPeriod = 9,
  /** bug15②：可选输出末态（emaFast/emaSlow/dea/seen），供增量缓存种子；仅在稳态（dea 非空）时写入 */
  stateOut?: { emaFast: number; emaSlow: number; dea: number; seen: number }
): { dif: Series; dea: Series; hist: Series } {
  const emaFast = ema(bars, fast)
  const emaSlow = ema(bars, slow)
  const dif: Series = new Array(bars.length).fill(null)

  for (let i = 0; i < bars.length; i++) {
    if (emaFast[i] != null && emaSlow[i] != null) {
      dif[i] = (emaFast[i] as number) - (emaSlow[i] as number)
    }
  }

  // DEA = DIF 的 signalPeriod 日 EMA（从首个有效 DIF 开始）
  const dea: Series = new Array(bars.length).fill(null)
  const hist: Series = new Array(bars.length).fill(null)
  const k = 2 / (signalPeriod + 1)
  let prev: number | null = null
  let seen = 0
  // perf 修复（MACD 增量 seen 差 1 永不命中）：stateOut 保存「下一轮 from-1」即
  // bars.length-2 处的状态。末根可能是未收盘桶会被重算；增量校验用
  // st.seen === from - firstDif，只有保存到 N-2 才正好对齐，否则每步都回退全量。
  let seedSeen = 0
  for (let i = 0; i < bars.length; i++) {
    const v = dif[i]
    if (v == null) continue
    seen++
    prev = prev == null ? v : v * k + prev * (1 - k)
    if (seen >= signalPeriod) {
      dea[i] = prev
      hist[i] = (v - prev) * 2
    }
    if (i === bars.length - 2) seedSeen = seen
  }
  if (stateOut && bars.length > 1) {
    const ef = emaFast[bars.length - 2]
    const es = emaSlow[bars.length - 2]
    const seedDea = dea[bars.length - 2]
    if (ef != null && es != null && seedDea != null) {
      stateOut.emaFast = ef
      stateOut.emaSlow = es
      stateOut.dea = seedDea
      stateOut.seen = seedSeen
    }
  }
  return { dif, dea, hist }
}

export function rsi(
  bars: Bar[],
  period = 14,
  /** bug15②：可选输出末态（Wilder avgGain/avgLoss），供增量缓存种子；仅在 out 末值非空时写入 */
  stateOut?: { avgGain: number; avgLoss: number }
): Series {
  const out: Series = new Array(bars.length).fill(null)
  if (bars.length < period + 1) return out

  let gain = 0
  let loss = 0
  for (let i = 1; i <= period; i++) {
    const diff = bars[i].close - bars[i - 1].close
    if (diff >= 0) gain += diff
    else loss -= diff
  }
  let avgGain = gain / period
  let avgLoss = loss / period
  out[period] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss)

  // perf 修复（RSI 增量 off-by-one）：stateOut 要保存「下一轮 from-1」处的状态，
  // 即 bars.length-2。末根 bars.length-1 可能是未收盘桶，下一轮会从 from=prevLen-1
  // 重算它；若沿用末根状态，该根涨跌会被计入两次 → 数值逐根漂移。
  let seedGain: number | null = null
  let seedLoss: number | null = null
  if (bars.length - 2 === period) {
    seedGain = avgGain
    seedLoss = avgLoss
  }
  for (let i = period + 1; i < bars.length; i++) {
    const diff = bars[i].close - bars[i - 1].close
    const g = diff > 0 ? diff : 0
    const l = diff < 0 ? -diff : 0
    avgGain = (avgGain * (period - 1) + g) / period
    avgLoss = (avgLoss * (period - 1) + l) / period
    out[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss)
    if (i === bars.length - 2) {
      seedGain = avgGain
      seedLoss = avgLoss
    }
  }
  if (stateOut && seedGain != null && seedLoss != null) {
    stateOut.avgGain = seedGain
    stateOut.avgLoss = seedLoss
  }
  return out
}

/** KDJ：先算 RSV，K/D 再做 kPeriod / dPeriod 平滑，J = 3K - 2D */
export function kdj(
  bars: Bar[],
  n = 9,
  kPeriod = 3,
  dPeriod = 3
): { k: Series; d: Series; j: Series } {
  const len = bars.length
  const k: Series = new Array(len).fill(null)
  const d: Series = new Array(len).fill(null)
  const j: Series = new Array(len).fill(null)
  if (n <= 0 || len === 0) return { k, d, j }

  let prevK = 50
  let prevD = 50
  for (let i = 0; i < len; i++) {
    if (i < n - 1) continue
    let hh = -Infinity
    let ll = Infinity
    for (let x = i - n + 1; x <= i; x++) {
      if (bars[x].high > hh) hh = bars[x].high
      if (bars[x].low < ll) ll = bars[x].low
    }
    const rsv = hh === ll ? 50 : ((bars[i].close - ll) / (hh - ll)) * 100
    prevK = ((kPeriod - 1) * prevK + rsv) / kPeriod
    prevD = ((dPeriod - 1) * prevD + prevK) / dPeriod
    k[i] = prevK
    d[i] = prevD
    j[i] = 3 * prevK - 2 * prevD
  }
  return { k, d, j }
}

/** CCI：(TP - MA(TP)) / (0.015 × 平均绝对偏差) */
export function cci(bars: Bar[], period = 14): Series {
  const len = bars.length
  const out: Series = new Array(len).fill(null)
  if (period <= 0) return out

  const tps = bars.map(tp)
  for (let i = 0; i < len; i++) {
    if (i < period - 1) continue
    let sum = 0
    for (let x = i - period + 1; x <= i; x++) sum += tps[x]
    const ma = sum / period
    let dev = 0
    for (let x = i - period + 1; x <= i; x++) dev += Math.abs(tps[x] - ma)
    const md = dev / period
    out[i] = md === 0 ? 0 : (tps[i] - ma) / (0.015 * md)
  }
  return out
}

/** ATR：真实波幅的 Wilder 平滑 */
export function atr(bars: Bar[], period = 14): Series {
  const len = bars.length
  const out: Series = new Array(len).fill(null)
  if (period <= 0 || len === 0) return out

  const tr: number[] = new Array(len).fill(0)
  for (let i = 0; i < len; i++) {
    if (i === 0) {
      tr[i] = bars[i].high - bars[i].low
    } else {
      const pc = bars[i - 1].close
      tr[i] = Math.max(
        bars[i].high - bars[i].low,
        Math.abs(bars[i].high - pc),
        Math.abs(bars[i].low - pc)
      )
    }
  }

  let sum = 0
  for (let i = 0; i < Math.min(period, len); i++) sum += tr[i]
  if (len < period) return out
  let prev = sum / period
  out[period - 1] = prev
  for (let i = period; i < len; i++) {
    prev = (prev * (period - 1) + tr[i]) / period
    out[i] = prev
  }
  return out
}

/** OBV：涨加量、跌减量 */
export function obv(bars: Bar[]): Series {
  const out: Series = new Array(bars.length).fill(null)
  let acc = 0
  for (let i = 0; i < bars.length; i++) {
    if (i > 0) {
      if (bars[i].close > bars[i - 1].close) acc += bars[i].volume
      else if (bars[i].close < bars[i - 1].close) acc -= bars[i].volume
    }
    out[i] = acc
  }
  return out
}

// ------------------------------------------------------------
// 指标清单 + 参数 schema
// ------------------------------------------------------------

export interface ParamField {
  /** 参数键（存盘用，别随便改） */
  key: string
  label: string
  min: number
  max: number
  step: number
  /** 填 0 表示这条线「关掉」（均线这类多条线的指标用） */
  zeroOff?: boolean
}

export interface IndicatorDef<I extends string> {
  id: I
  label: string
  params: ParamField[]
  defaults: Record<string, number>
}

export type OverlayId = 'ema' | 'boll'
export type SubPaneId = 'vol' | 'macd' | 'rsi' | 'kdj' | 'cci' | 'atr' | 'obv'
export type IndicatorId = OverlayId | SubPaneId

/**
 * 一个「已添加的指标」。
 *
 * 同一个指标允许添加多次（比如同时看 RSI(14) 和 RSI(6)、两条不同周期的均线），
 * 所以列表里存的是实例而不是 id：每个实例有自己的 uid 和参数。
 */
export interface IndicatorInstance {
  /** 实例唯一 id（区分同名的两个 RSI） */
  uid: string
  id: IndicatorId
  params: Record<string, number>
  /** 自定义线色，键是 ColorSlot.slot；没设过的槽位用默认色 */
  colors?: Record<string, string>
  /**
   * 图例上点了「小眼睛」= 暂时不画。
   *
   * 只是不显示：参数、颜色、副图位置都留着，点回来还是原来那条线；
   * 和「移除」是两回事（那个会连配置一起删掉）。
   */
  hidden?: boolean
}

export type IndicatorParams = Partial<Record<IndicatorId, Record<string, number>>>

/** 是否是主图叠加类指标 */
export function isOverlayId(id: IndicatorId): boolean {
  return OVERLAYS.some((o) => o.id === id)
}

/** 指标挂在哪儿：主图叠加 / 副图 */
export type IndicatorKind = 'overlay' | 'sub'

/** 实例 uid：不用 crypto.randomUUID（打包后 file:// 不算安全上下文，可能取不到） */
let instanceSeq = 0
export function createInstanceUid(): string {
  instanceSeq = (instanceSeq + 1) % 1_000_000
  return `${Date.now().toString(36)}${instanceSeq.toString(36)}${Math.random()
    .toString(36)
    .slice(2, 6)}`
}

/** EMA 均线的三条线配色 */
export const EMA_COLORS = ['#f59e0b', '#38bdf8', '#a78bfa']

/**
 * 主图叠加。
 * MA5 / MA20 / MA60 / EMA12 / EMA26 本质都是均线，统一成一个「EMA 均线」入口：
 * 想画几条就填几个周期（0 = 不画），不再在菜单里堆一长串固定周期。
 */
export const OVERLAYS: (IndicatorDef<OverlayId> & { color: string })[] = [
  {
    id: 'ema',
    label: 'EMA 均线',
    color: EMA_COLORS[0],
    params: [
      // 上限给到 2000：长周期均线（如 MA2000）用来当牛熊分界线，500 不够用
      { key: 'p1', label: '周期1', min: 0, max: 2000, step: 1, zeroOff: true },
      { key: 'p2', label: '周期2', min: 0, max: 2000, step: 1, zeroOff: true },
      { key: 'p3', label: '周期3', min: 0, max: 2000, step: 1, zeroOff: true }
    ],
    defaults: { p1: 12, p2: 26, p3: 0 }
  },
  {
    id: 'boll',
    label: 'BOLL 布林带',
    color: '#94a3b8',
    params: [
      { key: 'period', label: '周期', min: 2, max: 200, step: 1 },
      { key: 'mult', label: '倍数', min: 0.5, max: 5, step: 0.1 }
    ],
    defaults: { period: 20, mult: 2 }
  }
]

export const SUB_PANES: IndicatorDef<SubPaneId>[] = [
  { id: 'vol', label: '成交量', params: [], defaults: {} },
  {
    id: 'macd',
    label: 'MACD',
    params: [
      { key: 'fast', label: '快线', min: 1, max: 200, step: 1 },
      { key: 'slow', label: '慢线', min: 2, max: 400, step: 1 },
      { key: 'signal', label: '信号', min: 1, max: 100, step: 1 }
    ],
    defaults: { fast: 12, slow: 26, signal: 9 }
  },
  {
    id: 'rsi',
    label: 'RSI',
    params: [{ key: 'period', label: '周期', min: 2, max: 100, step: 1 }],
    defaults: { period: 14 }
  },
  {
    id: 'kdj',
    label: 'KDJ',
    params: [
      { key: 'n', label: 'N', min: 2, max: 100, step: 1 },
      { key: 'kPeriod', label: 'K', min: 1, max: 50, step: 1 },
      { key: 'dPeriod', label: 'D', min: 1, max: 50, step: 1 }
    ],
    defaults: { n: 9, kPeriod: 3, dPeriod: 3 }
  },
  {
    id: 'cci',
    label: 'CCI',
    params: [{ key: 'period', label: '周期', min: 2, max: 200, step: 1 }],
    defaults: { period: 14 }
  },
  {
    id: 'atr',
    label: 'ATR',
    params: [{ key: 'period', label: '周期', min: 2, max: 200, step: 1 }],
    defaults: { period: 14 }
  },
  { id: 'obv', label: 'OBV', params: [], defaults: {} }
]

/** 副图最多能同时开几个（再多每块就矮得看不清了） */
export const MAX_SUB_PANES = 4

// ------------------------------------------------------------
// 颜色
// ------------------------------------------------------------

/**
 * 可单独配色的「线槽位」。
 *
 * 多线指标（MA 三条、布林三轨、MACD 两线、KDJ 三线）必须一条一条配，
 * 只给一个颜色的话几条线会同色，等于看不出哪条是哪条。
 * slot 要和参数键 / 线的语义绑定，不能按下标走 —— 否则改个周期颜色就串位了。
 */
export interface ColorSlot {
  /** 稳定键（存盘用，别随便改） */
  slot: string
  label: string
  /** 默认色 */
  color: string
}

const COLOR_SLOTS: Record<IndicatorId, ColorSlot[]> = {
  ema: [
    { slot: 'p1', label: '周期1', color: EMA_COLORS[0] },
    { slot: 'p2', label: '周期2', color: EMA_COLORS[1] },
    { slot: 'p3', label: '周期3', color: EMA_COLORS[2] }
  ],
  boll: [
    { slot: 'up', label: '上轨', color: '#94a3b8' },
    { slot: 'mid', label: '中轨', color: '#64748b' },
    { slot: 'low', label: '下轨', color: '#94a3b8' }
  ],
  // 成交量是逐根按涨跌上色的，颜色归「设置 → 图表主题」管，指标里不给单独改
  vol: [],
  macd: [
    { slot: 'dif', label: 'DIF', color: '#38bdf8' },
    { slot: 'dea', label: 'DEA', color: '#f59e0b' }
  ],
  rsi: [{ slot: 'main', label: '线', color: '#c084fc' }],
  kdj: [
    { slot: 'k', label: 'K', color: '#f59e0b' },
    { slot: 'd', label: 'D', color: '#38bdf8' },
    { slot: 'j', label: 'J', color: '#f472b6' }
  ],
  cci: [{ slot: 'main', label: '线', color: '#22d3ee' }],
  atr: [{ slot: 'main', label: '线', color: '#fb923c' }],
  obv: [{ slot: 'main', label: '线', color: '#a3e635' }]
}

/** 这个指标能单独配几处颜色（空数组 = 颜色由主题控制） */
export function indicatorColorSlots(id: IndicatorId): ColorSlot[] {
  return COLOR_SLOTS[id] ?? []
}

/** 合法颜色：只认 #rgb / #rrggbb，别的（rgba、颜色名）一律当脏数据丢掉 */
export function isHexColor(v: unknown): v is string {
  return typeof v === 'string' && /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(v)
}

/** 把实例上的自定义色补成一份完整的「槽位 → 颜色」映射 */
export function resolveColors(
  id: IndicatorId,
  custom?: Record<string, string> | null
): Record<string, string> {
  const out: Record<string, string> = {}
  for (const s of indicatorColorSlots(id)) {
    const v = custom?.[s.slot]
    out[s.slot] = isHexColor(v) ? v : s.color
  }
  return out
}

/** 图例色条用的代表色：取第一条线的实际颜色 */
export function instancePrimaryColor(inst: IndicatorInstance): string {
  const slots = indicatorColorSlots(inst.id)
  if (slots.length === 0) return INDICATOR_COLORS[inst.id] ?? '#94a3b8'
  return resolveColors(inst.id, inst.colors)[slots[0].slot]
}

function findDef(id: IndicatorId): IndicatorDef<IndicatorId> {
  const found =
    (OVERLAYS.find((o) => o.id === id) as IndicatorDef<IndicatorId> | undefined) ??
    (SUB_PANES.find((s) => s.id === id) as IndicatorDef<IndicatorId> | undefined)
  return found ?? { id, label: id, params: [], defaults: {} }
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v
}

/** 把存盘里可能残缺 / 越界的参数补成一份完整可用的参数 */
export function resolveParams(
  id: IndicatorId,
  all?: IndicatorParams | null
): Record<string, number> {
  const def = findDef(id)
  const out: Record<string, number> = { ...def.defaults }
  const raw = all?.[id]
  if (raw) {
    for (const f of def.params) {
      const v = raw[f.key]
      if (typeof v === 'number' && Number.isFinite(v)) out[f.key] = clamp(v, f.min, f.max)
    }
  }
  return out
}

/** 新建一个指标实例（参数用该指标的默认值） */
export function makeInstance(id: IndicatorId, params?: Record<string, number> | null): IndicatorInstance {
  return { uid: createInstanceUid(), id, params: params ?? resolveParams(id) }
}

// ------------------------------------------------------------
// 指标实例的增删改操作（主图 / 分屏副图 / 浮窗共用）
//
// 纯函数：只变换传入的 list，返回新数组；不碰模块级变量、不读 store、
// 不写 localStorage。各窗传自己的 list，因此天然互不影响。
// 共享的是「怎么改一条指标」的算法，不是「改哪份数据 / 存到哪里」。
// ------------------------------------------------------------

export type IndicatorOp =
  | { op: 'add'; id: IndicatorId }
  | { op: 'remove'; uid: string }
  | { op: 'clear' }
  | { op: 'params'; uid: string; key: string; value: number }
  | { op: 'color'; uid: string; slot: string; color: string }
  | { op: 'reset'; uid: string }
  | { op: 'hidden'; uid: string; hidden: boolean }

/**
 * 对一份指标 list 施加一次操作，返回新 list 与是否成功。
 * ok:false 只发生在 sub 类指标已达 MAX_SUB_PANES 上限时（不改动原 list）。
 */
export function applyIndicatorOp(
  list: IndicatorInstance[],
  cmd: IndicatorOp,
  kind: IndicatorKind
): { list: IndicatorInstance[]; ok: boolean } {
  switch (cmd.op) {
    case 'add':
      if (kind === 'sub' && list.length >= MAX_SUB_PANES) return { list, ok: false }
      return { list: [...list, makeInstance(cmd.id)], ok: true }
    case 'remove':
      return { list: list.filter((x) => x.uid !== cmd.uid), ok: true }
    case 'clear':
      return { list: [], ok: true }
    case 'params':
      return {
        list: list.map((x) =>
          x.uid === cmd.uid ? { ...x, params: { ...x.params, [cmd.key]: cmd.value } } : x
        ),
        ok: true
      }
    case 'color':
      return {
        list: list.map((x) =>
          x.uid === cmd.uid ? { ...x, colors: { ...(x.colors ?? {}), [cmd.slot]: cmd.color } } : x
        ),
        ok: true
      }
    case 'reset':
      // 参数按 id 取默认，colors 整体清掉（不是逐 slot 还原）
      return {
        list: list.map((x) =>
          x.uid === cmd.uid ? { ...x, params: resolveParams(x.id), colors: undefined } : x
        ),
        ok: true
      }
    case 'hidden':
      return {
        list: list.map((x) => {
          if (x.uid !== cmd.uid) return x
          if (cmd.hidden) return { ...x, hidden: true }
          const next = { ...x }
          delete next.hidden // 删除字段而非置 false，隐藏实例仍留在 list 里
          return next
        }),
        ok: true
      }
  }
}

/** 指标在菜单 / 图例里的原始名字（不带参数） */
export function indicatorLabel(id: IndicatorId): string {
  return findDef(id).label
}

/** 该指标支持调哪些参数 */
export function indicatorFields(id: IndicatorId): ParamField[] {
  return findDef(id).params
}

/** 图例色块 / 菜单色条用的代表色 */
export const INDICATOR_COLORS: Record<IndicatorId, string> = {
  ema: EMA_COLORS[0],
  boll: '#94a3b8',
  vol: '#64748b',
  macd: '#38bdf8',
  rsi: '#c084fc',
  kdj: '#f472b6',
  cci: '#22d3ee',
  atr: '#fb923c',
  obv: '#a3e635'
}

/** 图例 / 菜单里显示的名字，带上当前参数：EMA(12,26) / BOLL(20,2) / RSI(14) */export function indicatorTitle(
  id: IndicatorId,
  params?: Record<string, number> | null
): string {
  const def = findDef(id)
  const p = params ?? resolveParams(id)
  const vals = def.params
    .filter((f) => !(f.zeroOff && !p[f.key]))
    .map((f) => String(Number.isInteger(f.step) ? Math.round(p[f.key] ?? 0) : p[f.key] ?? 0))
  const base = def.label.split(' ')[0]
  return vals.length > 0 ? `${base}(${vals.join(',')})` : def.label
}

// ------------------------------------------------------------
// 渲染数据
// ------------------------------------------------------------

export interface OverlayLine {
  key: string
  /** 对应的颜色槽位（十字线读数按它取色/取当前值） */
  slot: string
  color: string
  values: Series
}

/** 主图叠加要画的线 */
export function overlayLines(
  id: OverlayId,
  bars: Bar[],
  params?: Record<string, number> | null,
  colors?: Record<string, string> | null
): OverlayLine[] {
  const p = params ?? resolveParams(id)
  const c = resolveColors(id, colors)
  if (id === 'ema') {
    const out: OverlayLine[] = []
    const periods = [p.p1, p.p2, p.p3]
    // 同一指标内若多个槽位配了相同周期：只保留先出现的那条（p1 优先），
    // 重复周期不计算、不显示。否则 key 撞车会让两线被当成一条，
    // 增量阶段还会共用同一数组递推两次导致数值偏移。
    const seen = new Set<number>()
    periods.forEach((period, i) => {
      if (!period || period < 1) return
      const rounded = Math.round(period)
      if (seen.has(rounded)) return
      seen.add(rounded)
      const slot = `p${i + 1}`
      out.push({
        key: `ema_${rounded}`,
        slot,
        color: c[slot] ?? EMA_COLORS[i % EMA_COLORS.length],
        values: ema(bars, rounded)
      })
    })
    return out
  }
  const { upper, middle, lower } = boll(bars, Math.round(p.period ?? 20), p.mult ?? 2)
  return [
    { key: 'boll_up', slot: 'up', color: c.up, values: upper },
    { key: 'boll_mid', slot: 'mid', color: c.mid, values: middle },
    { key: 'boll_low', slot: 'low', color: c.low, values: lower }
  ]
}

export interface SubPaneSeries {
  key: string
  /** 对应的颜色槽位 / 读数标签（hist 用 hist、单线用 main） */
  slot: string
  type: 'line' | 'hist'
  values: Series
  color?: string
  /** hist 专用：逐根颜色（长度与 values 一致，空串表示跟默认色） */
  colors?: string[]
  lineWidth?: 1 | 2
}

export interface SubPaneGuide {
  value: number
  /** 不填用默认灰 */
  color?: string
}

export interface SubPaneView {
  id: SubPaneId
  title: string
  series: SubPaneSeries[]
  /** 参考线（RSI 70/30、CCI ±100 之类） */
  guides: SubPaneGuide[]
  /** 数值轴格式 */
  format: 'volume' | 'price' | 'plain'
}

function alpha(hex: string, a: number): string {
  const h = hex.replace('#', '')
  const full =
    h.length === 3
      ? h
          .split('')
          .map((c) => c + c)
          .join('')
      : h
  const r = parseInt(full.slice(0, 2), 16)
  const g = parseInt(full.slice(2, 4), 16)
  const b = parseInt(full.slice(4, 6), 16)
  return `rgba(${r}, ${g}, ${b}, ${a})`
}

/** 副图要画的内容（多选时每个指标各占一个 pane） */
export function subPaneView(
  id: SubPaneId,
  bars: Bar[],
  params: Record<string, number> | null,
  theme: { upColor: string; downColor: string },
  colors?: Record<string, string> | null,
  /** perf：一次计算同时产出增量种子状态，省掉调用方为拿 state 再算一遍 macd/rsi */
  stateOut?: {
    rsiState?: { avgGain: number; avgLoss: number }
    macdState?: { emaFast: number; emaSlow: number; dea: number; seen: number }
  }
): SubPaneView {
  const p = params ?? resolveParams(id)
  const title = indicatorTitle(id, p)
  const c = resolveColors(id, colors)

  if (id === 'vol') {
    return {
      id,
      title,
      guides: [],
      format: 'volume',
      series: [
        {
          key: 'vol',
          slot: 'vol',
          type: 'hist',
          values: bars.map((b) => b.volume),
          colors: bars.map((b) =>
            b.close >= b.open ? alpha(theme.upColor, 0.55) : alpha(theme.downColor, 0.55)
          )
        }
      ]
    }
  }

  if (id === 'macd') {
    const fast = Math.max(1, Math.round(p.fast ?? 12))
    const slow = Math.max(2, Math.round(p.slow ?? 26))
    const sig = Math.max(1, Math.round(p.signal ?? 9))
    const { dif, dea, hist } = macd(bars, fast, slow, sig, stateOut?.macdState)
    return {
      id,
      title,
      format: 'plain',
      guides: [{ value: 0, color: 'rgba(255,255,255,0.18)' }],
      series: [
        {
          key: 'macd_hist',
          slot: 'hist',
          type: 'hist',
          values: hist,
          colors: hist.map((v) =>
            v == null ? '' : v >= 0 ? alpha(theme.upColor, 0.65) : alpha(theme.downColor, 0.65)
          )
        },
        { key: 'macd_dif', slot: 'dif', type: 'line', values: dif, color: c.dif },
        { key: 'macd_dea', slot: 'dea', type: 'line', values: dea, color: c.dea }
      ]
    }
  }

  if (id === 'rsi') {
    return {
      id,
      title,
      format: 'plain',
      guides: [
        { value: 70, color: 'rgba(239,68,68,0.35)' },
        { value: 30, color: 'rgba(34,197,94,0.35)' }
      ],
      series: [
        {
          key: 'rsi',
          slot: 'main',
          type: 'line',
          values: rsi(bars, Math.round(p.period ?? 14), stateOut?.rsiState),
          color: c.main
        }
      ]
    }
  }

  if (id === 'kdj') {
    const { k, d, j } = kdj(
      bars,
      Math.round(p.n ?? 9),
      Math.round(p.kPeriod ?? 3),
      Math.round(p.dPeriod ?? 3)
    )
    return {
      id,
      title,
      format: 'plain',
      guides: [
        { value: 80, color: 'rgba(239,68,68,0.28)' },
        { value: 20, color: 'rgba(34,197,94,0.28)' }
      ],
      series: [
        { key: 'kdj_k', slot: 'k', type: 'line', values: k, color: c.k },
        { key: 'kdj_d', slot: 'd', type: 'line', values: d, color: c.d },
        { key: 'kdj_j', slot: 'j', type: 'line', values: j, color: c.j }
      ]
    }
  }

  if (id === 'cci') {
    return {
      id,
      title,
      format: 'plain',
      guides: [
        { value: 100, color: 'rgba(239,68,68,0.32)' },
        { value: -100, color: 'rgba(34,197,94,0.32)' },
        { value: 0, color: 'rgba(255,255,255,0.14)' }
      ],
      series: [
        {
          key: 'cci',
          slot: 'main',
          type: 'line',
          values: cci(bars, Math.round(p.period ?? 14)),
          color: c.main
        }
      ]
    }
  }

  if (id === 'atr') {
    return {
      id,
      title,
      format: 'price',
      guides: [],
      series: [
        {
          key: 'atr',
          slot: 'main',
          type: 'line',
          values: atr(bars, Math.round(p.period ?? 14)),
          color: c.main
        }
      ]
    }
  }

  return {
    id: 'obv',
    title,
    format: 'volume',
    guides: [],
    series: [{ key: 'obv', slot: 'main', type: 'line', values: obv(bars), color: c.main }]
  }
}

// ------------------------------------------------------------
// bug15②：指标尾部增量计算（精确，不做数值近似）
//
// 所有指标都是因果序列（values[i] 只依赖 bars[0..i]）：bars 前缀不变时，
// values[0..from-2] 精确不变可原地复用，只需重算 [from, len)。
// from = prev.barsLen - 1（上一份缓存的最后一根——它当时可能是未收盘桶，
// 现在已收盘，自身值也要重算）。
//
// 状态恢复策略：
//   · sma/boll/cci/vol：窗口函数，逐下标按窗口重算，无需状态；
//   · ema/atr/obv/kdj：递推状态可从上一份输出恢复（稳态时 out[i] 即状态）；
//   · macd/rsi：状态无法仅凭输出恢复（macd 是两条 EMA 链、rsi 是
//     avgGain/avgLoss 二元状态），由调用方经 prev.macdState / prev.rsiState
//     携带（全量路径经 macd/rsi 的 stateOut 参数写入缓存）。
// 任何种子无效（暖机期 / 缓存缺失 / 参数指纹不一致）→ 返回 null，调用方回落全量。
// ------------------------------------------------------------

export interface IndicatorTailPrev {
  /** 缓存对应的 bars 长度 */
  barsLen: number
  /** 上一份输出的各线 values（本模块会原地补写/追加尾部） */
  valuesByKey: Record<string, Series>
  /** hist 类逐根颜色数组（vol / macd），随 values 一起补写 */
  colorsByKey?: Record<string, string[] | undefined>
  rsiState?: { avgGain: number; avgLoss: number } | null
  macdState?: { emaFast: number; emaSlow: number; dea: number; seen: number } | null
}

export interface IndicatorTailResult {
  rsiState: { avgGain: number; avgLoss: number } | null
  macdState: { emaFast: number; emaSlow: number; dea: number; seen: number } | null
}

function extendSeries(values: Series, len: number): Series {
  while (values.length < len) values.push(null)
  return values
}

/** 窗口函数：单下标的 SMA（O(period)，尾部只有 1~2 个点，代价可忽略） */
function smaAt(bars: Bar[], i: number, period: number): number | null {
  if (period <= 0 || i < period - 1) return null
  let sum = 0
  for (let x = i - period + 1; x <= i; x++) sum += bars[x].close
  return sum / period
}

/** 主图叠加（EMA / BOLL）尾部增量；无法安全增量时返回 null */
export function overlayLinesTail(
  id: 'ema' | 'boll',
  bars: Bar[],
  params?: Record<string, number> | null,
  colors?: Record<string, string> | null,
  prev?: IndicatorTailPrev | null
): OverlayLine[] | null {
  if (!prev || prev.barsLen < 1) return null
  const from = prev.barsLen - 1
  const len = bars.length
  if (from < 1 || len <= from) return null
  const p = params ?? resolveParams(id)
  const c = resolveColors(id, colors)

  if (id === 'ema') {
    const out: OverlayLine[] = []
    let invalid = false
    const periods = [p.p1, p.p2, p.p3]
    // 与全量 overlayLines 同规则：相同周期只保留先出现的槽位，
    // 避免两条线共用同一 values 数组被递推两次。
    const seen = new Set<number>()
    periods.forEach((period0, idx) => {
      if (invalid) return
      if (!period0 || period0 < 1) return
      const period = Math.round(period0)
      if (seen.has(period)) return
      seen.add(period)
      const key = `ema_${period}`
      const values = prev.valuesByKey[key]
      const seedIdx = from - 1
      if (!values || values.length < from || seedIdx < period - 1 || values[seedIdx] == null) {
        invalid = true
        return
      }
      const k = 2 / (period + 1)
      let prevEma = values[seedIdx] as number
      extendSeries(values, len)
      for (let i = from; i < len; i++) {
        prevEma = bars[i].close * k + prevEma * (1 - k)
        values[i] = prevEma
      }
      const slot = `p${idx + 1}`
      out.push({
        key,
        slot,
        color: c[slot] ?? EMA_COLORS[idx % EMA_COLORS.length],
        values
      })
    })
    if (invalid) return null
    return out
  }

  // boll：窗口函数逐下标重算（middle = SMA(close)，上下轨 = middle ± mult·σ）
  const period = Math.round(p.period ?? 20)
  const mult = p.mult ?? 2
  const up = prev.valuesByKey['boll_up']
  const mid = prev.valuesByKey['boll_mid']
  const low = prev.valuesByKey['boll_low']
  if (!up || !mid || !low || up.length < from || mid.length < from || low.length < from) return null
  extendSeries(up, len)
  extendSeries(mid, len)
  extendSeries(low, len)
  for (let i = from; i < len; i++) {
    const m = smaAt(bars, i, period)
    if (m == null) {
      mid[i] = null
      up[i] = null
      low[i] = null
      continue
    }
    let sum = 0
    for (let x = i - period + 1; x <= i; x++) {
      const d = bars[x].close - m
      sum += d * d
    }
    const sd = Math.sqrt(sum / period)
    mid[i] = m
    up[i] = m + mult * sd
    low[i] = m - mult * sd
  }
  return [
    { key: 'boll_up', slot: 'up', color: c.up, values: up },
    { key: 'boll_mid', slot: 'mid', color: c.mid, values: mid },
    { key: 'boll_low', slot: 'low', color: c.low, values: low }
  ]
}

/** 副图（vol/macd/rsi/kdj/cci/atr/obv）尾部增量；无法安全增量时返回 null */
export function subPaneViewTail(
  id: SubPaneId,
  bars: Bar[],
  params: Record<string, number> | null,
  theme: { upColor: string; downColor: string },
  colors?: Record<string, string> | null,
  prev?: IndicatorTailPrev | null
): (SubPaneView & IndicatorTailResult) | null {
  if (!prev || prev.barsLen < 1) return null
  const from = prev.barsLen - 1
  const len = bars.length
  if (from < 1 || len <= from) return null
  const p = params ?? resolveParams(id)
  const title = indicatorTitle(id, p)
  const c = resolveColors(id, colors)

  if (id === 'vol') {
    const values = prev.valuesByKey['vol']
    const colorsArr = prev.colorsByKey?.['vol']
    if (!values || !colorsArr || values.length < from) return null
    extendSeries(values, len)
    while (colorsArr.length < len) colorsArr.push('')
    for (let i = from; i < len; i++) {
      values[i] = bars[i].volume
      colorsArr[i] = bars[i].close >= bars[i].open ? alpha(theme.upColor, 0.55) : alpha(theme.downColor, 0.55)
    }
    return {
      id,
      title,
      guides: [],
      format: 'volume',
      series: [{ key: 'vol', slot: 'vol', type: 'hist', values, colors: colorsArr }],
      rsiState: prev.rsiState ?? null,
      macdState: prev.macdState ?? null
    }
  }

  if (id === 'macd') {
    const fast = Math.max(1, Math.round(p.fast ?? 12))
    const slow = Math.max(2, Math.round(p.slow ?? 26))
    const sig = Math.max(1, Math.round(p.signal ?? 9))
    const st = prev.macdState
    const hist = prev.valuesByKey['macd_hist']
    const dif = prev.valuesByKey['macd_dif']
    const dea = prev.valuesByKey['macd_dea']
    const histColors = prev.colorsByKey?.['macd_hist']
    if (!st || !hist || !dif || !dea || !histColors || dif.length < from) return null
    const firstDif = Math.max(fast, slow) - 1
    // 种子一致性：seen 必须正好对应 from-1（参数没变过）；dea 稳态（seen ≥ sig）
    if (st.seen !== from - firstDif || st.seen < sig) return null
    extendSeries(dif, len)
    extendSeries(dea, len)
    extendSeries(hist, len)
    while (histColors.length < len) histColors.push('')
    const kF = 2 / (fast + 1)
    const kS = 2 / (slow + 1)
    const kSig = 2 / (sig + 1)
    let emaF = st.emaFast
    let emaS = st.emaSlow
    let prevDea = st.dea
    let seen = st.seen
    for (let i = from; i < len; i++) {
      const close = bars[i].close
      emaF = close * kF + emaF * (1 - kF)
      emaS = close * kS + emaS * (1 - kS)
      const d = emaF - emaS
      dif[i] = d
      seen += 1
      prevDea = d * kSig + prevDea * (1 - kSig)
      if (seen >= sig) {
        dea[i] = prevDea
        hist[i] = (d - prevDea) * 2
        histColors[i] = d - prevDea >= 0 ? alpha(theme.upColor, 0.65) : alpha(theme.downColor, 0.65)
      } else {
        dea[i] = null
        hist[i] = null
        histColors[i] = ''
      }
    }
    return {
      id,
      title,
      format: 'plain',
      guides: [{ value: 0, color: 'rgba(255,255,255,0.18)' }],
      series: [
        {
          key: 'macd_hist',
          slot: 'hist',
          type: 'hist',
          values: hist,
          colors: histColors
        },
        { key: 'macd_dif', slot: 'dif', type: 'line', values: dif, color: c.dif },
        { key: 'macd_dea', slot: 'dea', type: 'line', values: dea, color: c.dea }
      ],
      rsiState: prev.rsiState ?? null,
      macdState: { emaFast: emaF, emaSlow: emaS, dea: prevDea, seen }
    }
  }

  if (id === 'rsi') {
    const period = Math.max(1, Math.round(p.period ?? 14))
    const st = prev.rsiState
    const values = prev.valuesByKey['rsi']
    if (!st || !values || values.length < from) return null
    // 种子下标 from-1 必须 ≥ period（首个非空 RSI），否则状态无效
    if (from - 1 < period) return null
    extendSeries(values, len)
    let avgGain = st.avgGain
    let avgLoss = st.avgLoss
    for (let i = from; i < len; i++) {
      const diff = bars[i].close - bars[i - 1].close
      const g = diff > 0 ? diff : 0
      const l = diff < 0 ? -diff : 0
      avgGain = (avgGain * (period - 1) + g) / period
      avgLoss = (avgLoss * (period - 1) + l) / period
      values[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss)
    }
    return {
      id,
      title,
      format: 'plain',
      guides: [
        { value: 70, color: 'rgba(239,68,68,0.35)' },
        { value: 30, color: 'rgba(34,197,94,0.35)' }
      ],
      series: [{ key: 'rsi', slot: 'main', type: 'line', values, color: c.main }],
      rsiState: { avgGain, avgLoss },
      macdState: prev.macdState ?? null
    }
  }

  if (id === 'kdj') {
    const n = Math.max(1, Math.round(p.n ?? 9))
    const kP = Math.max(1, Math.round(p.kPeriod ?? 3))
    const dP = Math.max(1, Math.round(p.dPeriod ?? 3))
    const k = prev.valuesByKey['kdj_k']
    const d = prev.valuesByKey['kdj_d']
    const j = prev.valuesByKey['kdj_j']
    if (!k || !d || !j || k.length < from || d.length < from) return null
    const seedIdx = from - 1
    if (k[seedIdx] == null || d[seedIdx] == null) return null
    let prevK = k[seedIdx] as number
    let prevD = d[seedIdx] as number
    extendSeries(k, len)
    extendSeries(d, len)
    extendSeries(j, len)
    for (let i = from; i < len; i++) {
      let hh = -Infinity
      let ll = Infinity
      for (let x = i - n + 1; x <= i; x++) {
        if (bars[x].high > hh) hh = bars[x].high
        if (bars[x].low < ll) ll = bars[x].low
      }
      const rsv = hh === ll ? 50 : ((bars[i].close - ll) / (hh - ll)) * 100
      prevK = ((kP - 1) * prevK + rsv) / kP
      prevD = ((dP - 1) * prevD + prevK) / dP
      k[i] = prevK
      d[i] = prevD
      j[i] = 3 * prevK - 2 * prevD
    }
    return {
      id,
      title,
      format: 'plain',
      guides: [
        { value: 80, color: 'rgba(239,68,68,0.28)' },
        { value: 20, color: 'rgba(34,197,94,0.28)' }
      ],
      series: [
        { key: 'kdj_k', slot: 'k', type: 'line', values: k, color: c.k },
        { key: 'kdj_d', slot: 'd', type: 'line', values: d, color: c.d },
        { key: 'kdj_j', slot: 'j', type: 'line', values: j, color: c.j }
      ],
      rsiState: prev.rsiState ?? null,
      macdState: prev.macdState ?? null
    }
  }

  if (id === 'cci') {
    const period = Math.max(1, Math.round(p.period ?? 14))
    const values = prev.valuesByKey['cci']
    if (!values || values.length < from) return null
    extendSeries(values, len)
    for (let i = from; i < len; i++) {
      if (i < period - 1) {
        values[i] = null
        continue
      }
      let sum = 0
      for (let x = i - period + 1; x <= i; x++) sum += tp(bars[x])
      const ma = sum / period
      let dev = 0
      for (let x = i - period + 1; x <= i; x++) dev += Math.abs(tp(bars[x]) - ma)
      const md = dev / period
      values[i] = md === 0 ? 0 : (tp(bars[i]) - ma) / (0.015 * md)
    }
    return {
      id,
      title,
      format: 'plain',
      guides: [
        { value: 100, color: 'rgba(239,68,68,0.32)' },
        { value: -100, color: 'rgba(34,197,94,0.32)' },
        { value: 0, color: 'rgba(255,255,255,0.14)' }
      ],
      series: [{ key: 'cci', slot: 'main', type: 'line', values, color: c.main }],
      rsiState: prev.rsiState ?? null,
      macdState: prev.macdState ?? null
    }
  }

  if (id === 'atr') {
    const period = Math.max(1, Math.round(p.period ?? 14))
    const values = prev.valuesByKey['atr']
    if (!values || values.length < from) return null
    const seedIdx = from - 1
    if (seedIdx < period - 1 || values[seedIdx] == null) return null
    extendSeries(values, len)
    let prevAtr = values[seedIdx] as number
    for (let i = from; i < len; i++) {
      const pc = bars[i - 1].close
      const tr = Math.max(
        bars[i].high - bars[i].low,
        Math.abs(bars[i].high - pc),
        Math.abs(bars[i].low - pc)
      )
      prevAtr = (prevAtr * (period - 1) + tr) / period
      values[i] = prevAtr
    }
    return {
      id,
      title,
      format: 'price',
      guides: [],
      series: [{ key: 'atr', slot: 'main', type: 'line', values, color: c.main }],
      rsiState: prev.rsiState ?? null,
      macdState: prev.macdState ?? null
    }
  }

  // obv
  const values = prev.valuesByKey['obv']
  if (!values || values.length < from) return null
  const seedIdx = from - 1
  if (values[seedIdx] == null) return null
  extendSeries(values, len)
  let acc = values[seedIdx] as number
  for (let i = from; i < len; i++) {
    if (bars[i].close > bars[i - 1].close) acc += bars[i].volume
    else if (bars[i].close < bars[i - 1].close) acc -= bars[i].volume
    values[i] = acc
  }
  return {
    id: 'obv',
    title,
    format: 'volume',
    guides: [],
    series: [{ key: 'obv', slot: 'main', type: 'line', values, color: c.main }],
    rsiState: prev.rsiState ?? null,
    macdState: prev.macdState ?? null
  }
}
