// ============================================================
// TraderRewind — 会话 K 线缓存（主进程）
//
// 浮窗每次打开都按 datasetId + 会话区间查一次全量 K 线。主窗口其实已有
// 一份 rawBars，但两个渲染进程不共享；这里在主进程缓存查询结果，
// 让第二个及以后打开的浮窗免掉 SQLite 查询 + 逐行 Float64 打包。
//
// 注意：返回给渲染进程的 ArrayBuffer 走 IPC 结构化克隆，是副本，
// 缓存本体不会被转移（detached）。将来若改 transferable 零拷贝，
// 必须先 buffer.slice(0) 再 transfer，否则缓存里的 buffer 会被掏空。
// ============================================================

export type CandleBlob = { buffer: ArrayBuffer; count: number }

interface CacheEntry {
  data: CandleBlob
  at: number
}

/**
 * 二轮复核：主窗整段会话的大块缓存与浮窗分页的小块查询分池，避免浮窗翻页 3 次
 * 就把主窗大缓存挤掉。按查询结果 count 自动分池（>=5000 为大池），调用方无需改。
 */
const mainCache = new Map<string, CacheEntry>()
const popupCache = new Map<string, CacheEntry>()
/** 大查询（主窗会话区间）：3 项；小查询（浮窗滑窗分页）：6 项 */
const MAIN_MAX = 3
const POPUP_MAX = 6
const BIG_QUERY_BARS = 5000

/** 命中直接返回缓存（两池都查）；未命中才 load()，写入时按 count 分池 + LRU 淘汰 */
export function cachedCandles(key: string, load: () => CandleBlob): CandleBlob {
  const hit = mainCache.get(key) ?? popupCache.get(key)
  if (hit) {
    hit.at = Date.now()
    return hit.data
  }
  const data = load()
  const pool = data.count >= BIG_QUERY_BARS ? mainCache : popupCache
  const cap = data.count >= BIG_QUERY_BARS ? MAIN_MAX : POPUP_MAX
  pool.set(key, { data, at: Date.now() })
  if (pool.size > cap) {
    let oldestKey: string | null = null
    let oldestAt = Infinity
    for (const [k, v] of pool) {
      if (v.at < oldestAt) {
        oldestAt = v.at
        oldestKey = k
      }
    }
    if (oldestKey !== null) pool.delete(oldestKey)
  }
  return data
}

/** 按 datasetId 清该项下的所有区间缓存（key 前缀为 `${datasetId}:`） */
export function invalidateDataset(datasetId: number): void {
  const prefix = `${datasetId}:`
  for (const pool of [mainCache, popupCache]) {
    for (const key of pool.keys()) {
      if (key.startsWith(prefix)) pool.delete(key)
    }
  }
}

/** 数据集导入 / 删除后无法逐一指认被改的 id，两个池全清代价极小 */
export function invalidateAllCandles(): void {
  mainCache.clear()
  popupCache.clear()
}
