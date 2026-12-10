// ============================================================
// TraderRewind — 画线样式模板（localStorage）
//
// TradingView 语义：模板按画线类型(kind)命名空间；保存当前全部样式属性；
// 应用时只合并样式字段，不改坐标(points)/文字(text)。
// 与库无字段的三项之一（库 DrawingStyle 无 template 字段），宿主层实现。
//
// 内存/体积约束（8GB 基线）：每个 kind 最多 MAX_PER_KIND 套，总字节上限
// MAX_TOTAL_BYTES；超限拒绝保存并回报，避免 localStorage 无限增长。
// ============================================================

import type { DrawingKind, DrawingStyle } from 'lightweight-charts-drawing'

const STORE_KEY = 'tr:drawingTemplates'
/** 新画线默认样式（按 kind 一份），与命名模板分开存放，互不覆盖 */
const DEFAULT_KEY = 'tr:drawingDefaultStyles'
/** 每类最多模板数 */
const MAX_PER_KIND = 20
/** 总字节上限（保守：localStorage 通常 5MB，这里只用 256KB） */
const MAX_TOTAL_BYTES = 256 * 1024

export interface DrawingTemplate {
  name: string
  kind: DrawingKind
  style: DrawingStyle
  createdAt: number
}

type TemplateMap = Record<string, DrawingTemplate[]>

function readAll(): TemplateMap {
  try {
    const raw = localStorage.getItem(STORE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as TemplateMap
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

function writeAll(map: TemplateMap): boolean {
  const raw = JSON.stringify(map)
  if (new Blob([raw]).size > MAX_TOTAL_BYTES) return false
  try {
    localStorage.setItem(STORE_KEY, raw)
    return true
  } catch {
    return false
  }
}

/** 列出某 kind 的模板（按创建时间倒序） */
export function listTemplates(kind: DrawingKind): DrawingTemplate[] {
  const all = readAll()
  return (all[kind] ?? []).slice().sort((a, b) => b.createdAt - a.createdAt)
}

/**
 * 保存模板：同名覆盖，否则追加。
 * 返回 'ok' | 'limit'（数量或体积超限）| 'fail'（存储失败）。
 */
export function saveTemplate(
  kind: DrawingKind,
  name: string,
  style: DrawingStyle
): 'ok' | 'limit' | 'fail' {
  const trimmed = name.trim()
  if (!trimmed) return 'fail'
  const all = readAll()
  const list = all[kind] ?? []
  const entry: DrawingTemplate = {
    name: trimmed,
    kind,
    // 只存样式，杜绝把 points/text 带进模板
    style: { ...style },
    createdAt: Date.now()
  }
  const idx = list.findIndex((t) => t.name === trimmed)
  if (idx >= 0) list[idx] = entry
  else {
    if (list.length >= MAX_PER_KIND) return 'limit'
    list.push(entry)
  }
  all[kind] = list
  return writeAll(all) ? 'ok' : 'limit'
}

/** 删除某 kind 下指定名称的模板 */
export function deleteTemplate(kind: DrawingKind, name: string): boolean {
  const all = readAll()
  const list = all[kind] ?? []
  const next = list.filter((t) => t.name !== name)
  if (next.length === list.length) return false
  if (next.length === 0) delete all[kind]
  else all[kind] = next
  return writeAll(all)
}

/** 取某模板的样式快照（应用方负责只合并样式字段） */
export function getTemplateStyle(kind: DrawingKind, name: string): DrawingStyle | null {
  const t = (readAll()[kind] ?? []).find((x) => x.name === name)
  return t ? { ...t.style } : null
}

// ============================================================
// 新画线默认样式（Q1）
// 与命名模板分离：模板是"选一份套到当前线"，默认是"以后新建都用它"。
// 存 localStorage 同源共享（主窗 / 网格副窗 / 浮窗各自 renderer 读同一份）。
// 解析失败或超限静默退回 null，与命名模板的容错口径一致。
// ============================================================

function readDefaults(): Record<string, DrawingStyle> {
  try {
    const raw = localStorage.getItem(DEFAULT_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as Record<string, DrawingStyle>
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

/** 取该类型的默认样式；null = 用库出厂默认 */
export function getDefaultStyle(kind: DrawingKind): DrawingStyle | null {
  const style = readDefaults()[kind]
  return style && typeof style === 'object' ? { ...style } : null
}

/** 存该类型的默认样式；失败返回 false（不抛错） */
export function setDefaultStyle(kind: DrawingKind, style: DrawingStyle): boolean {
  try {
    const all = readDefaults()
    all[kind] = { ...style }
    const raw = JSON.stringify(all)
    if (new Blob([raw]).size > MAX_TOTAL_BYTES) return false
    localStorage.setItem(DEFAULT_KEY, raw)
    return true
  } catch {
    return false
  }
}

/** 清除该类型的默认样式（"应用默认"用，恢复出厂） */
export function clearDefaultStyle(kind: DrawingKind): boolean {
  try {
    const all = readDefaults()
    if (!(kind in all)) return true
    delete all[kind]
    localStorage.setItem(DEFAULT_KEY, JSON.stringify(all))
    return true
  } catch {
    return false
  }
}
