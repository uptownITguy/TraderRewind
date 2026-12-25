// ============================================================
// TraderRewind — Preload (contextBridge API)
// ============================================================

import { contextBridge, ipcRenderer } from 'electron'
import { IPC } from '../shared/constants/ipc'

const api = {
  // ----- 数据库: 分组 -----
  listGroups: () => ipcRenderer.invoke(IPC.DB_LIST_GROUPS),
  createGroup: (name: string, kind: string) => ipcRenderer.invoke(IPC.DB_CREATE_GROUP, name, kind),
  renameGroup: (id: number, name: string) => ipcRenderer.invoke(IPC.DB_RENAME_GROUP, id, name),
  deleteGroup: (id: number) => ipcRenderer.invoke(IPC.DB_DELETE_GROUP, id),

  // ----- 数据库: 数据集 -----
  listDatasets: (groupId?: number) => ipcRenderer.invoke(IPC.DB_LIST_DATASETS, groupId),
  getDataset: (id: number) => ipcRenderer.invoke(IPC.DB_GET_DATASET, id),
  deleteDataset: (id: number) => ipcRenderer.invoke(IPC.DB_DELETE_DATASET, id),

  // ----- 数据库: 会话 -----
  listSessions: () => ipcRenderer.invoke(IPC.DB_LIST_SESSIONS),
  getSession: (id: number) => ipcRenderer.invoke(IPC.DB_GET_SESSION, id),
  createSession: (params: any) => ipcRenderer.invoke(IPC.DB_CREATE_SESSION, params),
  renameSession: (id: number, name: string) => ipcRenderer.invoke(IPC.DB_RENAME_SESSION, id, name),
  deleteSession: (id: number) => ipcRenderer.invoke(IPC.DB_DELETE_SESSION, id),
  saveSessionState: (id: number, state: any) => ipcRenderer.invoke(IPC.DB_SAVE_SESSION_STATE, id, state),
  completeSession: (id: number) => ipcRenderer.invoke(IPC.DB_COMPLETE_SESSION, id),
  resetSession: (id: number, state: any) => ipcRenderer.invoke(IPC.DB_RESET_SESSION, id, state),
  /** 「上一个」K 线：按明确清单回滚一段回放（删平仓记录+截图、更新余额/游标、可清完成标记） */
  rollbackSession: (payload: import('../shared/types/multi-window').RollbackSessionPayload) =>
    ipcRenderer.invoke(IPC.DB_ROLLBACK_SESSION, payload),
  listCompletedSessions: () => ipcRenderer.invoke(IPC.DB_LIST_COMPLETED_SESSIONS),
  /** 统计页「进行中回测」：未完成的回测集列表（行结构与 listCompletedSessions 一致） */
  listActiveSessions: () => ipcRenderer.invoke(IPC.DB_LIST_ACTIVE_SESSIONS),

  // ----- 临时诊断（定位后退 K 线问题，定位后移除）-----
  /** 把一条回退诊断日志追加到主进程 userData/replay-retreat-diagnostic.log */
  diagReplay: (scope: string, msg: string) => ipcRenderer.invoke(IPC.DIAG_REPLAY_LOG, scope, msg),

  // ----- 数据库: 交易 -----
  appendClosedTrade: (trade: any) => ipcRenderer.invoke(IPC.DB_APPEND_CLOSED_TRADE, trade),
  listAggregatedTrades: (params: any) => ipcRenderer.invoke(IPC.DB_LIST_AGGREGATED_TRADES, params),
  listClosedTrades: (sessionId: number) => ipcRenderer.invoke(IPC.DB_LIST_CLOSED_TRADES, sessionId),
  /** 日志页编辑一笔交易的思路（备注）与标签；返回是否真的改到了行 */
  updateTradeMeta: (sessionId: number, tradeId: string, meta: { note?: string | null; tags?: string[] }) =>
    ipcRenderer.invoke(IPC.DB_UPDATE_CLOSED_TRADE_META, sessionId, tradeId, meta),

  // ----- 数据库: 交易截图 -----
  /** 只取元信息（宽高 / 大小 / 时间），缩略图再逐张按 id 取 */
  listTradeScreenshots: (sessionId: number, tradeId: string) =>
    ipcRenderer.invoke(IPC.DB_LIST_TRADE_SCREENSHOTS, sessionId, tradeId),
  getTradeScreenshot: (id: string) => ipcRenderer.invoke(IPC.DB_GET_TRADE_SCREENSHOT, id),
  /** dataUrl 形如 data:image/png;base64,...，主进程校验后落库 */
  addTradeScreenshot: (input: {
    sessionId: number
    tradeId: string
    dataUrl: string
    width: number
    height: number
    /** 截图对应的周期（M5 / C7 …） */
    timeframe?: string
  }) => ipcRenderer.invoke(IPC.DB_ADD_TRADE_SCREENSHOT, input),
  deleteTradeScreenshot: (id: string) =>
    ipcRenderer.invoke(IPC.DB_DELETE_TRADE_SCREENSHOT, id),

  // ----- 数据库: K线 -----
  getCandlesRange: (datasetId: number, fromTime: number, toTime: number) =>
    ipcRenderer.invoke(IPC.DB_GET_CANDLES_RANGE, datasetId, fromTime, toTime),
  getCandlesBefore: (datasetId: number, beforeTime: number, limit?: number) =>
    ipcRenderer.invoke(IPC.DB_GET_CANDLES_BEFORE, datasetId, beforeTime, limit),
  fetchBars: (datasetId: number, limit?: number) =>
    ipcRenderer.invoke(IPC.DB_FETCH_BARS, datasetId, limit),

  // ----- 数据库: 账户 -----
  listAccounts: () => ipcRenderer.invoke(IPC.DB_LIST_ACCOUNTS),
  createAccount: (params: any) => ipcRenderer.invoke(IPC.DB_CREATE_ACCOUNT, params),
  deleteAccount: (id: number) => ipcRenderer.invoke(IPC.DB_DELETE_ACCOUNT, id),

  // ----- 数据库: 日志 -----
  listJournalNotes: () => ipcRenderer.invoke(IPC.DB_LIST_JOURNAL_NOTES),
  createJournalNote: (params: any) => ipcRenderer.invoke(IPC.DB_CREATE_JOURNAL_NOTE, params),
  updateJournalNote: (id: number, params: any) => ipcRenderer.invoke(IPC.DB_UPDATE_JOURNAL_NOTE, id, params),
  deleteJournalNote: (id: number) => ipcRenderer.invoke(IPC.DB_DELETE_JOURNAL_NOTE, id),

  // ----- 数据库: 元数据 -----
  getMeta: (key: string) => ipcRenderer.invoke(IPC.DB_GET_META, key),
  setMeta: (key: string, value: string) => ipcRenderer.invoke(IPC.DB_SET_META, key, value),

  // ----- 训练统计（工作台） -----
  /** 累加某个回测集的实际训练用时（秒），前端每秒攒、够一批才发一次 */
  addSessionTrainSeconds: (id: number, seconds: number) =>
    ipcRenderer.invoke(IPC.DB_ADD_TRAIN_SECONDS, id, seconds),
  /** 汇总：总训练用时 / 总交易笔数 / 会话数 */
  getTrainingStats: () => ipcRenderer.invoke(IPC.DB_GET_TRAINING_STATS),

  // ----- 文件操作 -----
  openCsvFile: () => ipcRenderer.invoke(IPC.FILE_OPEN_CSV),
  readCsvFile: (path: string) => ipcRenderer.invoke(IPC.FILE_READ_CSV, path),
  saveCsvFile: (name: string, content: string) => ipcRenderer.invoke(IPC.FILE_SAVE_CSV, name, content),
  /** 把二维表写成真正的 .xlsx（日志页「导出 Excel」用）；带交易 id 时自动追加截图列 */
  exportXlsx: (payload: {
    fileName: string
    sheetName: string
    rows: (string | number | null)[][]
    columnWidths?: number[]
    sessionId?: number
    tradeIds?: string[]
  }) => ipcRenderer.invoke(IPC.FILE_EXPORT_XLSX, payload),

  // ----- 数据源与下载 -----
  /** `force` 跳过主进程的 60 秒品种缓存（手动「刷新品种」用） */
  listDataCatalog: (opts?: { force?: boolean }) => ipcRenderer.invoke(IPC.DATA_LIST_CATALOG, opts),
  /** cTrader 本地 MCP 探活：只做 TCP 连接，供状态灯轮询 */
  ctraderMcpStatus: () => ipcRenderer.invoke(IPC.DATA_MCP_STATUS),
  startDownload: (request: any) => ipcRenderer.invoke(IPC.DATA_DOWNLOAD, request),
  cancelDownload: (jobId: string) => ipcRenderer.invoke(IPC.DATA_CANCEL, jobId),
  listDownloadedDatasets: () => ipcRenderer.invoke(IPC.DATA_LIST_DATASETS),
  deleteDownloadedDataset: (id: number) => ipcRenderer.invoke(IPC.DATA_DELETE_DATASET, id),
  /** 导出为独立 .db；ids 传 null = 全部 */
  exportDatasetsDb: (ids: number[] | null) => ipcRenderer.invoke(IPC.DATA_EXPORT_DB, { ids }),
  /** 从 .db 导入并合并进本地行情库 */
  importDatasetsDb: () => ipcRenderer.invoke(IPC.DATA_IMPORT_DB),

  // ----- 应用设置（数据目录） -----
  getStorageInfo: () => ipcRenderer.invoke(IPC.SETTINGS_GET),
  chooseStorageDir: (kind: 'kline' | 'training') =>
    ipcRenderer.invoke(IPC.SETTINGS_CHOOSE_DIR, kind),
  setStorageDir: (kind: 'kline' | 'training', dir: string) =>
    ipcRenderer.invoke(IPC.SETTINGS_SET_DIR, kind, dir),
  revealStorageDir: (kind: 'kline' | 'training') =>
    ipcRenderer.invoke(IPC.SETTINGS_REVEAL_DIR, kind),
  getChartTheme: () => ipcRenderer.invoke(IPC.SETTINGS_GET_CHART_THEME),
  setChartTheme: (theme: any) => ipcRenderer.invoke(IPC.SETTINGS_SET_CHART_THEME, theme),
  getTimezone: () => ipcRenderer.invoke(IPC.SETTINGS_GET_TIMEZONE),
  setTimezone: (timezone: string) => ipcRenderer.invoke(IPC.SETTINGS_SET_TIMEZONE, timezone),
  getLocale: () => ipcRenderer.invoke(IPC.SETTINGS_GET_LOCALE),
  setLocale: (locale: string) => ipcRenderer.invoke(IPC.SETTINGS_SET_LOCALE, locale),
  getIndicatorPrefs: () => ipcRenderer.invoke(IPC.SETTINGS_GET_INDICATOR_PREFS),
  setIndicatorPrefs: (prefs: any) =>
    ipcRenderer.invoke(IPC.SETTINGS_SET_INDICATOR_PREFS, prefs),
  getTradeTags: () => ipcRenderer.invoke(IPC.SETTINGS_GET_TRADE_TAGS),
  setTradeTags: (tags: string[]) => ipcRenderer.invoke(IPC.SETTINGS_SET_TRADE_TAGS, tags),
  getExecutionCost: () => ipcRenderer.invoke(IPC.SETTINGS_GET_EXECUTION_COST),
  setExecutionCost: (cost: any) => ipcRenderer.invoke(IPC.SETTINGS_SET_EXECUTION_COST, cost),
  /** 自动截图周期（最多 5 个，空数组 = 关闭） */
  getAutoShotTimeframes: () => ipcRenderer.invoke(IPC.SETTINGS_GET_AUTO_SHOTS),
  setAutoShotTimeframes: (timeframes: string[]) =>
    ipcRenderer.invoke(IPC.SETTINGS_SET_AUTO_SHOTS, timeframes),

  // ----- 本地 MCP 服务 -----
  mcpGetStatus: () => ipcRenderer.invoke(IPC.MCP_GET_STATUS),
  mcpSetSettings: (patch: { enabled?: boolean; port?: number }) =>
    ipcRenderer.invoke(IPC.MCP_SET_SETTINGS, patch),
  mcpRestart: () => ipcRenderer.invoke(IPC.MCP_RESTART),

  // ----- 窗口 -----
  minimize: () => ipcRenderer.invoke(IPC.WINDOW_MINIMIZE),
  close: () => ipcRenderer.invoke(IPC.WINDOW_CLOSE),
  maximizeToggle: () => ipcRenderer.invoke(IPC.WINDOW_MAXIMIZE_TOGGLE),
  isMaximized: () => ipcRenderer.invoke(IPC.WINDOW_IS_MAXIMIZED),
  refocusAfterDialog: () => ipcRenderer.invoke(IPC.WINDOW_REFOCUS),

  // ----- 多窗口：弹窗管理 -----
  popupOpen: (desc: any) => ipcRenderer.invoke(IPC.WINDOW_POPUP_OPEN, desc),
  popupClose: (paneId: string) => ipcRenderer.invoke(IPC.WINDOW_POPUP_CLOSE, paneId),
  popupList: () => ipcRenderer.invoke(IPC.WINDOW_POPUP_LIST),

  // ----- 多窗口：回放状态总线 -----
  /** 主窗口专用：推回放快照（主进程转发给全部弹窗） */
  pushSyncState: (snapshot: any) => ipcRenderer.invoke(IPC.SYNC_STATE_PUSH, snapshot),
  /** 弹窗专用：订阅主窗口推来的回放快照 */
  onSyncState: (callback: (snapshot: any) => void) => {
    const sub = (_e: Electron.IpcRendererEvent, snapshot: any) => callback(snapshot)
    ipcRenderer.on(IPC.SYNC_STATE_BROADCAST, sub)
    return () => ipcRenderer.removeListener(IPC.SYNC_STATE_BROADCAST, sub)
  },
  /** F5：弹窗 mount 后主动拉取最近一帧快照（首帧唯一可靠路径） */
  getSyncState: () => ipcRenderer.invoke(IPC.SYNC_STATE_GET),

  // ----- 多窗口：下单意图中继 -----
  /** 弹窗专用：提交下单意图，返回主窗口的执行结果 */
  submitOrderIntent: (intent: any) => ipcRenderer.invoke(IPC.ORDER_INTENT_SUBMIT, intent),
  /** 主窗口专用：接收弹窗转来的下单意图（id 用于回执） */
  onOrderIntent: (callback: (id: number, intent: any) => void) => {
    const sub = (_e: Electron.IpcRendererEvent, id: number, intent: any) => callback(id, intent)
    ipcRenderer.on(IPC.ORDER_INTENT_EXECUTE, sub)
    return () => ipcRenderer.removeListener(IPC.ORDER_INTENT_EXECUTE, sub)
  },
  /** 主窗口专用：回报意图执行结果 */
  replyOrderIntent: (id: number, result: any) => ipcRenderer.send(IPC.ORDER_INTENT_RESULT, id, result),

  // ----- 多窗口：回放指令中继（V25，三段式） -----
  /** 浮窗专用：提交回放指令，返回主窗口的执行结果 */
  submitReplayCommand: (cmd: import('@shared/types/multi-window').ReplayCommand) =>
    ipcRenderer.invoke(IPC.REPLAY_COMMAND_SUBMIT, cmd),
  /** 主窗口专用：接收浮窗转来的回放指令（id 用于回执） */
  onReplayCommand: (
    callback: (id: number, cmd: import('@shared/types/multi-window').ReplayCommand) => void
  ) => {
    const sub = (
      _e: Electron.IpcRendererEvent,
      id: number,
      cmd: import('@shared/types/multi-window').ReplayCommand
    ) => callback(id, cmd)
    ipcRenderer.on(IPC.REPLAY_COMMAND_EXECUTE, sub)
    return () => ipcRenderer.removeListener(IPC.REPLAY_COMMAND_EXECUTE, sub)
  },
  /** 主窗口专用：回报回放指令执行结果 */
  replyReplayCommand: (
    id: number,
    result: import('@shared/types/multi-window').ReplayCommandResult
  ) => ipcRenderer.send(IPC.REPLAY_COMMAND_RESULT, id, result),

  // ----- 多窗口：指标操作中继（三段式） -----
  /** 主窗口专用：把指标增删改发给指定浮窗执行，返回是否成功（上限满为 false） */
  sendIndicatorCommand: (payload: { paneId: string; kind: 'overlay' | 'sub'; cmd: any }) =>
    ipcRenderer.invoke(IPC.INDICATOR_COMMAND, payload),
  /** 浮窗专用：接收主窗口转来的指标操作（id 用于回执） */
  onIndicatorCommand: (callback: (id: number, payload: any) => void) => {
    const sub = (_e: Electron.IpcRendererEvent, id: number, payload: any) => callback(id, payload)
    ipcRenderer.on(IPC.INDICATOR_COMMAND_EXEC, sub)
    return () => ipcRenderer.removeListener(IPC.INDICATOR_COMMAND_EXEC, sub)
  },
  /** 浮窗专用：回报指标操作结果 */
  replyIndicatorCommand: (id: number, result: { ok: boolean }) =>
    ipcRenderer.send(IPC.INDICATOR_COMMAND_RESULT, id, result),

  // ----- 清空绘图跨窗转发（主窗 → 焦点浮窗） -----
  /** 主窗口专用：请求清空指定浮窗的绘图 */
  requestPopupClear: (paneId: string) => ipcRenderer.send(IPC.CLEAR_POPUP_DRAWINGS, paneId),
  /** 浮窗专用：接收主窗转来的清空本窗绘图请求 */
  onPopupClear: (callback: () => void) => {
    const sub = () => callback()
    ipcRenderer.on(IPC.CLEAR_POPUP_DRAWINGS_EXEC, sub)
    return () => ipcRenderer.removeListener(IPC.CLEAR_POPUP_DRAWINGS_EXEC, sub)
  },

  // ----- 多窗口：画线同步开关三段式（浮窗请求 → 主窗执行 → 回执） -----
  /**
   * 浮窗专用：请求切换同步。bug7 B3 废弃 bug5 D4，不再随请求带画线快照：
   * 开关切换不回溯改变任何已有线的归属，私有线永不并入共享池。
   */
  requestSyncToggle: (payload: { paneId: string }) =>
    ipcRenderer.invoke(IPC.SYNC_TOGGLE_REQUEST, payload),
  /** 主窗口专用：接收浮窗转来的切换请求（id 用于回执） */
  onSyncToggleExecute: (callback: (id: number, payload: { paneId: string }) => void) => {
    const sub = (_e: Electron.IpcRendererEvent, id: number, payload: { paneId: string }) =>
      callback(id, payload)
    ipcRenderer.on(IPC.SYNC_TOGGLE_EXECUTE, sub)
    return () => ipcRenderer.removeListener(IPC.SYNC_TOGGLE_EXECUTE, sub)
  },
  /** 主窗口专用：回报切换结果 */
  replySyncToggle: (id: number, result: { ok: boolean }) =>
    ipcRenderer.send(IPC.SYNC_TOGGLE_RESULT, id, result),

  // ----- 显示器变化通知（工具栏响应式缩放） -----
  /** 任意窗：接收本窗所在显示器的尺寸/缩放变化，重算工具栏比例 */
  onDisplayMetricsChanged: (
    callback: (metrics: import('@shared/types/multi-window').DisplayMetrics) => void
  ) => {
    const sub = (
      _e: Electron.IpcRendererEvent,
      metrics: import('@shared/types/multi-window').DisplayMetrics
    ) => callback(metrics)
    ipcRenderer.on(IPC.DISPLAY_METRICS_CHANGED, sub)
    return () => ipcRenderer.removeListener(IPC.DISPLAY_METRICS_CHANGED, sub)
  },
  /** 任意窗：主动拉取本窗所在显示器度量（首帧可靠路径） */
  getDisplayMetrics: () =>
    ipcRenderer.invoke(IPC.DISPLAY_METRICS_GET) as Promise<
      import('@shared/types/multi-window').DisplayMetrics | null
    >,

  // ----- 多窗口：弹窗格子状态回写 -----
  /** 弹窗专用：把本地格子状态推回主窗口（周期/指标/画线） */
  pushPaneState: (paneId: string, state: any) => ipcRenderer.send(IPC.SYNC_PANE_STATE, paneId, state),
  /** 主窗口专用：接收弹窗回写的格子状态 */
  onPaneState: (callback: (paneId: string, state: any) => void) => {
    const sub = (_e: Electron.IpcRendererEvent, paneId: string, state: any) => callback(paneId, state)
    ipcRenderer.on(IPC.SYNC_PANE_STATE, sub)
    return () => ipcRenderer.removeListener(IPC.SYNC_PANE_STATE, sub)
  },

  // ----- 多窗口：画线增量同步 -----
  /** 发布画线补丁（主窗/弹窗通用）；主进程转发并广播 */
  publishDrawingsPatch: (patch: any) => ipcRenderer.invoke(IPC.DRAWINGS_PATCH, patch),
  /** 订阅画线补丁广播（主窗/弹窗通用）；按 patch.sourcePaneId 自行防回环 */
  onDrawingsPatch: (callback: (patch: any) => void) => {
    const sub = (_e: Electron.IpcRendererEvent, patch: any) => callback(patch)
    ipcRenderer.on(IPC.DRAWINGS_PATCH_BROADCAST, sub)
    return () => ipcRenderer.removeListener(IPC.DRAWINGS_PATCH_BROADCAST, sub)
  },
  /** 按版本号取画线全量（新窗口/版本落后时用） */
  getDrawings: () => ipcRenderer.invoke(IPC.DRAWINGS_GET),

  // ----- 多窗口：画线工具全局武装态 -----
  /** 浮窗专用：点工具/落笔结束后上报主窗，主窗更新全局状态并经快照下发 */
  reportDrawingTool: (tool: string | null) => ipcRenderer.send(IPC.DRAWING_TOOL_REPORT, tool),
  /** 主窗专用：接收浮窗上报的工具变化 */
  onDrawingToolReport: (callback: (tool: string | null) => void) => {
    const sub = (_e: Electron.IpcRendererEvent, tool: string | null) => callback(tool)
    ipcRenderer.on(IPC.DRAWING_TOOL_REPORT, sub)
    return () => ipcRenderer.removeListener(IPC.DRAWING_TOOL_REPORT, sub)
  },

  // ----- bug16：锁定绘图（浮窗上报 → 主窗 store 切 → 快照回显） -----
  /** 浮窗专用：点锁定按钮上报主窗 */
  reportDrawingsLocked: (on: boolean) => ipcRenderer.send(IPC.LOCK_DRAWINGS_REPORT, on),
  /** 主窗专用：接收浮窗上报的锁定切换 */
  onDrawingsLockReport: (callback: (on: boolean) => void) => {
    const sub = (_e: Electron.IpcRendererEvent, on: boolean) => callback(on)
    ipcRenderer.on(IPC.LOCK_DRAWINGS_REPORT, sub)
    return () => ipcRenderer.removeListener(IPC.LOCK_DRAWINGS_REPORT, sub)
  },

  // ----- 全部隐藏绘图（浮窗上报 → 主窗 store 切 → 快照回显） -----
  /** 浮窗专用：点全部隐藏按钮上报主窗 */
  reportDrawingsHidden: (on: boolean) => ipcRenderer.send(IPC.HIDE_DRAWINGS_REPORT, on),
  /** 主窗专用：接收浮窗上报的隐藏切换 */
  onDrawingsHideReport: (callback: (on: boolean) => void) => {
    const sub = (_e: Electron.IpcRendererEvent, on: boolean) => callback(on)
    ipcRenderer.on(IPC.HIDE_DRAWINGS_REPORT, sub)
    return () => ipcRenderer.removeListener(IPC.HIDE_DRAWINGS_REPORT, sub)
  },

  // ----- 多窗口：焦点窗上报（焦点即画线广播源） -----
  /** 任意窗 → 主进程：上报本窗取得焦点 */
  reportFocus: (paneId: string) => ipcRenderer.send(IPC.FOCUS_PANE_REPORT, paneId),
  /** 主进程 → 所有窗：当前焦点窗变化 */
  onFocusPane: (callback: (state: { focusedPaneId: string | null; windowCount: number }) => void) => {
    const sub = (_e: Electron.IpcRendererEvent, state: { focusedPaneId: string | null; windowCount: number }) => callback(state)
    ipcRenderer.on(IPC.FOCUS_PANE_BROADCAST, sub)
    return () => ipcRenderer.removeListener(IPC.FOCUS_PANE_BROADCAST, sub)
  },

  // ----- bug15③：十字线时刻跨图联动 -----
  /** 本窗十字线悬停时刻+周期宽度上报（主进程转发给除发起窗外的所有窗） */
  reportCrosshairTime: (time: number | null, source: string, spanSeconds: number) =>
    ipcRenderer.send(IPC.CROSSHAIR_TIME_REPORT, time, source, spanSeconds),
  /** 其他窗的十字线时刻广播 */
  onCrosshairTimeBroadcast: (
    callback: (time: number | null, source: string, spanSeconds: number) => void
  ) => {
    const sub = (
      _e: Electron.IpcRendererEvent,
      time: number | null,
      source: string,
      spanSeconds: number
    ) => callback(time, source, spanSeconds)
    ipcRenderer.on(IPC.CROSSHAIR_TIME_BROADCAST, sub)
    return () => ipcRenderer.removeListener(IPC.CROSSHAIR_TIME_BROADCAST, sub)
  },

  // ----- 原生标题栏主题跟随 -----
  /** 主题变化后同步原生标题栏/弹窗底色（主进程会广播给所有窗口） */
  updateNativeTheme: (theme: any) => ipcRenderer.send(IPC.THEME_UPDATE, theme),
  /** 主进程 → 各窗：主题更新通知 */
  onNativeTheme: (callback: (theme: any) => void) => {
    const sub = (_e: Electron.IpcRendererEvent, theme: any) => callback(theme)
    ipcRenderer.on(IPC.THEME_UPDATE, sub)
    return () => ipcRenderer.removeListener(IPC.THEME_UPDATE, sub)
  },
  /** 主进程 → 浮窗：主窗写盘成功后的最新图表主题（浮窗据此换 K 线 + UI 配色） */
  onChartThemeBroadcast: (callback: (theme: any) => void) => {
    const sub = (_e: Electron.IpcRendererEvent, theme: any) => callback(theme)
    ipcRenderer.on(IPC.CHART_THEME_BROADCAST, sub)
    return () => ipcRenderer.removeListener(IPC.CHART_THEME_BROADCAST, sub)
  },

  /** 主窗口专用：弹窗生命周期事件（开/关/几何） */
  onPopupEvent: (callback: (ev: any) => void) => {
    const sub = (_e: Electron.IpcRendererEvent, ev: any) => callback(ev)
    ipcRenderer.on(IPC.WINDOW_POPUP_EVENT, sub)
    return () => ipcRenderer.removeListener(IPC.WINDOW_POPUP_EVENT, sub)
  },

  // ----- 更新（GitHub Release） -----
  /** 主动检查；`autoDownload` 为 true 时发现新版立刻开始下载 */
  checkUpdate: (opts?: { autoDownload?: boolean }) =>
    ipcRenderer.invoke(IPC.UPDATE_CHECK, opts),
  getUpdateState: () => ipcRenderer.invoke(IPC.UPDATE_GET_STATE),
  downloadUpdate: () => ipcRenderer.invoke(IPC.UPDATE_DOWNLOAD),
  installUpdate: () => ipcRenderer.invoke(IPC.UPDATE_INSTALL),
  openReleasePage: () => ipcRenderer.invoke(IPC.UPDATE_OPEN_RELEASE_PAGE),

  // ----- cTrader Open API 凭据 -----
  ctraderCred: {
    /** 安全摘要：只含是否配置、尾号、剩余天数，不含任何密文 */
    get: () => ipcRenderer.invoke(IPC.CTRADER_CRED_GET),
    save: (input: {
      clientId: string
      clientSecret: string
      accessToken?: string
      refreshToken?: string
      accountId?: number | null
      environment?: 'live' | 'demo'
    }) => ipcRenderer.invoke(IPC.CTRADER_CRED_SAVE, input),
    clear: () => ipcRenderer.invoke(IPC.CTRADER_CRED_CLEAR),
    /** 手动续期（5036 协议消息，不需要访问被阻断的 443） */
    refresh: () => ipcRenderer.invoke(IPC.CTRADER_CRED_REFRESH),
    authUrl: (redirectUri?: string) => ipcRenderer.invoke(IPC.CTRADER_CRED_AUTH_URL, redirectUri),
    exchange: (params: { code: string; redirectUri?: string }) =>
      ipcRenderer.invoke(IPC.CTRADER_CRED_EXCHANGE, params),
    acceptToken: (text: string) => ipcRenderer.invoke(IPC.CTRADER_CRED_ACCEPT, text)
  },

  // ----- 事件监听 -----
  on: (channel: string, callback: (...args: any[]) => void) => {
    const subscription = (_event: Electron.IpcRendererEvent, ...args: any[]) => callback(...args)
    ipcRenderer.on(channel, subscription)
    return () => ipcRenderer.removeListener(channel, subscription)
  },

  send: (channel: string, ...args: any[]) => {
    ipcRenderer.send(channel, ...args)
  }
}

export type Api = typeof api

contextBridge.exposeInMainWorld('api', api)
