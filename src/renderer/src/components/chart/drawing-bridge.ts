// ============================================================
// TraderRewind — 画线桥：lightweight-charts-drawing 的宿主封装
//
// 职责：
//  · 构造/销毁 DrawingManager，接好磁吸数据源（本窗 K 线 OHLC）
//  · 旧数据迁移入库（一次性，调用方负责备份原文）
//  · 宿主（React）状态 ↔ 库内部状态 的双向同步（JSON 指纹去环）
//  · 暴露「画线引擎是否正在消费指针」给交易拖拽做门控（spike 结论）
//  · 文字编辑事件转发给宿主（库不自带 UI）
//
// 事件门控规则（与交易 overlay 共存，源码级验证过）：
//  ① 宿主 mousedown 在 bridge.isActive() 时必须让路（库消费 pointerdown，
//    但 mousedown 照样触发 —— 不能靠事件传播拦截）
//  ② 交易线视觉在上层，但 v1 让画线优先于交易线（两目标重叠时），
//    避免双拖拽；已知差异，见交付说明
//  ③ 键盘：库自带 window keydown（Esc 级联 / Delete 删除）；宿主的
//    keydown 处理要尊重 e.defaultPrevented
// ============================================================

import type { IChartApi, ISeriesApi, SeriesType, UTCTimestamp } from 'lightweight-charts'
import {
  DrawingManager,
  defaultStyleFor,
  setDefaultStyleOverride,
  type Drawing as LwcDrawing,
  type DrawingKind,
  type DrawingStyle,
  type DataPoint,
  type NewDrawing
} from 'lightweight-charts-drawing'
import { isLegacyDrawing, migrateLegacyDrawings } from './drawing-migrate'
import { makeDrawingLabelFormatter } from './drawing-label-format'
import { getDefaultStyle } from './drawing-properties/template-store'
import type { Locale } from '@shared/types/locale'

/**
 * Q1：把宿主保存的"新画线默认样式"接进画线库。
 * 库的钩子同时作用于落笔预览与正式落笔；返回 undefined 时走 defaultStyleFor 出厂值。
 * 模块级全局 —— 主窗 / 网格副窗 / 浮窗各自 renderer 加载本模块时各调一次。
 */
setDefaultStyleOverride((kind) => getDefaultStyle(kind as DrawingKind) ?? undefined)

/** 工厂默认（"应用默认"用）：直接复用库口径，宿主不另维护一份出厂表 */
export function factoryDrawingStyle(kind: DrawingKind): DrawingStyle {
  return defaultStyleFor(kind)
}

export interface DrawingBridgeOptions {
  /** 本窗 K 线（磁吸源）：给定 time 返回 OHLC 候选价 */
  bars: () => { time: number; open: number; high: number; low: number; close: number }[]
  /** 画线集合变化（库内部 → 宿主持久化） */
  onChange: (list: unknown[]) => void
  /** 文字类画线要求就地编辑（库 → 宿主打开输入框） */
  onTextEdit: (id: string, x: number, y: number, initial: string) => void
  /**
   * 一次落笔完成（或中途取消）后回调宿主，用于把 UI 的武装态一并清掉。
   * 库内部默认落笔后 setTool(null)，但宿主 React 的 tool 状态不会自己跟着变，
   * 于是工具栏仍显示武装、下次交互看起来还会接着画。
   */
  onGestureEnd?: () => void
  /**
   * 双击命中一条画线（库自身只处理文字工具的 textEdit，其余双击需宿主接管）。
   * id 为命中的画线，x/y 为屏幕坐标（用于把属性框定位在指针附近）。
   */
  onDblClickDrawing?: (id: string, x: number, y: number) => void
  /** 图表容器元素（双击监听挂这里；lightweight-charts v5 的 IChartApi 无 element()） */
  getElement?: () => HTMLElement | null
  /** 当前界面语言：决定库运行时标签（尺子统计框等）显示中文还是库默认英文 */
  locale: Locale
}

export class DrawingBridge {
  private readonly manager: DrawingManager
  private readonly opts: DrawingBridgeOptions
  /** 上次从库导出的 JSON 指纹：宿主状态回流时用它打断同步环 */
  private lastExportJson = ''
  /** 同步期间抑制 onChange 回发（避免 prop 回流再触发 change） */
  private syncing = false
  /**
   * Q3：当前揭示时间（秒）。回归趋势线是库的数据驱动工具，会拿 series 里
   * 当前已揭示的 bars 实时重算；终点超出 revealTime 时整根临时隐藏，
   * 既不让线"自己移动"，也不删数据/不向宿广播隐藏状态。
   */
  private revealTime: number | null = null
  /** 被临时隐藏的线 → 隐藏前的原始 hidden 值（用于前进回去原位恢复） */
  private readonly revealHidden = new Map<string, boolean | undefined>()
  /** 宿主接管的 dblclick 监听所在元素（销毁时移除） */
  private dblClickEl: HTMLElement | null = null
  private readonly onHostDblClick = (e: MouseEvent): void => {
    if (!this.opts.onDblClickDrawing) return
    // 库的 capture 阶段已处理文字工具的 textEdit 并 stopPropagation，
    // 能走到这里 bubbling 的都不是文字工具（或多点工具双击结束），此时按命中弹属性框。
    const id = this.manager.hoveredId()
    if (id) this.opts.onDblClickDrawing(id, e.clientX, e.clientY)
  }

  /** 库内部列表 → 宿主列表：剔除 Q3 的临时隐藏标记，宿主数据永不带上它 */
  private sanitizeForHost(list: readonly unknown[]): unknown[] {
    if (this.revealHidden.size === 0) return [...list]
    return list.map((d) => {
      const id = (d as { id?: string })?.id
      if (!id || !this.revealHidden.has(id)) return d
      const original = this.revealHidden.get(id)
      const { hidden: _ignored, ...rest } = d as Record<string, unknown>
      return original === undefined ? rest : { ...rest, hidden: original }
    })
  }

  /**
   * 按当前 revealTime 重新门控回归趋势线。
   * 只改库内部 hidden 标记（抑制 change 回发），宿主持久化的 drawings 不动。
   * 隐藏前先记原值，前进回去时按原值恢复（原本就是 hidden 的仍保持 hidden）。
   */
  private applyRevealGate(): void {
    const all = this.manager.drawings() as LwcDrawing[]
    const toHide = new Set<string>()
    if (this.revealTime != null) {
      for (const d of all) {
        if (d.kind !== 'regression-trend') continue
        const pts = (d as { points?: { time?: unknown }[] }).points ?? []
        const end = pts.reduce((max, p) => {
          const t = Number(p?.time)
          return Number.isFinite(t) && t > max ? t : max
        }, 0)
        if (end > this.revealTime) toHide.add(d.id)
      }
    }
    let changed = false
    this.syncing = true
    try {
      for (const [id, original] of Array.from(this.revealHidden)) {
        if (toHide.has(id)) continue
        this.revealHidden.delete(id)
        const cur = this.manager.get(id) as (LwcDrawing & { hidden?: boolean }) | null
        if (!cur) continue
        if (original === undefined) {
          const { hidden: _ignored, ...rest } = cur as Record<string, unknown>
          this.manager.update(rest as LwcDrawing)
        } else {
          this.manager.setHidden(id, original)
        }
        changed = true
      }
      for (const id of toHide) {
        if (this.revealHidden.has(id)) continue
        const cur = this.manager.get(id) as (LwcDrawing & { hidden?: boolean }) | null
        if (!cur) continue
        this.revealHidden.set(id, cur.hidden)
        this.manager.setHidden(id, true)
        changed = true
      }
    } finally {
      this.syncing = false
    }
    // 指纹也要按宿主口径存，否则下一轮 syncFromHost 会误判"宿主改了"反复回灌
    this.lastExportJson = JSON.stringify(this.sanitizeForHost(this.manager.drawings()))
    if (changed) this.manager.redraw()
  }

  constructor(
    chart: IChartApi,
    series: ISeriesApi<SeriesType>,
    opts: DrawingBridgeOptions
  ) {
    this.opts = opts
    // textEdit 只覆盖 7 个文字工具；其余双击由宿主接管。
    // 用 bubbling 阶段，让库 capture 里的 textEdit / finishVariable 优先。
    if (opts.onDblClickDrawing && opts.getElement) {
      this.dblClickEl = opts.getElement()
      this.dblClickEl?.addEventListener('dblclick', this.onHostDblClick)
    }
    this.manager = new DrawingManager(chart, series, {
      magnet: 'weak',
      magnetSource: (time) => {
        const t = Number(time)
        const bar = opts.bars().find((b) => b.time === t)
        return bar ? { time, values: [bar.open, bar.high, bar.low, bar.close] } : null
      },
      formatLabel: makeDrawingLabelFormatter(opts.locale)
    })

    this.manager.on('change', () => {
      if (this.syncing) return
      // 用户新落笔/编辑后重新门控，防止新画的回归线越过揭示时间还显示。
      // 门控内部会 update hidden，使库 list 换成新数组，所以这里重取最新列表。
      this.applyRevealGate()
      const clean = this.sanitizeForHost(this.manager.drawings())
      this.lastExportJson = JSON.stringify(clean)
      this.opts.onChange(clean)
    })

    this.manager.on('textEdit', (drawing, pt) => {
      const d = drawing as { id?: string; text?: string }
      this.opts.onTextEdit(d.id ?? '', pt.x, pt.y, d.text ?? '')
    })

    this.manager.on('gestureEnd', () => {
      // 手势结束时库可能还没执行内部的 setTool(null)，此时 tool() 仍是本次工具；
      // 若已经为空说明工具早已撤下，不必再惊动宿主。
      if (this.manager.tool() !== null) this.opts.onGestureEnd?.()
    })
  }

  /** 画线引擎是否正在消费指针（工具已武装 / 悬停在画线上） */
  isActive(): boolean {
    return this.manager.tool() !== null || this.manager.hoveredId() !== null
  }

  /**
   * 画线库是否正持有图表的横向交互开关（读 0.11.2 私有字段 `savedScroll`）。
   *
   * V26.1：**不参与运行时判断**。V26 曾用它做「库持锁时宿主不恢复」的仲裁，
   * 但 savedScroll 残留会把宿主的恢复永久挡死，正是横向锁死未能修复的原因。
   * 现在宿主拖风险线时用 isActive() 给画线让路，恢复一律无条件执行。
   * 本方法仅保留给升级检查/诊断使用；升级库时须重新核对字段名。
   */
  isChartHeld(): boolean {
    const saved = (this.manager as unknown as { savedScroll?: unknown }).savedScroll
    return saved != null
  }

  tool(): DrawingKind | null {
    return this.manager.tool()
  }

  setTool(kind: DrawingKind | null): void {
    this.manager.setTool(kind)
  }

  /**
   * bug16：锁定绘图（库 view-only 开关）。
   * 关闭交互时库会清除当前选中、半放置的笔点、hover 和预览光标；
   * 武装工具与画线数据保留——但 view-only 下画不出来、点不中，自然不可删除/修改。
   * 锁定同时解除武装（TV 习惯：锁定后工具栏回到无武装态）。
   */
  setLocked(on: boolean): void {
    this.manager.setInteractive(!on)
    if (on) this.manager.setTool(null)
  }

  /**
   * 运行时切换语言：替换库的 formatLabel 钩子并触发重绘。
   * 不重建 DrawingManager、不动画线数据，语言切换即时生效。
   */
  setLocale(locale: Locale): void {
    this.manager.setFormatLabel(makeDrawingLabelFormatter(locale))
  }

  hoveredId(): string | null {
    return this.manager.hoveredId()
  }

  selection(): readonly string[] {
    return this.manager.selection()
  }

  /** 清掉未完成的多点放置（Esc 第一级的宿主侧副本） */
  cancelPending(): void {
    this.manager.cancelPending()
  }

  /**
   * 宿主状态 → 库内部（按 id 增量对齐）。
   * 数据里若混有旧格式条目，先迁移再入库；返回是否发生过迁移。
   */
  syncFromHost(list: unknown[]): boolean {
    const arr = Array.isArray(list) ? list : []
    const json = JSON.stringify(arr)
    if (json === this.lastExportJson) return false

    const legacy = arr.filter(isLegacyDrawing)
    const migrated = legacy.length > 0 ? migrateLegacyDrawings(legacy) : null
    const normalized = migrated ? arr.map((d) => (isLegacyDrawing(d) ? undefined : d)).filter((d): d is unknown => d !== undefined).concat(migrated.list) : arr

    this.syncing = true
    try {
      const incoming = new Map<string, unknown>()
      for (const d of normalized) {
        const id = (d as { id?: string })?.id
        if (typeof id === 'string') incoming.set(id, d)
      }
      const current = this.manager.drawings() as unknown as { id?: string }[]
      // 删：库里有的，宿主没有了
      for (const d of current) {
        if (d.id && !incoming.has(d.id)) this.manager.remove(d.id)
      }
      // 增/改：宿主有的
      for (const [id, d] of incoming) {
        const cur = this.manager.get(id)
        if (!cur) {
          this.manager.add(d as NewDrawing)
        } else if (JSON.stringify(cur) !== JSON.stringify(d)) {
          this.manager.update(d as LwcDrawing)
        }
      }
    } finally {
      this.syncing = false
    }
    // 宿主列表可能新增了回归线，按当前揭示时间重新门控并把指纹写回宿主口径
    this.applyRevealGate()
    return migrated !== null && migrated.migrated > 0
  }

  /**
   * Q3：回放揭示时间变化（秒）。只做本地渲染门控，不改画线数据、不广播。
   * 主窗 / 网格副窗 / 浮窗三端都在 revealTime 变化时调用同一方法。
   */
  setRevealTime(time: number | null): void {
    const next = time == null || !Number.isFinite(time) ? null : time
    if (this.revealTime === next) return
    this.revealTime = next
    this.applyRevealGate()
  }

  /** 当前全量（新格式），宿主持久化用；不含 Q3 临时隐藏标记 */
  export(): unknown[] {
    return this.sanitizeForHost(this.manager.drawings())
  }

  /** 文字编辑提交（宿主输入框 → 库） */
  updateText(id: string, text: string): void {
    const d = this.manager.get(id) as (LwcDrawing & { text?: string }) | null
    if (!d) return
    if (!text) {
      this.manager.remove(id)
      return
    }
    this.manager.update({ ...d, text } as LwcDrawing)
  }

  setColor(id: string, color: string): void {
    const d = this.manager.get(id) as (LwcDrawing & { style?: { color?: string } }) | null
    if (!d) return
    const style = { ...(d.style ?? {}), color }
    this.manager.update({ ...d, style } as LwcDrawing)
  }

  remove(id: string): void {
    this.manager.remove(id)
  }

  get(id: string): unknown {
    return this.manager.get(id)
  }

  /** 取一条完整画线（属性面板读取用） */
  getDrawing(id: string): LwcDrawing | undefined {
    return this.manager.get(id)
  }

  /**
   * 更新样式字段（属性面板写入用）。
   * 合并而非替换，避免面板只改一个字段时丢掉其余样式。
   */
  updateStyle(id: string, patch: Partial<DrawingStyle>): boolean {
    const d = this.manager.get(id)
    if (!d) return false
    this.manager.update({ ...d, style: { ...d.style, ...patch } } as LwcDrawing)
    return true
  }

  /** 整体替换样式（模板应用用：只给样式，不动 points/text） */
  applyStyle(id: string, style: DrawingStyle): boolean {
    const d = this.manager.get(id)
    if (!d) return false
    this.manager.update({ ...d, style: { ...style } } as LwcDrawing)
    return true
  }

  /** 设置图表周期（库据此按 drawing.visibility 过滤渲染） */
  setInterval(interval: string | undefined): void {
    this.manager.setInterval(interval)
  }

  /** 设置某条线的可见性矩阵（库原生 IntervalVisibility，随 drawing 持久化） */
  setVisibility(id: string, visibility: unknown): boolean {
    const d = this.manager.get(id)
    if (!d) return false
    this.manager.update({ ...d, visibility } as LwcDrawing)
    return true
  }

  /** 改画线文字（属性框文字页用；text 是 drawing 顶层字段而非 style） */
  setDrawingText(id: string, text: string): boolean {
    const d = this.manager.get(id)
    if (!d) return false
    this.manager.update({ ...d, text } as LwcDrawing)
    return true
  }

  /** 改锚点坐标（坐标页用）；长度需与该 kind 的点数一致 */
  updatePoints(id: string, points: DataPoint[]): boolean {
    const d = this.manager.get(id)
    if (!d) return false
    if (!Array.isArray((d as { points?: unknown }).points)) return false
    this.manager.update({ ...d, points } as LwcDrawing)
    return true
  }

  setInteractive(on: boolean): void {
    this.manager.setInteractive(on)
  }

  destroy(): void {
    if (this.dblClickEl) {
      this.dblClickEl.removeEventListener('dblclick', this.onHostDblClick)
      this.dblClickEl = null
    }
    this.manager.destroy()
  }
}

/** 兼容 shim：库的 time 是 UTCTimestamp（秒），直接用 */
export function toDataTime(t: number): UTCTimestamp {
  return t as UTCTimestamp
}
