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
  type Drawing as LwcDrawing,
  type DrawingKind,
  type NewDrawing
} from 'lightweight-charts-drawing'
import { isLegacyDrawing, migrateLegacyDrawings } from './drawing-migrate'

export interface DrawingBridgeOptions {
  /** 本窗 K 线（磁吸源）：给定 time 返回 OHLC 候选价 */
  bars: () => { time: number; open: number; high: number; low: number; close: number }[]
  /** 画线集合变化（库内部 → 宿主持久化） */
  onChange: (list: unknown[]) => void
  /** 文字类画线要求就地编辑（库 → 宿主打开输入框） */
  onTextEdit: (id: string, x: number, y: number, initial: string) => void
}

export class DrawingBridge {
  private readonly manager: DrawingManager
  private readonly opts: DrawingBridgeOptions
  /** 上次从库导出的 JSON 指纹：宿主状态回流时用它打断同步环 */
  private lastExportJson = ''
  /** 同步期间抑制 onChange 回发（避免 prop 回流再触发 change） */
  private syncing = false

  constructor(
    chart: IChartApi,
    series: ISeriesApi<SeriesType>,
    opts: DrawingBridgeOptions
  ) {
    this.opts = opts
    this.manager = new DrawingManager(chart, series, {
      magnet: 'weak',
      magnetSource: (time) => {
        const t = Number(time)
        const bar = opts.bars().find((b) => b.time === t)
        return bar ? { time, values: [bar.open, bar.high, bar.low, bar.close] } : null
      }
    })

    this.manager.on('change', (list) => {
      if (this.syncing) return
      this.lastExportJson = JSON.stringify(list)
      this.opts.onChange(list as unknown[])
    })

    this.manager.on('textEdit', (drawing, pt) => {
      const d = drawing as { id?: string; text?: string }
      this.opts.onTextEdit(d.id ?? '', pt.x, pt.y, d.text ?? '')
    })
  }

  /** 画线引擎是否正在消费指针（工具已武装 / 悬停在画线上） */
  isActive(): boolean {
    return this.manager.tool() !== null || this.manager.hoveredId() !== null
  }

  tool(): DrawingKind | null {
    return this.manager.tool()
  }

  setTool(kind: DrawingKind | null): void {
    this.manager.setTool(kind)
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
      this.lastExportJson = JSON.stringify(this.manager.drawings())
    } finally {
      this.syncing = false
    }
    return migrated !== null && migrated.migrated > 0
  }

  /** 当前全量（新格式），宿主持久化用 */
  export(): unknown[] {
    return this.manager.drawings() as unknown[]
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

  setInteractive(on: boolean): void {
    this.manager.setInteractive(on)
  }

  destroy(): void {
    this.manager.destroy()
  }
}

/** 兼容 shim：库的 time 是 UTCTimestamp（秒），直接用 */
export function toDataTime(t: number): UTCTimestamp {
  return t as UTCTimestamp
}
