// ============================================================
// TraderRewind — 旧画线数据 → lightweight-charts-drawing 迁移器
//
// 旧格式（11 种自有类型，存在会话 drawings_json）→ 新格式（库 Drawing 模型）。
// 颜色保留；旧模型没有线型概念，一律默认实线 1px（库的 TV 出厂默认会按工具覆写）。
// 旧数据不删：调用方负责把原文备份到 localStorage 后再写新格式。
// ============================================================

import type { Drawing as LegacyDrawing } from '@shared/types/drawing'
import type { Drawing as LwcDrawing, DrawingKind } from 'lightweight-charts-drawing'

/** 旧 type → 新 kind（一一对应；映射不到的跳过并计数） */
const KIND_MAP: Record<LegacyDrawing['type'], DrawingKind> = {
  trend: 'trend-line',
  ray: 'ray',
  extline: 'extended-line',
  hline: 'horizontal-line',
  vline: 'vertical-line',
  polyline: 'polyline',
  fib: 'fib-retracement',
  rect: 'rectangle',
  ellipse: 'ellipse',
  arrow: 'arrow',
  text: 'text'
}

export interface MigrationResult {
  /** 迁移后的新格式数组（可直接 manager.add / 存库） */
  list: LwcDrawing[]
  /** 成功迁移条数 */
  migrated: number
  /** 跳过条数（类型映射不到 / 数据缺字段） */
  skipped: number
}

/**
 * 判断一条画线数据是不是旧格式（v1）。
 * 旧：{ id, type, p1, p2? }；新：{ kind, points }。
 */
export function isLegacyDrawing(d: unknown): d is LegacyDrawing {
  if (!d || typeof d !== 'object') return false
  const o = d as Record<string, unknown>
  return typeof o.type === 'string' && !!o.p1 && typeof o.id === 'string'
}

/** 单条旧画线 → 新 Drawing；映射不到返回 null */
function convertOne(d: LegacyDrawing): LwcDrawing | null {
  const kind = KIND_MAP[d.type]
  if (!kind) return null
  if (!d.p1 || typeof d.p1.time !== 'number' || typeof d.p1.price !== 'number') return null

  const base = {
    id: d.id,
    style: { color: d.color }
  }
  const pt = (p: { time: number; price: number }): { time: number; price: number } => ({
    time: p.time,
    price: p.price
  })

  switch (kind) {
    case 'polyline': {
      const pts = (d.points && d.points.length >= 2 ? d.points : [d.p1, d.p2]).filter(
        (p): p is { time: number; price: number } =>
          !!p && typeof p.time === 'number' && typeof p.price === 'number'
      )
      if (pts.length < 2) return null
      return { ...base, kind: 'polyline', points: pts } as LwcDrawing
    }
    case 'text':
      return {
        ...base,
        kind: 'text',
        points: [pt(d.p1)],
        text: d.text ?? ''
      } as LwcDrawing
    default: {
      if (!d.p2) return null
      return {
        ...base,
        kind,
        points: [pt(d.p1), pt(d.p2)]
      } as LwcDrawing
    }
  }
}

export function migrateLegacyDrawings(list: unknown[]): MigrationResult {
  const out: LwcDrawing[] = []
  let migrated = 0
  let skipped = 0
  for (const d of list) {
    if (!isLegacyDrawing(d)) {
      skipped++
      continue
    }
    const conv = convertOne(d)
    if (conv) {
      out.push(conv)
      migrated++
    } else {
      skipped++
    }
  }
  return { list: out, migrated, skipped }
}
