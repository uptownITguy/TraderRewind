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
  /**
   * 主窗实际加载的 K 线区间首末（秒）：浮窗按它取数，保证与主窗完全同一批数据。
   * 不用 sessionEnd 推断——会话区间可能被夹断，导致浮窗数据末端早于回放游标，
   * revealTime 超过浮窗数据末端后 indexAtTime 恒返回末尾、画面卡死。
   */
  barsFirst: number
  barsLast: number
  /** 回放游标（秒）：所有窗口共用这一个时钟 */
  cursorTime: number
  /**
   * 当前回放步长周期（V4）：焦点窗口的周期，null=主图整根口径。
   * 各图据此按自身周期 T 与 S 比较决定显示进行中(T>S)还是已收盘(T<=S)，
   * 与窗口角色无关。消费方在 null 时回退为 mainTimeframe。
   */
  stepTf: string | null
  playing: boolean
  /** 回放倍速（bars/sec，全局真源在主窗 store）；浮窗倍速按钮据此高亮 */
  barsPerSec: number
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
  /**
   * V26.2：下单完成序号。每次 submitOrder 成功开仓后 +1。
   * 三端图表（主图/主窗副图/浮窗）监听它变化，无条件强制解锁横向缩放——
   * 拖风险线期间锁住的 handleScroll/handleScale，若 mouseup 恢复链路因任何原因丢掉，
   * 下单完成这个确定节点保证把它解开。不依赖脆弱的鼠标事件。
   */
  orderSubmitSeq: number
  /**
   * V25：归位目标格 id。只有该格消费本次 recenterSeq；
   * 浮窗不读这两个字段，用自己的本地序号，避免主窗 Space 带动浮窗。
   */
  recenterPaneId: PaneId
  /** V25：备注框开关（主窗 store 之外、TrainingPane 内为草稿真源，经快照下发） */
  noteModalOpen: boolean
  /** V25：备注草稿（seq 单调递增，浮窗据此判断回声/新值） */
  noteDraft: {
    side: 'buy' | 'sell'
    note: string
    tags: string[]
    seq: number
  } | null
  /** V25：主窗标签库（浮窗备注框复用，口径与主窗一致） */
  tagLibrary: string[]
  /** 时区/界面语言：坐标轴与文案和主窗口一致 */
  timezone: string
  locale: string
  /** 各副窗的格子状态（周期/指标/画线），弹窗据此初始化、回写 */
  paneStates: Record<string, unknown>
  /**
   * 画线同步版本号（仅数字，避免把 SavedDrawing[] 塞进 150ms 高频快照）。
   * 弹窗比较本地版本，落后时走 DRAWINGS_GET 拉全量；同步关闭时忽略。
   */
  drawingsVersion: number
  /** 画线同步开关是否开启 */
  drawingSync: boolean
  /** bug16：锁定绘图（null = 旧快照无此字段） */
  drawingsLocked: boolean | null
  /** 全部隐藏绘图开关（null = 旧快照无此字段） */
  drawingsHidden: boolean | null
  /**
   * 当前全局武装的画线工具（工具名字符串，null=光标）。
   * 主窗是唯一真源：浮窗点工具后回报告主窗，再由快照下发到所有窗。
   */
  drawingTool: string | null
}

/** 画线增量补丁：只传变化，不传全量（B2：不进高频快照） */
export type DrawingPatch =
  | { op: 'add' | 'update'; drawing: unknown; version: number; sourcePaneId: PaneId }
  | { op: 'remove'; id: string; version: number; sourcePaneId: PaneId }
  | { op: 'clear'; version: number; sourcePaneId: PaneId }
  | {
      op: 'replace'
      drawings: unknown[]
      version: number
      sourcePaneId: PaneId
      /** 线 id → 画出它的窗 id；随共享池一起广播，供按焦点窗清空（bug7 B4） */
      owners?: Record<string, string>
    }

/** 画线全量回执（DRAWINGS_GET 返回）：drawings 只含共享池 */
export interface DrawingsPayload {
  drawings: unknown[]
  version: number
  owners?: Record<string, string>
}

/** 浮窗回写的格子状态（画出线归属随本窗私有线一起回写，关窗后恢复用） */
export interface PaneState {
  tf?: string
  follow?: boolean
  overlays?: unknown[]
  subPanes?: unknown[]
  /** 本窗显示列表（共享 + 私有），仅同步关期间由浮窗回写 */
  drawings?: unknown[]
  /** 显示列表里每条线的归属；历史线默认 private、不额外持久化 */
  drawingMeta?: Record<string, { scope: 'shared' | 'private'; ownerPaneId: string }>
}

/**
 * 画线补丁发布回执（DRAWINGS_PATCH 返回）。
 * 版本号由主进程统一分配，发布方用它覆盖本地版本，各端只跟随不自造。
 */
export interface DrawingsPatchResult {
  ok: boolean
  /** 主进程分配的权威版本；发布方可据此把本地版本追平 */
  version?: number
}

/** 焦点窗状态（主进程广播给所有窗，用于焦点高亮 + 焦点即广播源） */
export interface FocusState {
  /** 当前焦点窗的 paneId；'main' 表示主图，其余为副窗/浮窗 id */
  focusedPaneId: PaneId | null
  /** 当前打开的窗口数（1 主窗 + N 浮窗），用于工具条「同步至 N 窗」提示 */
  windowCount: number
}

/**
 * 本窗所在显示器的度量（主进程发给各窗，用于工具栏响应式缩放）。
 * 每个窗口单独计算：主窗和浮窗可以在不同显示器上，互不共享。
 */
export interface DisplayMetrics {
  /** 显示器工作区高度（DIP），用于推导工具栏 scale */
  workHeight: number
  /** 显示器工作区宽度（DIP） */
  workWidth: number
  /** 系统缩放比例（1 / 1.25 / 1.5 …） */
  scaleFactor: number
  /** 显示器唯一 id，主进程据此判断窗口是否跨屏 */
  displayId: number
}

/** 原生标题栏/弹窗底色主题（跟随图表主题切换） */
export interface NativeTheme {
  /** 窗口背景色，如 #0b0b0b */
  backgroundColor: string
  /** 原生标题栏底色（主窗），如 #111111 */
  titleBarColor: string
  /** 浮窗原生标题栏底色（= 浮窗抬头 accent-tint 实色），如 #1a1527 */
  popupTitleBarColor: string
  /** 系统窗口按钮符号色，如 #a3a3a3 */
  symbolColor: string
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
  /** V25：浮窗备注草稿回写主窗（真源仍是主窗；seq 用来追平本地乐观序号） */
  | { type: 'noteDraftChange'; note: string; tags: string[] }
  /** V25：浮窗提交备注（withNote=false 表示空备注快成交，与主窗 submitOrder(false) 同义） */
  | { type: 'noteSubmit'; note: string; tags: string[]; withNote: boolean }
  /** V25：只关备注框，不撕待确认单（Esc / 反方向键的备注层） */
  | { type: 'closeNoteModal' }

/** 意图执行结果：成功带最新持仓/余额快照摘要，失败带原因 */
export interface OrderResult {
  ok: boolean
  error?: string
  /** noteDraftChange 执行后主窗分配的草稿版本，浮窗据此追平乐观序号 */
  noteSeq?: number
}

/**
 * V25：回放指令（浮窗 → 主窗执行）。
 * 与 OrderIntent 分开：回放不该走下单执行端，避免两套语义混在一个 switch 里。
 * closeNoteModal 只在 OrderIntent（见 V25 冲 5），回放指令不碰备注状态。
 */
export type ReplayCommand =
  /** V26：tf 是发起窗周期；日历周期（W1 等）靠它在主窗现算下一根桶末尾 */
  | { type: 'togglePlay'; stepSeconds: number; tf: string }
  | { type: 'nextBar'; stepSeconds: number; tf: string }
  /** 「上一个」K 线：与 nextBar 对称，主窗执行按时间回滚订单 */
  | { type: 'prevBar'; stepSeconds: number; tf: string }
  | { type: 'nextWindow' }
  | { type: 'lotStep'; dir: 1 | -1; big: boolean }
  | { type: 'clearFocus' }
  /** 浮窗倍速按钮：改主窗全局回放倍速（真源在主窗 store） */
  | { type: 'setSpeed'; speed: number }
  /** 浮窗工具栏请求主窗执行全局删除（主窗是权威数据源） */
  | { type: 'eraseAllDrawings' }
  | { type: 'eraseAllIndicators' }

/** 回放指令执行结果（复用 OrderResult 的 {ok,error?} 形状） */
export type ReplayCommandResult = OrderResult

/**
 * 「上一个」K 线的订单回滚载荷。
 * 判定全部在主窗 training-store 完成，主进程只按这些明确清单执行 SQL。
 */
export interface RollbackSessionPayload {
  sessionId: number
  /** 要删除的平仓记录 id（其 close_time 落在回退区间内）；对应截图一并删 */
  deleteTradeIds: string[]
  /** 回滚后的余额（已扣掉区间内平仓的已实现盈亏） */
  balance: number
  /** 回滚后的游标 / 精确时间 */
  currentIndex: number
  currentBarTime: number | null
  /** 回退离开末尾时清完成标记（completed_at = NULL） */
  clearCompleted: boolean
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
