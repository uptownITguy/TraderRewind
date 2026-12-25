// ============================================================
// TraderRewind — 画线归属（共享 / 私有）公共纯函数
//
// bug7 B3：归属不挂在画线对象上（SavedDrawing 是联合类型，库对象不能安全加字段），
// 改用旁挂 Map<id, DrawingMeta>。主窗、副窗、浮窗三端共用这里的算法，
// 保证「同步开启期间画的线共享，关闭期间及历史线私有」三端一致。
//
// 8GB 基线：每条线只多两个短字符串；无定时器、无副作用、无常驻大副本。
// ============================================================

/** 一条线的归属域 */
export type DrawingScope = 'shared' | 'private'

/** 旁挂归属元数据；ownerPaneId 同时供「按焦点窗清空」使用 */
export interface DrawingMeta {
  scope: DrawingScope
  ownerPaneId: string
}

/** 每窗一份的归属表 */
export type DrawingMetaMap = Map<string, DrawingMeta>

/** id → 画出该线的窗 id，随共享池补丁广播，供按窗清 */
export type DrawingOwners = Record<string, string>

/** 画线对象至少要有 id 才能对账；无 id 的对象原样显示、不参与同步 */
interface DrawingWithId {
  id?: string
}

/** 取有效 id（空字符串视为无效） */
function idOf(d: unknown): string | null {
  const id = (d as DrawingWithId | null)?.id
  return typeof id === 'string' && id ? id : null
}

export interface ReconcileResult<T> {
  /** 完整显示列表（共享 + 私有），继续交给图表显示 */
  display: T[]
  /** 只含 shared 线的子集，用于广播 / 写主进程权威共享池 */
  shared: T[]
  /** 显示列表或归属是否真的变化；false 时不该发补丁 */
  changed: boolean
  /**
   * 本次有「原本是 shared 归属」的线被删除。
   * 共享/私有归属由画线那一刻决定、不随同步开关变化（见本文件 new 线打标注释），
   * 因此删除共享线也必须在同步关闭时广播共享池，否则其它窗的副本残留。
   */
  removedShared: boolean
}

/**
 * 对账一次图表回调：给的是整窗显示列表（共享 + 私有混合）。
 *
 * - 新 id：按此刻的 syncOn 打标（开 → shared+owner，关 → private+owner）。
 * - 消失 id：删归属。
 * - 已有 id 内容更新：保留原归属；shared 更新会进入 shared 输出被广播。
 * - 无 id 的线：原样显示，不进共享池（兼容旧数据）。
 *
 * 纯函数：只 mutate 传入的 meta（引用稳定，便于放 zustand / useRef），不改画线对象。
 */
export function reconcileDrawingChange<T extends DrawingWithId>(
  prev: readonly T[],
  next: readonly T[],
  meta: DrawingMetaMap,
  syncOn: boolean,
  focusPaneId: string
): ReconcileResult<T> {
  const prevById = new Map<string, T>()
  for (const d of prev) {
    const id = idOf(d)
    if (id) prevById.set(id, d)
  }

  const display: T[] = []
  const shared: T[] = []
  const nextIds = new Set<string>()
  let changed = prev.length !== next.length

  for (const d of next) {
    const id = idOf(d)
    if (!id) {
      display.push(d)
      changed = true
      continue
    }
    nextIds.add(id)
    const existing = meta.get(id)
    if (!existing) {
      // 新线：归属由「画出那一刻」的开关决定，之后不随开关变化
      meta.set(id, { scope: syncOn ? 'shared' : 'private', ownerPaneId: focusPaneId })
      changed = true
    } else {
      // 内容更新：保留归属。引用相同即没变，避免无意义广播推高版本号。
      const old = prevById.get(id)
      if (old !== d) changed = true
    }
    display.push(d)
    if (meta.get(id)?.scope === 'shared') shared.push(d)
  }

  let removedShared = false
  for (const id of [...meta.keys()]) {
    if (!nextIds.has(id)) {
      // 删除的线若原本是 shared，即使当前同步已关也要广播——归属不随开关变
      if (meta.get(id)?.scope === 'shared') removedShared = true
      meta.delete(id)
      changed = true
    }
  }

  return { display, shared, changed, removedShared }
}

/** 把一批历史线标记为 private（跨会话恢复默认私有，B3 待定点 B） */
export function seedPrivateMeta<T extends DrawingWithId>(
  list: readonly T[],
  ownerPaneId = 'main'
): DrawingMetaMap {
  const meta: DrawingMetaMap = new Map()
  for (const d of list) {
    const id = idOf(d)
    if (id) meta.set(id, { scope: 'private', ownerPaneId })
  }
  return meta
}

/**
 * 权威共享池 + 本窗私有线 → 本窗显示列表。
 * 用于远程 replace/getDrawings 回执：只替换 shared 部分，本地私有线原样保留。
 * 共享池里没有 owner 映射的历史线记 'unknown'（不参与按窗清）。
 */
export function mergeSharedDisplay<T extends DrawingWithId>(
  shared: readonly T[],
  localPrivate: readonly T[],
  meta: DrawingMetaMap,
  owners?: DrawingOwners
): T[] {
  const display: T[] = []
  const seen = new Set<string>()
  for (const d of shared) {
    const id = idOf(d)
    if (id) {
      seen.add(id)
      meta.set(id, { scope: 'shared', ownerPaneId: owners?.[id] || 'unknown' })
    }
    display.push(d)
  }
  for (const d of localPrivate) {
    const id = idOf(d)
    if (id && seen.has(id)) continue
    if (id) {
      seen.add(id)
      const prev = meta.get(id)
      meta.set(id, { scope: 'private', ownerPaneId: prev?.ownerPaneId || 'unknown' })
    }
    display.push(d)
  }
  return display
}

/** 从显示列表里拆出共享 / 私有两部分（不清空任何东西，纯读数） */
export function splitByScope<T extends DrawingWithId>(
  display: readonly T[],
  meta: DrawingMetaMap
): { shared: T[]; private: T[]; owners: DrawingOwners } {
  const shared: T[] = []
  const privateLines: T[] = []
  const owners: DrawingOwners = {}
  for (const d of display) {
    const id = idOf(d)
    const m = id ? meta.get(id) : undefined
    if (m?.scope === 'shared' && id) {
      shared.push(d)
      owners[id] = m.ownerPaneId
    } else {
      privateLines.push(d)
    }
  }
  return { shared, private: privateLines, owners }
}

/**
 * 按焦点窗清空：保留本窗私有线之外的所有线 + 删除 owner 为该窗的共享线。
 * 返回新的显示列表与新的共享子集（调用方拿去 replace 广播）。
 */
export function clearPaneDrawings<T extends DrawingWithId>(
  display: readonly T[],
  meta: DrawingMetaMap,
  paneId: string
): T[] {
  const kept: T[] = []
  for (const d of display) {
    const id = idOf(d)
    const m = id ? meta.get(id) : undefined
    if (!id) continue
    // 本窗画出的共享线 + 本窗私有线都要清掉；其余窗的共享线保留
    if (
      (m?.scope === 'shared' && m.ownerPaneId === paneId) ||
      m?.scope === 'private'
    ) {
      meta.delete(id)
      continue
    }
    kept.push(d)
  }
  return kept
}

/**
 * 从任意窗的显示列表里剔除「owner = paneId 的共享线」（B4 全局语义）。
 * 共享线属于共享池，不是某一窗的私有财产：清某窗画出的共享线时，
 * 这条线要在所有窗的显示列表里一起消失，否则重组共享池时会被别的窗带回来。
 */
export function removePaneOwnedShared<T extends DrawingWithId>(
  display: readonly T[],
  meta: DrawingMetaMap,
  paneId: string
): T[] {
  return display.filter((d) => {
    const id = idOf(d)
    const m = id ? meta.get(id) : undefined
    if (m?.scope === 'shared' && m.ownerPaneId === paneId) {
      if (id) meta.delete(id)
      return false
    }
    return true
  })
}

/** 从共享池补丁里取 id → owner；没有就返回空表（历史共享线 owner=unknown） */
export function ownersFromPatch(owners: unknown): DrawingOwners {
  if (!owners || typeof owners !== 'object' || Array.isArray(owners)) return {}
  const out: DrawingOwners = {}
  for (const [id, owner] of Object.entries(owners as Record<string, unknown>)) {
    if (typeof owner === 'string' && owner) out[id] = owner
  }
  return out
}
