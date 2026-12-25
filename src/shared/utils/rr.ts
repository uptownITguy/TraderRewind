// ============================================================
// TraderRewind — 计划盈亏比（planned reward-to-risk）统一算法
//
// 定义：进场时「想赚的距离 ÷ 打算亏的距离」，价格距离口径（手数/合约规模在分子分母中抵消）。
//   分母 = |入场价 − 计划止损|：优先用 initialSl（进场首次设的止损，移动止损不改），
//          旧数据无 initialSl 时回退 sl（平仓时最后止损）。
//   分子 = |止盈 − 入场价|；没有止盈时按用户口径用「实际离场盈利」= |离场价 − 入场价|。
//
// 无法计算（无止损 / 分母为 0 / 非有限数）时返回 null，调用方显示 '--'，不臆造数字。
// 报表卡片、成交明细 R 列、导出 Excel、MCP 分析都走这里，避免口径漂移。
// ============================================================

export interface PlannedRRInput {
  side?: 'buy' | 'sell' | string
  entryPrice: number
  exitPrice: number
  /** 进场首次止损（计划基准） */
  initialSl?: number | null
  /** 平仓时最后止损（旧数据回退用） */
  sl?: number | null
  tp?: number | null
}

/**
 * 计划盈亏比：计划盈利距离 ÷ 计划风险距离。
 * @returns 倍数（如 2 表示计划赚 2 倍风险）；不可算返回 null。
 */
export function calcPlannedRR(trade: PlannedRRInput): number | null {
  const { entryPrice, exitPrice } = trade
  if (!Number.isFinite(entryPrice) || !Number.isFinite(exitPrice)) return null

  // 分母：进场首次止损优先，旧数据回退平仓时止损
  const stop = trade.initialSl ?? trade.sl ?? null
  if (stop == null || !Number.isFinite(stop)) return null
  const risk = Math.abs(entryPrice - stop)
  if (!(risk > 0)) return null

  // 分子：有止盈用计划止盈，没有止盈用实际离场价（用户口径）
  const target = trade.tp != null && Number.isFinite(trade.tp) ? trade.tp : exitPrice
  const reward = Math.abs(target - entryPrice)

  const rr = reward / risk
  return Number.isFinite(rr) ? rr : null
}
