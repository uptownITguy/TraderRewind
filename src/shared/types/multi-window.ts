// ============================================================
// TraderRewind — 多窗口同步与下单意图 共享类型
//
// 主窗口是唯一控制端：回放状态由主窗口推快照给主进程，主进程转发给弹窗；
// 任何窗口的下单动作都封装成 OrderIntent，经主进程中继给主窗口的
// training-store 执行，执行结果回发给来源窗口。
// ============================================================

/** 单个图表格子的标识：主图固定 'main'，副图用各自的 id */
export type PaneId = string

/** 网格布局（参照 TradingView Multiple Charts） */
export type GridLayout = '1x1' | '1x2' | '2x1' | '2x2'

/**
 * 回放状态快照：主窗口 training-store 变化时推给弹窗。
 * 只带弹窗渲染必需的字段，K 线本体不带（弹窗按 datasetId 自己从库取）。
 */
export interface ReplaySnapshot {
  /** 快照协议版本：以后字段增删靠它做兼容 */
  v: 1
  /** 主窗口是否已打开会话（没开时弹窗显示等待态） */
  sessionActive: boolean
  sessionId: number | null
  datasetId: number | null
  symbol: string
  /** 主图周期（弹窗只作展示参考，各窗周期独立） */
  mainTimeframe: string
  digits: number
  /** 会话区间（秒）：弹窗按它一次性拉全量 K 线 */
  sessionStart: number
  sessionEnd: number
  /** 实际取数的起点（含预热历史，秒）：由主窗口算好，弹窗不用懂预热规则 */
  fetchStart: number
  /** 回放游标（秒）：所有窗口共用这一个时钟 */
  cursorTime: number
  playing: boolean
  /** 已揭示到哪一秒（含）：窗口只画到这儿 */
  revealTime: number
  /** 当前持仓：所有窗口都要画开仓/止损/止盈线 */
  positions: unknown[]
  /** 持仓线在价格轴上的金额文案（主窗口用真实成交算法算好，各窗口径永远一致） */
  positionLabels: Record<string, { sl: string; tp: string }>
  /** 已平仓历史：所有窗口都画成交连线 */
  closedTrades: unknown[]
  activePositionId: string | null
  /**
   * 待确认单的票面视图：主窗口已用真实成交算法合成（含本地化文案），
   * 弹窗原样渲染，两个窗口看到的风险金额一分不差。
   */
  pendingView: unknown | null
  /** 主窗口的执行上下文（余额/手数/风险金额），票面 UI 要用 */
  lot: number
  balance: number
  riskPerTrade: number
  /** 这笔 K 线能否开仓（下单入口的时段限制，和主窗口同一口径） */
  canTrade: boolean
  tradeBlockReason: string | null
  /** 报告/日志点选定位 */
  focusedTrade: unknown | null
  focusSeq: number
  recenterSeq: number
  /** 时区/界面语言：坐标轴与文案和主窗口一致 */
  timezone: string
  locale: string
  /** 各副窗的格子状态（周期/指标/画线），弹窗据此初始化、回写 */
  paneStates: Record<string, unknown>
}

/**
 * 下单意图：任何窗口都能发，只有主窗口执行。
 * 字段刻意收窄成"用户意图"，不含执行细节（成交价、成本、时段判断全在主窗口算）。
 */
export type OrderIntent =
  | { type: 'open'; side: 'buy' | 'sell'; lot: number; sl: number | null; tp: number | null }
  | { type: 'close'; positionId: string; reason?: string }
  | { type: 'reduce'; positionId: string; lot: number }
  | { type: 'closeAll'; reason?: string }
  | { type: 'closeOldest'; reason?: string }
  | { type: 'setSl'; positionId: string; price: number }
  | { type: 'setTp'; positionId: string; price: number }
  /** 弹窗里创建/调整/确认/取消待确认单（票面活在来源窗口） */
  | { type: 'pendingArm'; side: 'buy' | 'sell' }
  | { type: 'pendingAdjust'; sl: number | null; tp: number | null }
  /** 确认走主窗口自己的票面（side/entry 都在主窗 draft 里），无需附带字段 */
  | { type: 'pendingConfirm' }
  | { type: 'pendingCancel' }
  /** 格子 UI 状态回写主窗口（持久化仍归主窗口管） */
  | { type: 'selectPosition'; positionId: string | null }
  | { type: 'focusTrade'; trade: unknown }

/** 意图执行结果：成功带最新持仓/余额快照摘要，失败带原因 */
export interface OrderResult {
  ok: boolean
  error?: string
}

/** 弹窗描述：主进程据此创建/恢复 OS 窗口 */
export interface PopupDescriptor {
  /** 与 SubChartState.id 对应：'main' 也允许（主图也能弹出） */
  paneId: PaneId
  label: string
  timeframe: string
  /** 恢复用的几何信息（首次创建可缺省，由主进程居中） */
  bounds?: { x: number; y: number; width: number; height: number } | null
}

/** 主进程 → 主窗口 的弹窗生命周期事件 */
export interface PopupEvent {
  kind: 'opened' | 'closed' | 'bounds'
  paneId: PaneId
  bounds?: { x: number; y: number; width: number; height: number }
}
