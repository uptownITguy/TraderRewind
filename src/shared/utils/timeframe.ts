// ============================================================
// TraderRewind — 周期定义与 K 线聚合
// 统一以 1 分钟数据为源，向上聚合出更大周期，保证各周期口径一致
// 支持标准周期 + 自定义分钟周期（C{n}）
// ============================================================

export interface Bar {
  time: number
  open: number
  high: number
  low: number
  close: number
  volume: number
}

export interface TimeframeOption {
  /** 周期标识，如 M5 / D1 / C7 */
  id: string
  /** 工具栏展示的短代码 */
  code: string
  /** 可读名称 */
  name: string
  /** 周期秒数；日历类周期（W1/MN1/Q1/Y1）为 0 */
  seconds: number
}

/**
 * IPC 传回的 Float64 缓冲 → K 线数组（每根 6 个字段）。
 *
 * 训练回放和交易截图读的是同一种缓冲，放在共享层避免各写一份。
 */
export function bufferToBars(buffer: ArrayBuffer, count: number): Bar[] {
  const view = new Float64Array(buffer)
  const bars: Bar[] = new Array(count)
  for (let i = 0; i < count; i++) {
    const o = i * 6
    bars[i] = {
      time: view[o],
      open: view[o + 1],
      high: view[o + 2],
      low: view[o + 3],
      close: view[o + 4],
      volume: view[o + 5]
    }
  }
  return bars
}

export const BASE_TIMEFRAMES: TimeframeOption[] = [
  { id: 'M1', code: 'M1', name: '1 分钟', seconds: 60 },
  { id: 'M5', code: 'M5', name: '5 分钟', seconds: 300 },
  { id: 'M15', code: 'M15', name: '15 分钟', seconds: 900 },
  { id: 'M30', code: 'M30', name: '30 分钟', seconds: 1800 },
  { id: 'H1', code: 'H1', name: '1 小时', seconds: 3600 },
  { id: 'H4', code: 'H4', name: '4 小时', seconds: 14400 },
  { id: 'D1', code: 'D1', name: '日线', seconds: 86400 },
  { id: 'W1', code: 'W1', name: '周线', seconds: 0 },
  { id: 'MN1', code: 'MN1', name: '月线', seconds: 0 },
  { id: 'Q1', code: 'Q1', name: '季线', seconds: 0 },
  { id: 'Y1', code: 'Y1', name: '年线', seconds: 0 }
]

/** 工具栏默认显示的周期 */
export const DEFAULT_TOOLBAR_TIMEFRAMES = ['M1', 'M5', 'M15', 'H1', 'H4', 'D1']

const BASE_MAP = new Map(BASE_TIMEFRAMES.map((t) => [t.id, t]))

/** 自定义周期：C7 表示 7 分钟（上限一周 = C10080） */
const CUSTOM_RE = /^C(\d{1,5})$/

/** 是否为合法周期标识 */
export function isChartTimeframe(id: unknown): id is string {
  if (typeof id !== 'string') return false
  if (BASE_MAP.has(id)) return true
  const m = CUSTOM_RE.exec(id)
  return m != null && Number(m[1]) > 0
}

/** 周期的秒数；非法返回 0 */
export function timeframeSeconds(id: string): number {
  const base = BASE_MAP.get(id)
  if (base) return base.seconds
  const m = CUSTOM_RE.exec(id)
  if (m) return Number(m[1]) * 60
  return 0
}

/**
 * 自定义周期的展示单位，按「从大到小」排列
 * 取第一个能整除用户输入的分钟数的单位，除不尽就退回分钟
 */
const CUSTOM_UNITS: ReadonlyArray<{ minutes: number; code: string; name: string }> = [
  { minutes: 10080, code: 'W', name: '周' },
  { minutes: 1440, code: 'D', name: '天' },
  { minutes: 60, code: 'H', name: '小时' },
  { minutes: 1, code: 'M', name: '分钟' }
]

/**
 * 把自定义分钟数换算成展示标签：单位大写字母在前的短代码 + 可读名称。
 * 规则（优先大单位，且必须整除）：
 *   10080 → W1（1 周）、1440 → D1（1 天）、2880 → D2（2 天）
 *   120 → H2（2 小时）、90 → M90（除不尽 60，退回分钟）、7 → M7
 */
export function customTimeframeLabel(minutes: number): { code: string; name: string } {
  const n = Math.floor(minutes)
  if (!Number.isFinite(n) || n <= 0) return { code: '', name: '' }
  for (const u of CUSTOM_UNITS) {
    if (n % u.minutes === 0) {
      const count = n / u.minutes
      return { code: `${u.code}${count}`, name: `${count} ${u.name}` }
    }
  }
  return { code: `M${n}`, name: `${n} 分钟` }
}

/** 周期的展示代码 */
export function timeframeCode(id: string): string {
  const base = BASE_MAP.get(id)
  if (base) return base.code
  const m = CUSTOM_RE.exec(id)
  if (m) return customTimeframeLabel(Number(m[1])).code || id
  return id
}

/** 周期的可读名称 */
export function timeframeName(id: string): string {
  const base = BASE_MAP.get(id)
  if (base) return base.name
  const m = CUSTOM_RE.exec(id)
  if (m) return customTimeframeLabel(Number(m[1])).name || id
  return id
}

// ---------- 公历换算（避免逐条 new Date，30 万根也很快） ----------

function daysFromCivil(y: number, m: number, d: number): number {
  const yy = y - (m <= 2 ? 1 : 0)
  const era = Math.floor(yy / 400)
  const yoe = yy - era * 400
  const mp = m + (m > 2 ? -3 : 9)
  const doy = Math.floor((153 * mp + 2) / 5) + d - 1
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy
  return era * 146097 + doe - 719468
}

function civilFromDays(z: number): { y: number; m: number; d: number } {
  const zz = z + 719468
  const era = Math.floor(zz / 146097)
  const doe = zz - era * 146097
  const yoe = Math.floor(
    (doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365
  )
  const y = yoe + era * 400
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100))
  const mp = Math.floor((5 * doy + 2) / 153)
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1
  const m = mp + (mp < 10 ? 3 : -9)
  return { y: y + (m <= 2 ? 1 : 0), m, d }
}

/** 计算某时刻所属周期的起点（秒） */
export function bucketStart(timeSec: number, id: string): number {
  const secs = timeframeSeconds(id)
  if (secs > 0) {
    // 日内周期以 UTC 自然日为锚点，保证自定义间隔（如 7 分钟）不会跨日漂移
    if (secs < 86400) {
      const dayStart = Math.floor(timeSec / 86400) * 86400
      return dayStart + Math.floor((timeSec - dayStart) / secs) * secs
    }
    if (secs % 604800 === 0) {
      // 整周倍数（自定义 10080 分钟等）：与标准周线同口径，按周一起点对齐
      const day = Math.floor(timeSec / 86400)
      const dowMon = ((((day % 7) + 7) % 7) + 3) % 7
      const weeks = secs / 604800
      // 1970-01-05 是周一（day 4），以它为基准按整周分组
      const k = Math.floor((day - dowMon - 4) / (7 * weeks))
      return (4 + k * 7 * weeks) * 86400
    }
    return Math.floor(timeSec / secs) * secs
  }

  const days = Math.floor(timeSec / 86400)
  const { y, m } = civilFromDays(days)

  if (id === 'W1') {
    // 1970-01-01 是周四，+3 后使周一为 0
    const dowMon = ((((days % 7) + 7) % 7) + 3) % 7
    return (days - dowMon) * 86400
  }
  if (id === 'MN1') return daysFromCivil(y, m, 1) * 86400
  if (id === 'Q1') {
    const qStartMonth = Math.floor((m - 1) / 3) * 3 + 1
    return daysFromCivil(y, qStartMonth, 1) * 86400
  }
  return daysFromCivil(y, 1, 1) * 86400
}

/**
 * 回放单步秒数：从 `from` 走到目标周期当前这一根的结束分钟。
 *
 * 固定周期沿用 `timeframeSeconds`（V25 既有手感不变）；
 * W1/MN1/Q1/Y1 这类日历周期没有固定秒数，借用 `bucketStart` 探测下一根桶的起点，
 * 落到「桶起点 - 60s」——和 store 里 `bucketEndTime` 的口径完全一致。
 * 回放指令带 `tf` 时用本函数现算，不再把日历周期翻译成 0 秒退回主图整根。
 */
export function replayStepSeconds(from: number, tf: string): number {
  const sec = timeframeSeconds(tf)
  if (sec > 0) return sec
  const bucketEnd = (bucket: number): number => {
    for (const probe of [86400, 8 * 86400, 32 * 86400, 93 * 86400, 367 * 86400]) {
      const next = bucketStart(bucket + probe, tf)
      if (next > bucket) return next - 60
    }
    return bucket + 59 * 60
  }
  const bucket = bucketStart(from, tf)
  const end = bucketEnd(bucket)
  // 游标正好停在这一根末尾时，下一步要走到「下一根」的末尾，不能只走 60 秒
  if (from < end) return Math.max(60, end - from)
  const nextBucket = bucketStart(end + 60, tf)
  return Math.max(60, bucketEnd(nextBucket) - from)
}

/**
 * 目标周期「下一根开盘」= 当前桶起点 + 一个周期（也就是当前这根的真实收盘时刻）。
 *
 * 回放单步对齐用：无论游标此刻漂在桶内哪一分钟（比如 M15 的 :29 漂到 H1 桶里），
 * 按一下都落到该周期的真实整点边界，不再让裸 ±step 把分钟偏移一直带下去。
 * 固定周期按周期秒数；W1/MN1/Q1/Y1 这类日历周期探测下一桶起点。
 */
export function nextBarOpenTime(t: number, id: string): number {
  const bucket = bucketStart(t, id)
  const sec = timeframeSeconds(id)
  if (sec > 0) return bucket + sec
  for (const probe of [86400, 8 * 86400, 32 * 86400, 93 * 86400, 367 * 86400]) {
    const next = bucketStart(bucket + probe, id)
    if (next > bucket) return next
  }
  return bucket + 86400
}

/**
 * 目标周期「上一根开盘」= 游标所在桶的前一个桶起点。
 *
 * t-1 保证游标正好落在桶起点时也退到上一根，而不是原地不动；
 * 与 nextBarOpenTime 互为逆操作，回退同样吸附到真实边界。
 */
export function prevBarOpenTime(t: number, id: string): number {
  return bucketStart(t - 1, id)
}

// ---------- V4：缺口安全步进 + 已收盘闸门 + 周期层级判据 ----------

/** 周期秒数的近似排名：固定周期取真实秒数，日历周期取近似值（仅用于大小比较） */
function periodRank(id: string): number {
  const sec = timeframeSeconds(id)
  if (sec > 0) return sec
  switch (id) {
    case 'W1': return 604800
    case 'MN1': return 2592000
    case 'Q1': return 7776000
    case 'Y1': return 31536000
    default: return 0
  }
}

/**
 * 图表自身周期 T 是否大于当前回放步长 S（V4）。
 * T > S → 当前桶仍在吸收小周期数据 → 显示进行中；
 * T <= S → 每步闭合一根 → 只显示已收盘。
 * S 为 null 时由消费方回退为主图周期后再传入，这里保守返回 false。
 */
export function isPeriodLarger(T: string, S: string | null): boolean {
  if (!S || T === S) return false
  return periodRank(T) > periodRank(S)
}

/** 二分：bars 中第一根 time >= target 的下标；找不到返回 bars.length */
function lowerBoundTime(bars: Bar[], target: number): number {
  let lo = 0
  let hi = bars.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (bars[mid].time < target) lo = mid + 1
    else hi = mid
  }
  return lo
}

/** 从桶内已知一根 start 出发，返回该桶最后一根真实 M1 的 time */
function lastTimeInBucket(bars: Bar[], start: number, bucket: number, id: string): number {
  let last = start
  while (last + 1 < bars.length && bucketStart(bars[last + 1].time, id) === bucket) last++
  return bars[last].time
}

/**
 * 下一根真实 K 线的落点（方案 A：统一落到「桶末尾」，与 advance 配套）。
 *
 * 口径：落点 = 要揭示的那一根目标周期桶里「最后一根真实 M1」的时间。
 *   - 正常场景：名义下一桶有数据 → 落到它的末尾 M1（如 H1 08:00 桶 → 08:59）；
 *   - 缺口场景：名义桶是空桶（如 11-02 05:00）→ 自动跳到下一根真实桶，
 *     落点仍是那根真实桶的末尾 M1（如 11-04 07:00 桶 → 07:59）。
 *
 * 为什么统一到末尾而不是开盘：浮窗 T<=S 时用 closedRevealCut 只画已收盘桶，
 * 游标若停在桶开盘（08:00），闸门判定 08:00 桶未收盘、退回上一根 → 浮窗停滞一根；
 * 从缺口落点（07:59，本就是末尾）步进到桶开盘（08:00）只走 1 分钟，同样的停滞。
 * 落点恒为桶末尾后，闸门每个落点都判"当前桶已收盘"，浮窗与主窗每步严格 +1 根。
 */
export function nextRealBarOpen(rawBars: Bar[], from: number, tf: string): number {
  const nominal = nextBarOpenTime(from, tf)
  if (rawBars.length === 0) return nominal

  // 第一步：当前桶还没走完 → 先走完它（落到当前桶末尾 M1），不多跨一根。
  // 例：游标停在 H1 07:00 桶的 07:02，落到 07:59；从桶开盘进入时浮窗才刚好 +1 根。
  const fromBucket = bucketStart(from, tf)
  const fromFirst = lowerBoundTime(rawBars, fromBucket)
  if (fromFirst < rawBars.length && bucketStart(rawBars[fromFirst].time, tf) === fromBucket) {
    const bucketLast = lastTimeInBucket(rawBars, fromFirst, fromBucket, tf)
    if (from < bucketLast) return bucketLast
  }

  // 第二步：当前桶已走完（或落在空桶）→ 跳到下一根真实存在桶的末尾 M1。
  const nominalBucket = bucketStart(nominal, tf)
  const first = lowerBoundTime(rawBars, nominalBucket)
  // 数据末尾之后：沿用名义落点，外层 lastEnd clamp 会把它贴回最后一根
  if (first >= rawBars.length) return nominal
  const realBucket = bucketStart(rawBars[first].time, tf)
  return lastTimeInBucket(rawBars, first, realBucket, tf)
}

/**
 * 上一根真实 K 线的落点（方案 A，与 nextRealBarOpen 严格镜像）。
 * 落点 = 上一根真实存在的目标周期桶的最后一根 M1 时间（正常=上一桶末尾，缺口=上一真实桶末尾）。
 */
export function prevRealBarOpen(rawBars: Bar[], to: number, tf: string): number {
  const nominal = prevBarOpenTime(to, tf)
  if (rawBars.length === 0) return nominal
  const prevBucket = bucketStart(bucketStart(to, tf) - 1, tf)
  const first = lowerBoundTime(rawBars, prevBucket)
  // 上一桶有真实数据 → 落到它的末尾 M1（镜像 nextRealBarOpen）
  if (first < rawBars.length && bucketStart(rawBars[first].time, tf) === prevBucket) {
    return lastTimeInBucket(rawBars, first, prevBucket, tf)
  }
  // 上一桶是空桶（缺口）→ 退到上一根真实存在桶的末尾 M1
  const lastIdx = first - 1
  if (lastIdx < 0) return nominal
  const realBucket = bucketStart(rawBars[lastIdx].time, tf)
  return lastTimeInBucket(rawBars, lastIdx, realBucket, tf)
}

/**
 * V4：已收盘闸门。返回 <= revealTime 且"所在目标周期桶已收盘"的最后一根 M1 时间。
 * T <= S 时用它替代直接 indexAtTime，保证浮窗/副图只画已收盘 K 线。
 * 缺口桶（04:55 桶仅 04:55/04:56、下一根 11-04 07:02）视为已收盘。
 */
export function closedRevealCut(rawBars: Bar[], revealTime: number, T: string): number {
  if (rawBars.length === 0) return revealTime
  const i = indexAtTime(rawBars, revealTime)
  const t = rawBars[i].time
  const bucket = bucketStart(t, T)
  const next = rawBars[i + 1]
  if (!next) return t // 数据末尾 → 视为已收盘
  if (bucketStart(next.time, T) !== bucket) return t // 下一根进了新桶 → 已收盘（含缺口）
  // 同桶还有更晚的 M1：退回上一桶最后一根
  let j = i - 1
  while (j >= 0 && bucketStart(rawBars[j].time, T) === bucket) j--
  return j >= 0 ? rawBars[j].time : t
}

/**
 * 把 1 分钟 K 线聚合为目标周期
 * 入参需按时间升序
 */
export function aggregateBars(bars: Bar[], id: string): Bar[] {
  if (bars.length === 0) return []
  if (id === 'M1') return bars
  if (!isChartTimeframe(id)) return bars

  const out: Bar[] = []
  let cur: Bar | null = null

  for (let i = 0; i < bars.length; i++) {
    const b = bars[i]
    const bucket = bucketStart(b.time, id)

    if (!cur || cur.time !== bucket) {
      if (cur) out.push(cur)
      cur = {
        time: bucket,
        open: b.open,
        high: b.high,
        low: b.low,
        close: b.close,
        volume: b.volume
      }
      continue
    }

    if (b.high > cur.high) cur.high = b.high
    if (b.low < cur.low) cur.low = b.low
    cur.close = b.close
    cur.volume += b.volume
  }

  if (cur) out.push(cur)
  return out
}

/**
 * 某一根「还没走完」的 K 线。
 *
 * 回放停在 13:45、显示周期是 H1 时，13:00 那根 H1 只能算到 13:45 ——
 * 收盘价是 13:45 的价格，最高/最低也只统计已揭示的那几分钟。
 * 拿整根 H1（含 13:46–13:59）去画，等于把还没走到的行情提前摊在图上。
 *
 * @param raw     源数据（始终是 1 分钟 K 线，按时间升序）
 * @param id      显示周期
 * @param cutTime 已揭示到的时刻（含）= 最后一根已揭示的 1 分钟 K 线时间
 * @returns 截断后的 K 线；桶已经走完（或该周期没有「未完成」概念）时返回 null
 */
export function partialBucketBar(raw: Bar[], id: string, cutTime: number): Bar | null {
  if (raw.length === 0 || id === 'M1' || !isChartTimeframe(id)) return null
  const bucket = bucketStart(cutTime, id)

  // 二分找这个桶里的第一根原始 K 线
  let lo = 0
  let hi = raw.length - 1
  let first = -1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (raw[mid].time >= bucket) {
      first = mid
      hi = mid - 1
    } else {
      lo = mid + 1
    }
  }
  if (first < 0 || bucketStart(raw[first].time, id) !== bucket) return null

  let out: Bar | null = null
  let i = first
  for (; i < raw.length; i++) {
    const b = raw[i]
    // 出了这个桶、或者已经越过回放位置，就停
    if (b.time > cutTime || bucketStart(b.time, id) !== bucket) break
    if (!out) out = { ...b }
    else {
      if (b.high > out.high) out.high = b.high
      if (b.low < out.low) out.low = b.low
      out.close = b.close
      out.volume += b.volume
    }
  }
  if (!out) return null
  // 桶首分钟缺失时 out.time 会是第一根实际 K 线的时间；统一回桶起点，
  // 否则增量 update 会把同一根写到非 300s 对齐的 slot 上，来回切换产生空洞
  out.time = bucket

  // 桶里还有没揭示的 K 线 → 这根确实没走完，必须用截断版；否则就是完整的，别动它
  const next = raw[i]
  return next && bucketStart(next.time, id) === bucket ? out : null
}

/** 找到时间 <= target 的最后一根 K 线下标；找不到返回 0 */
export function indexAtTime(bars: Bar[], target: number): number {
  if (bars.length === 0) return 0
  let lo = 0
  let hi = bars.length - 1
  let ans = 0
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (bars[mid].time <= target) {
      ans = mid
      lo = mid + 1
    } else {
      hi = mid - 1
    }
  }
  return ans
}
