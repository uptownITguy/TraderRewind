// ============================================================
// TraderRewind — 标签底色（16 色）+ 稳定索引映射
//
// 需求：每个标签一个底色，底色尽量不同；删掉某个标签后，其余标签
// 的颜色绝对不变。纯哈希做不到后者（探测式分配会回退），所以把
// 「tag → tone(0..15)」固化进 localStorage，只增不改：
//   · 已映射的标签直接读旧值 —— 这就是「绝对不变」的保证；
//   · 新标签才分配：fnv1a%16 起，环形探测已占用的 tone；
//   · 删标签【不删】映射项，日后同名标签再用仍是旧色。
//
// 跨窗：主窗 / 网格副窗 / 浮窗同源共享同一份 localStorage；写入窗
// 自己 emit（storage 事件不触发写入方），其余窗靠 storage 事件刷新。
// 已按标签文本稳定顺序分配，压低两窗同时首次分配新标签的竞态窗口。
// 极端竞态下短暂不同色，storage 事件会收敛。
// ============================================================

import {
  useCallback,
  useLayoutEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type RefCallback
} from 'react'

const STORAGE_KEY = 'tr:tagColorIndex'
const TONE_COUNT = 16

type ToneMap = Record<string, number>

const listeners = new Set<() => void>()
let version = 0
/** 进程内缓存；storage 事件或首次写会把快照刷新 */
let cache: ToneMap | null = null

function emit(): void {
  version += 1
  listeners.forEach((fn) => fn())
}

function readMap(): ToneMap {
  if (cache) return cache
  let parsed: unknown = null
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (raw) parsed = JSON.parse(raw)
  } catch {
    parsed = null
  }
  const map: ToneMap = {}
  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    for (const [tag, tone] of Object.entries(parsed as Record<string, unknown>)) {
      if (
        typeof tone === 'number' &&
        Number.isInteger(tone) &&
        tone >= 0 &&
        tone < TONE_COUNT
      ) {
        map[tag] = tone
      }
    }
  }
  cache = map
  return map
}

function writeMap(map: ToneMap): void {
  // 更新进程内缓存即可：调用方正在渲染，本次就拿新值；
  // 写入窗不 emit（storage 事件不触发写入方，emit 会造成渲染中 setState 警告）。
  cache = map
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(map))
  } catch {
    // 隐私模式 / 配额满：本进程内仍按新映射渲染，不阻断打标
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key !== STORAGE_KEY) return
    cache = null
    emit()
  })
}

/** FNV-1a，逐 Unicode 码点，避免切出半个代理对 */
function fnv1a(value: string): number {
  let h = 2166136261
  for (const ch of value) {
    h ^= ch.codePointAt(0) ?? 0
    h = Math.imul(h, 16777619) >>> 0
  }
  return h >>> 0
}

/** 取标签 tone（0..15），首次出现时分配并写入映射 */
export function tagTone(tag: string): number {
  if (!tag) return 0
  const map = readMap()
  const existing = map[tag]
  if (existing != null) return existing

  const preferred = fnv1a(tag) % TONE_COUNT
  const used = new Set(Object.values(map))
  let tone = preferred
  if (used.size >= TONE_COUNT) {
    // 16 槽用满：回落纯哈希（标签总数可超 16，不可能全不同）
    tone = preferred
  } else {
    for (let i = 0; i < TONE_COUNT; i += 1) {
      const candidate = (preferred + i) % TONE_COUNT
      if (!used.has(candidate)) {
        tone = candidate
        break
      }
    }
  }
  writeMap({ ...map, [tag]: tone })
  return tone
}

/** 返回标签 chip 的底色类 */
export function tagChipClass(tag: string): string {
  return `tag-tone-${tagTone(tag)}`
}

/** 按中文文本排序；不改入参 */
export function sortTagsByText(tags: readonly string[]): string[] {
  return [...tags].sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'))
}

/**
 * 订阅映射变化（跨窗 storage 事件 + 本窗首次分配）。
 * 与 useSyncExternalStore 配套：getSnapshot 必须返回稳定值。
 */
export function subscribeTagColors(fn: () => void): () => void {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}

export function getTagColorVersion(): number {
  return version
}

/**
 * 让组件订阅颜色映射变化（跨窗首次分配新标签时刷新）。
 * 用 useSyncExternalStore；getSnapshot 返回数字版本号，稳定可比。
 */
export function useTagColors(): void {
  useSyncExternalStore(subscribeTagColors, getTagColorVersion, getTagColorVersion)
}

// ============================================================
// 标签全文显示 + 溢出折叠（方案 V2）
//
// 规则 A：只有 1 个标签 → 永远全文，绝不折叠、绝不省略。
// 规则 B：多个标签 → 每个都先按全文测量，整体放不下才把尾部折叠成 ···。
//
// 宽度用 canvas.measureText 按真实字体测，不按字数硬编码（中英混排才准）。
// 容器宽度用 ResizeObserver 实测，窗口/浮窗缩放时折叠数量自动重算。
// ============================================================

let measureCtx: CanvasRenderingContext2D | null | undefined

/** 用真实字体测文字像素宽；SSR / 无 canvas 时退回按码点数估算 */
export function measureTextWidth(text: string, font: string): number {
  if (!text) return 0
  if (measureCtx === undefined) {
    try {
      measureCtx = document.createElement('canvas').getContext('2d')
    } catch {
      measureCtx = null
    }
  }
  if (measureCtx) {
    if (measureCtx.font !== font) measureCtx.font = font
    return measureCtx.measureText(text).width
  }
  // 兜底：中文按 1em、英文按 0.55em 粗估
  let w = 0
  const size = parseFloat(font) || 11
  for (const ch of text) w += ch.codePointAt(0)! > 255 ? size : size * 0.55
  return w
}

export interface OverflowOptions {
  /** chip 的 font shorthand，如 '11px system-ui'；与 CSS 实际字体保持一致 */
  font: string
  /** 单个 chip 左右 padding + border 的合计像素 */
  chipPaddingX: number
  /** chip 之间的 gap 像素 */
  gap: number
  /** ··· 按钮预留宽度（含其自身 gap） */
  moreWidth: number
  /** 额外宽度（如筛选条的计数数字），可选 */
  extra?: (tag: string) => number
}

export interface OverflowResult {
  containerRef: RefCallback<HTMLElement>
  /** 当前应全文显示的标签 */
  shown: string[]
  /** 被折叠进 ··· 的标签 */
  hidden: string[]
  /** ResizeObserver 是否已测到容器宽度（首帧 false，先全量渲染避免闪烁） */
  ready: boolean
  /** 容器实际可用宽度（单标签超长时据此降字号） */
  width: number
}

/**
 * 多标签溢出折叠：全文优先，放不下才折叠。
 * containerRef 挂到「只包标签 chip」的容器上，其 clientWidth 即真实可用宽度。
 * 用 callback ref：元素延迟挂载（如先无标签后有标签）时也能重新绑定观察。
 */
export function useOverflowTags(tags: string[], opts: OverflowOptions): OverflowResult {
  const [el, setEl] = useState<HTMLElement | null>(null)
  const containerRef = useCallback((node: HTMLElement | null) => setEl(node), [])
  const [width, setWidth] = useState(0)

  useLayoutEffect(() => {
    if (!el) return
    const update = () => setWidth(el.clientWidth)
    update()
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', update)
      return () => window.removeEventListener('resize', update)
    }
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => ro.disconnect()
  }, [el])

  const { font, chipPaddingX, gap, moreWidth, extra } = opts
  const result = useMemo(() => {
    // 首帧（宽度未测到）或 0/1 个标签：全量显示，不折叠 —— 规则 A 的硬边界
    if (tags.length <= 1 || width <= 0) {
      return { shown: tags, hidden: [] as string[], ready: width > 0, width }
    }
    const cost = (tag: string): number =>
      measureTextWidth(tag, font) + chipPaddingX + gap + (extra ? extra(tag) : 0)

    const costs = tags.map(cost)
    const total = costs.reduce((a, b) => a + b, 0)
    // 全部放得下：一个都不折叠
    if (total <= width) return { shown: tags, hidden: [] as string[], ready: true, width }

    // 放不下：为 ··· 预留宽度，从头累加，至少保留 1 个标签
    const budget = Math.max(0, width - moreWidth)
    let used = 0
    let count = 0
    for (const c of costs) {
      if (count >= 1 && used + c > budget) break
      used += c
      count += 1
    }
    count = Math.max(1, Math.min(count, tags.length))
    return {
      shown: tags.slice(0, count),
      hidden: tags.slice(count),
      ready: true,
      width
    }
  }, [tags, font, chipPaddingX, gap, moreWidth, extra, width])

  return { containerRef, ...result }
}
