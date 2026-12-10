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

const cache = new Map<string, CacheEntry>()
/** 约 3 个会话区间；多了 LRU 淘汰最久未用的 */
const MAX_ENTRIES = 3

/** 命中直接返回缓存；未命中才 load()，写入后按 LRU 淘汰 */
export function cachedCandles(key: string, load: () => CandleBlob): CandleBlob {
  const hit = cache.get(key)
  if (hit) {
    hit.at = Date.now()
    return hit.data
  }
  const data = load()
  cache.set(key, { data, at: Date.now() })
  if (cache.size > MAX_ENTRIES) {
    let oldestKey: string | null = null
    let oldestAt = Infinity
    for (const [k, v] of cache) {
      if (v.at < oldestAt) {
        oldestAt = v.at
        oldestKey = k
      }
    }
    if (oldestKey !== null) cache.delete(oldestKey)
  }
  return data
}

/** 按 datasetId 清该项下的所有区间缓存（key 前缀为 `${datasetId}:`） */
export function invalidateDataset(datasetId: number): void {
  const prefix = `${datasetId}:`
  for (const key of cache.keys()) {
    if (key.startsWith(prefix)) cache.delete(key)
  }
}

/** 数据集导入 / 删除后无法逐一指认被改的 id，缓存只有 3 项，全清代价极小 */
export function invalidateAllCandles(): void {
  cache.clear()
}
