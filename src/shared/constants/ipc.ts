// ============================================================
// TraderRewind — IPC 通道常量
// 命名空间划分：db / file / window / chart / ai / data / backup / update
// ============================================================

export const IPC = {
  // ----- 数据库: 数据集 -----
  DB_LIST_GROUPS: 'db:listGroups',
  DB_CREATE_GROUP: 'db:createGroup',
  DB_RENAME_GROUP: 'db:renameGroup',
  DB_DELETE_GROUP: 'db:deleteGroup',
  DB_LIST_DATASETS: 'db:listDatasets',
  DB_GET_DATASET: 'db:getDataset',
  DB_IMPORT_DATASET: 'db:importDataset',
  DB_DELETE_DATASET: 'db:deleteDataset',
  DB_DELETE_DATASET_PROGRESS: 'db:deleteDataset:progress',
  DB_CLEAR_DATASET_DATA: 'db:clearDatasetData',
  DB_CHECK_DATASET_CONFLICT: 'db:checkDatasetConflict',
  DB_CREATE_CACHE_LINK: 'db:createCacheLink',

  // ----- 数据库: K线/Tick -----
  DB_FETCH_BARS: 'db:fetchBars',
  DB_GET_CANDLES_BEFORE: 'db:getDatasetCandlesBeforeChunkBuf',
  DB_GET_CANDLES_AFTER: 'db:getDatasetCandlesAfterChunkBuf',
  DB_GET_CANDLES_RANGE: 'db:getDatasetCandlesRangeBuf',
  DB_GET_BAR_INDEX_AT_TIME: 'db:getDatasetBarIndexAtTime',
  DB_GET_TICKS_RANGE: 'db:getDatasetTicksBufferRange',
  DB_IMPORT_TICK_FILE: 'db:importTickFile',
  DB_OPTIMIZE_TICK: 'db:optimizeTickDataset',
  DB_TICK_IMPORT_PROGRESS: 'db:tickImport:progress',
  DB_TICK_OPTIMIZE_PROGRESS: 'db:tickOptimize:progress',

  // ----- 数据库: 会话 -----
  DB_LIST_SESSIONS: 'db:listSessions',
  DB_LIST_SESSIONS_WITH_TRADES: 'db:listSessionsWithTrades',
  DB_LIST_SESSIONS_FOR_DATASET: 'db:listSessionsForDataset',
  DB_GET_SESSION: 'db:getSession',
  DB_CREATE_SESSION: 'db:createSession',
  DB_RENAME_SESSION: 'db:renameSession',
  DB_DELETE_SESSION: 'db:deleteSession',
  DB_SAVE_SESSION_STATE: 'db:saveSessionState',
  DB_SAVE_SESSION_STATE_SYNC: 'db:saveSessionStateSync',
  /** 标记回测集已完成（游标走到区间最后一根 K 线） */
  DB_COMPLETE_SESSION: 'db:completeSession',
  /** 重置回测集：清空该会话全部订单 + 游标回到起点 + 余额复位 */
  DB_RESET_SESSION: 'db:resetSession',
  /**
   * 「上一个」K 线：按成交时间回滚一小段回放。
   * 删除区间内的平仓记录（含截图）与区间内开仓的持仓、恢复跨区间持仓，
   * 与 resetSession 的全删区分开。判定在主窗 store，IPC 只做明确的执行。
   */
  DB_ROLLBACK_SESSION: 'db:rollbackSession',
  /** 统计页：已完成的回测集 + 交易统计 */
  DB_LIST_COMPLETED_SESSIONS: 'db:listCompletedSessions',
  /** 统计页「进行中回测」：未完成（completed_at 为空）的回测集，行结构与 listCompletedSessions 一致 */
  DB_LIST_ACTIVE_SESSIONS: 'db:listActiveSessions',
  DB_TOUCH_SESSION: 'db:touchSession',
  DB_UPDATE_TRAINING_SETTINGS: 'db:updateTrainingSessionSettings',
  DB_SET_SESSION_SYMBOLS: 'db:setSessionSymbols',
  DB_LIST_SESSION_SYMBOLS: 'db:listSessionSymbols',
  DB_GET_SESSION_PERF_SNAPSHOT: 'db:getSessionPerformanceSnapshot',
  DB_REVEAL_BLIND_SESSION: 'db:revealBlindSession',

  // ----- 数据库: 交易 -----
  DB_APPEND_CLOSED_TRADE: 'db:appendClosedTrade',
  DB_LIST_CLOSED_TRADES: 'db:listClosedTrades',
  DB_LIST_AGGREGATED_TRADES: 'db:listAggregatedTrades',
  DB_UPDATE_CLOSED_TRADE_SCREENSHOT: 'db:updateClosedTradeScreenshot',
  /** 日志里编辑一笔交易的「思路（备注）+ 标签」，两个一起改，避免半截状态 */
  DB_UPDATE_CLOSED_TRADE_META: 'db:updateClosedTradeMeta',
  DB_UPDATE_CLOSED_TRADE_TAGS: 'db:updateClosedTradeTags',
  DB_UPDATE_CLOSED_TRADE_ENTRY_REASON: 'db:updateClosedTradeEntryReason',
  DB_UPDATE_CLOSED_TRADE_STRATEGY: 'db:updateClosedTradeStrategyName',
  DB_UPDATE_IMPORTED_TRADE_ENTRY_REASON: 'db:updateImportedTradeEntryReason',
  DB_UPDATE_IMPORTED_TRADE_STRATEGY: 'db:updateImportedTradeStrategyName',
  DB_RENAME_TRADE_STRATEGY: 'db:renameTradeStrategyName',
  DB_CLEAR_TRADE_STRATEGY: 'db:clearTradeStrategyName',
  DB_GET_CLOSED_TRADE_SCREENSHOT: 'db:getClosedTradeScreenshot',
  DB_GET_IMPORTED_TRADE_SCREENSHOT: 'db:getImportedTradeScreenshot',
  DB_COMPUTE_MAE_MFE: 'db:computeMaeMfeForAccount',
  DB_UPDATE_TRADE_REFLECTION: 'db:updateTradeReflection',

  // ----- 数据库: 交易截图（编辑交易时从 K 线图截下来的图） -----
  DB_LIST_TRADE_SCREENSHOTS: 'db:listTradeScreenshots',
  DB_GET_TRADE_SCREENSHOT: 'db:getTradeScreenshot',
  DB_ADD_TRADE_SCREENSHOT: 'db:addTradeScreenshot',
  DB_DELETE_TRADE_SCREENSHOT: 'db:deleteTradeScreenshot',

  // ----- 数据库: 账户 -----
  DB_LIST_ACCOUNTS: 'db:listAccounts',
  DB_CREATE_ACCOUNT: 'db:createAccount',
  DB_DELETE_ACCOUNT: 'db:deleteAccount',
  DB_RENAME_ACCOUNT: 'db:renameAccount',
  DB_UPDATE_ACCOUNT_TZ: 'db:updateAccountServerTimezone',
  DB_LIST_ACCOUNT_EVENTS: 'db:listAccountEvents',
  DB_INSERT_ACCOUNT_EVENT: 'db:insertAccountEvent',
  DB_DELETE_ACCOUNT_EVENT: 'db:deleteAccountEvent',

  // ----- 数据库: 导入 -----
  DB_PARSE_JOURNAL_FILE: 'db:parseJournalFile',
  DB_IMPORT_JOURNAL_TRADES: 'db:importJournalTrades',
  DB_PARSE_IMPORTED_FILES: 'db:parseImportedFiles',
  DB_DELETE_IMPORTED_TRADES_BY_SOURCE: 'db:deleteImportedTradesBySource',
  DB_DELETE_IMPORTED_TRADE: 'db:deleteImportedTrade',

  // ----- 数据库: 日志 -----
  DB_LIST_JOURNAL_NOTES: 'db:listJournalNotes',
  DB_CREATE_JOURNAL_NOTE: 'db:createJournalNote',
  DB_UPDATE_JOURNAL_NOTE: 'db:updateJournalNote',
  DB_DELETE_JOURNAL_NOTE: 'db:deleteJournalNote',
  DB_LIST_NOTE_TEMPLATES: 'db:listNoteTemplates',
  DB_CREATE_NOTE_TEMPLATE: 'db:createNoteTemplate',
  DB_DELETE_NOTE_TEMPLATE: 'db:deleteNoteTemplate',
  DB_INSERT_NOTE_IMAGE: 'db:insertNoteImage',
  DB_GET_NOTE_IMAGE: 'db:getNoteImage',
  DB_DELETE_NOTE_IMAGE: 'db:deleteNoteImage',
  DB_COPY_NOTE_IMAGES: 'db:copyNoteImagesForTrade',
  DB_REASSIGN_NOTE_IMAGES: 'db:reassignNoteImagesForTrade',
  DB_GET_NOTE_IMAGE_USAGE: 'db:getNoteImageUsage',
  DB_LIST_NOTE_IMAGE_IDS_FOR_TRADE: 'db:listNoteImageIdsForTrade',
  DB_LIST_NOTE_IMAGE_IDS_FOR_NOTE: 'db:listNoteImageIdsForNote',

  // ----- 数据库: 指标 -----
  DB_LIST_CUSTOM_INDICATORS: 'db:listCustomIndicators',
  DB_UPSERT_CUSTOM_INDICATOR: 'db:upsertCustomIndicator',
  DB_DELETE_CUSTOM_INDICATOR: 'db:deleteCustomIndicator',

  // ----- 数据库: 标签 -----
  DB_LIST_TAG_USAGE: 'db:listTagUsage',
  DB_RENAME_TAG_EVERYWHERE: 'db:renameTagEverywhere',
  DB_REMOVE_TAG_EVERYWHERE: 'db:removeTagEverywhere',
  DB_UNDO_TAG_CHANGE: 'db:undoTagLibraryChange',

  // ----- 数据库: 期货 -----
  DB_IMPORT_CFMMC: 'db:importCfmmcStatements',
  DB_PARSE_CFMMC: 'db:parseCfmmcStatements',
  DB_LIST_FUTURES_POSITIONS: 'db:listFuturesOpenPositions',
  DB_LIST_FUTURES_SUMMARY: 'db:listFuturesDailySummary',

  // ----- 数据库: 元数据 -----
  DB_GET_META: 'db:getMeta',
  DB_SET_META: 'db:setMeta',

  // ----- 数据库: 训练统计 -----
  /** 累加某个回测集的实际训练用时（秒） */
  DB_ADD_TRAIN_SECONDS: 'db:addTrainSeconds',
  /** 工作台用的汇总：总用时 / 总交易笔数 / 会话数 */
  DB_GET_TRAINING_STATS: 'db:getTrainingStats',

  // ----- 文件操作 -----
  FILE_OPEN_CSV: 'file:openCsvFile',
  FILE_PEEK_CSV: 'file:peekCsvFile',
  FILE_READ_CSV: 'file:readCsvFile',
  FILE_SAVE_CSV: 'file:saveCsvFile',
  FILE_EXPORT_XLSX: 'file:exportXlsx',
  FILE_OPEN_JOURNAL: 'file:openJournalFile',
  FILE_SAVE_HTML: 'file:saveHtmlFile',

  // ----- 窗口 -----
  WINDOW_MINIMIZE: 'window:minimize',
  WINDOW_CLOSE: 'window:close',
  WINDOW_MAXIMIZE_TOGGLE: 'window:maximizeToggle',
  WINDOW_IS_MAXIMIZED: 'window:isMaximized',
  WINDOW_MAXIMIZED_CHANGED: 'window:maximizedChanged',
  WINDOW_REFOCUS: 'window:refocusAfterDialog',

  // ----- 多窗口：弹窗管理（主进程持有） -----
  /** 渲染进程请求按描述创建/聚焦弹窗；返回实际窗体信息 */
  WINDOW_POPUP_OPEN: 'window:popupOpen',
  WINDOW_POPUP_CLOSE: 'window:popupClose',
  WINDOW_POPUP_LIST: 'window:popupList',
  /** 弹窗把自己的几何信息报给主进程持久化 */
  WINDOW_POPUP_BOUNDS: 'window:popupBounds',
  /** 主进程 → 主窗口：弹窗开/关/几何变化 */
  WINDOW_POPUP_EVENT: 'window:popupEvent',

  // ----- 多窗口：回放状态同步总线 -----
  /** 主窗口 → 主进程（invoke）：推回放快照，主进程转发给全部弹窗 */
  SYNC_STATE_PUSH: 'sync:statePush',
  /** 主进程 → 弹窗（send）：回放快照广播 */
  SYNC_STATE_BROADCAST: 'sync:stateBroadcast',
  /** 弹窗 → 主进程（invoke）：挂载后主动拉取最近一帧快照（首帧唯一可靠路径） */
  SYNC_STATE_GET: 'sync:stateGet',

  // ----- 多窗口：下单意图中继 -----
  /** 任意窗口 → 主进程（invoke，带回执）：提交下单意图 */
  ORDER_INTENT_SUBMIT: 'order:intentSubmit',
  /** 主进程 → 主窗口（send）：请执行意图（带回执 id） */
  ORDER_INTENT_EXECUTE: 'order:intentExecute',
  /** 主窗口 → 主进程（send）：意图执行结果（带回执 id） */
  ORDER_INTENT_RESULT: 'order:intentResult',

  // ----- 多窗口：回放指令中继（V25，复用下单意图的三段式拓扑） -----
  /** 浮窗 → 主进程（invoke，带回执）：提交回放指令（播放/单步/跳窗/手数/清焦点） */
  REPLAY_COMMAND_SUBMIT: 'replay:commandSubmit',
  /** 主进程 → 主窗口（send）：请执行回放指令（带回执 id） */
  REPLAY_COMMAND_EXECUTE: 'replay:commandExecute',
  /** 主窗口 → 主进程（send）：回放指令执行结果（带回执 id） */
  REPLAY_COMMAND_RESULT: 'replay:commandResult',

  // ----- 多窗口：指标操作中继（复用下单意图的三段式） -----
  /** 主窗口 → 主进程（invoke，带回执）：把指标增删改发给指定浮窗执行 */
  INDICATOR_COMMAND: 'indicator:command',
  /** 主进程 → 目标浮窗（send）：执行指标操作（id 用于回执） */
  INDICATOR_COMMAND_EXEC: 'indicator:commandExec',
  /** 目标浮窗 → 主进程（send）：指标操作执行结果（带回执 id） */
  INDICATOR_COMMAND_RESULT: 'indicator:commandResult',

  // ----- 多窗口：清空绘图跨窗转发（主窗工具栏 → 焦点浮窗） -----
  /** 主窗口 → 主进程（send）：请求清空指定浮窗的绘图 */
  CLEAR_POPUP_DRAWINGS: 'drawings:clearPopup',
  /** 主进程 → 目标浮窗（send）：执行清空本窗绘图 */
  CLEAR_POPUP_DRAWINGS_EXEC: 'drawings:clearPopupExec',

  // ----- 多窗口：画线同步开关三段式（浮窗可切，主窗仍是唯一真源） -----
  /** 浮窗 → 主进程（invoke，带回执）：请求切换同步，随请求携带本窗画线快照 */
  SYNC_TOGGLE_REQUEST: 'sync:toggleRequest',
  /** 主进程 → 主窗口（send）：请执行切换（id 用于回执） */
  SYNC_TOGGLE_EXECUTE: 'sync:toggleExecute',
  /** 主窗口 → 主进程（send）：切换结果（id 用于回执） */
  SYNC_TOGGLE_RESULT: 'sync:toggleResult',

  // ----- 多窗口：显示器变化通知（工具栏按比例重算） -----
  /** 主进程 → 所有窗（send）：本窗所在显示器的尺寸/缩放变化（跨屏、改分辨率、插拔显示器） */
  DISPLAY_METRICS_CHANGED: 'display:metricsChanged',
  /** 任意窗 → 主进程（invoke，带回执）：主动拉取本窗所在显示器度量（首帧用） */
  DISPLAY_METRICS_GET: 'display:metricsGet',

  // ----- 多窗口：弹窗格子状态回写 -----
  /** 弹窗 → 主进程（send）→ 主窗口：格子的周期/指标/画线等本地状态变化 */
  SYNC_PANE_STATE: 'sync:paneState',

  // ----- 多窗口：画线增量同步（不进 150ms 高频快照） -----
  /**
   * 任意窗 → 主进程（invoke）：发布一条画线补丁（add/update/remove/clear）。
   * 主进程转发给主窗口与其余弹窗，并维护 author 版本号用于回环去重。
   */
  DRAWINGS_PATCH: 'sync:drawingsPatch',
  /** 主进程 → 各窗（send）：画线补丁广播 */
  DRAWINGS_PATCH_BROADCAST: 'sync:drawingsPatchBroadcast',
  /** 任意窗 → 主进程（invoke）：按版本号取画线全量（新窗口/版本落后时用） */
  DRAWINGS_GET: 'sync:drawingsGet',

  // ----- 多窗口：焦点窗上报（焦点即画线广播源） -----
  /** 浮窗 → 主进程 → 主窗（send）：浮窗改了画线工具，主窗据此更新全局武装态 */
  DRAWING_TOOL_REPORT: 'sync:drawingToolReport',
  /** bug16：锁定绘图上报（浮窗 → 主进程转主窗执行，真源在主窗 store，经快照回显） */
  LOCK_DRAWINGS_REPORT: 'sync:lockDrawingsReport',
  /** 全部隐藏绘图上报表（浮窗 → 主进程转主窗执行，真源在主窗 store，经快照回显） */
  HIDE_DRAWINGS_REPORT: 'sync:hideDrawingsReport',
  /** 任意窗 → 主进程（send）：上报本窗取得/失去焦点 */
  FOCUS_PANE_REPORT: 'focus:paneReport',
  /** bug15③：十字线时刻上报（发起窗 → 主进程转发给其他窗），跨图联动高亮 */
  CROSSHAIR_TIME_REPORT: 'crosshair:timeReport',
  CROSSHAIR_TIME_BROADCAST: 'crosshair:timeBroadcast',
  /** 主进程 → 所有窗（send）：当前焦点窗 + 参与同步的窗口数 */
  FOCUS_PANE_BROADCAST: 'focus:paneBroadcast',

  // ----- 原生标题栏主题跟随 -----
  /** 渲染进程 → 主进程（send）：主题切换后同步原生标题栏/弹窗底色 */
  THEME_UPDATE: 'theme:update',

  // ----- 图表主题广播（主窗写盘成功后立即发给浮窗）-----
  /** 主进程 → 所有浮窗（send）：主窗写盘成功后的最新图表主题 */
  CHART_THEME_BROADCAST: 'chartTheme:broadcast',

  // ----- 图表 -----
  CHART_CAPTURE_COPY: 'chart:capture-copy',
  CHART_CAPTURE_SAVE: 'chart:capture-save',

  // ----- AI -----
  AI_CHAT: 'ai:chat',
  AI_HAS_KEY: 'ai:hasKey',
  AI_SET_KEY: 'ai:setKey',
  AI_DELETE_KEY: 'ai:deleteKey',
  AI_TEST_CONNECTION: 'ai:testConnection',
  AI_ENCRYPTION_AVAILABLE: 'ai:encryptionAvailable',

  // ----- 数据下载 -----
  DATA_LIST_CATALOG: 'data:listCatalog',
  /** cTrader 本地 MCP 探活（状态灯用），只做 TCP 连接，不占用 MCP 会话 */
  DATA_MCP_STATUS: 'data:mcpStatus',
  DATA_DOWNLOAD: 'data:download',
  DATA_CANCEL: 'data:cancel',
  DATA_PROGRESS: 'data:progress',
  DATA_SCAN_LOCAL: 'data:scanLocal',
  DATA_BUNDLED_CATALOG: 'data:bundledCatalog',
  DATA_FETCH_ROLLOVERS: 'data:fetchRollovers',
  DATA_LIST_DATASETS: 'data:listDatasets',
  DATA_DELETE_DATASET: 'data:deleteDataset',
  /** 把数据集导出成一个独立的 .db 文件 */
  DATA_EXPORT_DB: 'data:exportDb',
  /** 从 .db 文件导入数据集，合并进本地行情库 */
  DATA_IMPORT_DB: 'data:importDb',

  // ----- 应用设置（数据目录等） -----
  SETTINGS_GET: 'settings:get',
  SETTINGS_CHOOSE_DIR: 'settings:chooseDir',
  SETTINGS_SET_DIR: 'settings:setDir',
  SETTINGS_REVEAL_DIR: 'settings:revealDir',
  SETTINGS_GET_CHART_THEME: 'settings:getChartTheme',
  SETTINGS_SET_CHART_THEME: 'settings:setChartTheme',
  SETTINGS_GET_TIMEZONE: 'settings:getTimezone',
  SETTINGS_SET_TIMEZONE: 'settings:setTimezone',
  // 界面语言（中文 / English）
  SETTINGS_GET_LOCALE: 'settings:getLocale',
  SETTINGS_SET_LOCALE: 'settings:setLocale',
  SETTINGS_GET_INDICATOR_PREFS: 'settings:getIndicatorPrefs',
  SETTINGS_SET_INDICATOR_PREFS: 'settings:setIndicatorPrefs',
  SETTINGS_GET_TRADE_TAGS: 'settings:getTradeTags',
  SETTINGS_SET_TRADE_TAGS: 'settings:setTradeTags',
  // 交易成本模型（手续费 + 滑点）
  SETTINGS_GET_EXECUTION_COST: 'settings:getExecutionCost',
  SETTINGS_SET_EXECUTION_COST: 'settings:setExecutionCost',
  // 自动截图：订单平仓后按哪些周期各截一张
  SETTINGS_GET_AUTO_SHOTS: 'settings:getAutoShots',
  SETTINGS_SET_AUTO_SHOTS: 'settings:setAutoShots',

  // ----- 本地 MCP 服务（只读，供外部 AI 连接） -----
  MCP_GET_STATUS: 'mcp:getStatus',
  MCP_SET_SETTINGS: 'mcp:setSettings',
  MCP_RESTART: 'mcp:restart',

  // ----- 备份 -----
  BACKUP_EXPORT: 'backup:export',
  BACKUP_IMPORT: 'backup:import',

  // ----- 更新 -----
  UPDATE_CHECK: 'update:check',
  UPDATE_GET_STATE: 'update:getState',
  UPDATE_STATUS: 'update:status',
  UPDATE_DOWNLOAD: 'update:download',
  UPDATE_INSTALL: 'update:install',
  /** 打不开自动更新时的兜底：直接跳到 GitHub 发布页 */
  UPDATE_OPEN_RELEASE_PAGE: 'update:openReleasePage',

  // ----- cTrader Open API 凭据 -----
  /** 读取凭据安全摘要（不含 secret / token 原文） */
  CTRADER_CRED_GET: 'ctrader:credGet',
  /** 保存 clientId / clientSecret 等初始配置 */
  CTRADER_CRED_SAVE: 'ctrader:credSave',
  CTRADER_CRED_CLEAR: 'ctrader:credClear',
  /** 手动触发续期（走 5036 协议消息，不依赖被阻断的 443） */
  CTRADER_CRED_REFRESH: 'ctrader:credRefresh',
  /** 生成浏览器授权 URL */
  CTRADER_CRED_AUTH_URL: 'ctrader:credAuthUrl',
  /** 用授权码换 token：先尝试程序直连，失败则返回需手动打开的 URL */
  CTRADER_CRED_EXCHANGE: 'ctrader:credExchange',
  /** 接收用户从浏览器复制回来的 token JSON */
  CTRADER_CRED_ACCEPT: 'ctrader:credAccept',

  // ----- 临时诊断（定位后退 K 线无法回放，定位后移除）-----
  /** 渲染层 → 主进程：把一条回退诊断日志追加到 userData/replay-retreat-diagnostic.log */
  DIAG_REPLAY_LOG: 'diag:replayLog',

  // ----- 数据库: 存储 -----
  DB_PERSISTENCE_RELEASE: 'db:persistenceRead:release'
} as const

export type IpcChannel = (typeof IPC)[keyof typeof IPC]
