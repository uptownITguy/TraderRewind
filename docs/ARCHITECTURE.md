# 架构说明

> 描述 TraderRewind 当前（v0.10.9）的系统架构与模块边界，只回答「现在是什么样」。
> 历史决策原因与任务队列不在本文范围内；AI 编码防错规则见 [AGENTS.md](../AGENTS.md)。

## 1. 系统概览

TraderRewind 是**完全本地运行**的历史行情回放与交易训练桌面工具：无账号体系、不连接交易服务器，行情与训练数据都保存在用户磁盘。

| 维度 | 当前实现 |
|---|---|
| 桌面框架 | Electron 33（main / preload / renderer 三进程模型）+ electron-vite 2 + electron-builder |
| 渲染层 | React 18 + TypeScript 5.7 + Zustand 4 + Tailwind CSS + lucide-react |
| 图表 | lightweight-charts 5 + lightweight-charts-drawing |
| 存储 | better-sqlite3 11，双 SQLite 库（WAL 模式，外键开启） |
| 并发计算 | 渲染层 Web Worker（指标递推）+ 主进程 Worker（bi5 解码） |
| 辅助 | papaparse（CSV）、lzma（历史 bi5 解析）、Vitest 2（纯函数单测） |
| 数据目录 | `<userData>/data/{kline,training}`；`TR_USER_DATA` 仅供开发期隔离 userData |

进程拓扑：

- **主进程**：窗口与浮窗生命周期、双库访问、IPC handler 注册、行情下载、自动更新、本地只读 MCP 服务。
- **preload**：通过 `contextBridge` 暴露受控 `window.api`，是渲染进程访问主进程能力的唯一通道。
- **渲染进程**：主窗口（含主图与内嵌分屏格子）与独立浮窗各自运行 React 实例；主窗 store 为跨窗状态的唯一真源。
- **Worker**：`src/renderer/src/workers/market-data.worker.ts` 负责全量指标精确递推并回传窗口切片；`src/main/workers/bi5-decode.worker.ts` 负责历史遗留 bi5 解码。

## 2. 组件与职责

### 2.1 主进程

| 组件 | 位置 | 职责 |
|---|---|---|
| 入口 | `src/main/index.ts` | 设置独立 userData、创建主窗、注册 IPC、启停数据库、更新器与 MCP 服务 |
| 窗口管理 | `src/main/windows/popup-manager.ts` | 浮窗创建与几何管理；主窗关闭即会话结束、浮窗跟随关闭；格子状态与事件转发 |
| 数据库 | `src/main/db/connection.ts`、`schema.ts`、`dataset-repo.ts`、`kline-export.ts` | 双库连接与迁移、行情数据增量落库、数据集独立 `.db` 导入导出 |
| IPC 处理 | `src/main/ipc/*.ts`（11 个 handler 文件） | 按域处理数据库、文件、窗口、设置、数据下载、更新、MCP、浮窗、显示器等请求；`candle-cache.ts` 提供范围缓存 |
| 行情服务 | `src/main/services/ctrader-mcp.ts`、`ctrader-openapi.ts`、`candle-api.ts`、`doh.ts`、`decode-pool.ts`、`ctrader-credentials.ts` | cTrader 本地 MCP 与 Open API 客户端、OKX/Binance 统一 K 线下载、DoH 解析、并发解码池、凭据管理 |
| 本地 MCP | `src/main/services/mcp-server.ts`、`mcp-tools.ts`、`trade-analytics.ts` | `127.0.0.1:47821/mcp` 只读 JSON-RPC 服务、工具定义与订单/M1 聚合分析；详见 [docs/mcp.md](mcp.md) |
| 自动更新 | `src/main/services/updater.ts` | 查询自有 GitHub `uptownITguy/TraderRewind` 的 `releases/latest`；码云通道由 `ENABLE_GITEE_CHANNEL` 布尔开关预留（默认关闭） |
| 原生辅助 | `src/main/native-theme.ts`、`resolve-app-icon.ts`、`src/main/utils/*` | 原生主题跟随、图标解析、HTTP 连接池、LZMA、测速、XLSX 导出 |

### 2.2 渲染进程

| 组件 | 位置 | 职责 |
|---|---|---|
| 根组件 | `src/renderer/src/App.tsx`、`main.tsx` | 主窗路由与面板装配 |
| 图表 | `src/renderer/src/components/chart/` | `ReplayChart.tsx`（主图）、`SecondaryChart.tsx`（分屏格子）、画线工具栏、坐标缩放与双击复位 |
| 面板 | `src/renderer/src/components/panels/` | 工作台、数据源、训练、日志、设置等业务面板 |
| 状态 | `src/renderer/src/stores/` | Zustand stores；主窗内存放回放、画线、焦点与窗口布局的真源 |
| 数据窗口 | `src/renderer/src/hooks/use-pane-data-window.ts`、`use-market-indicators-worker.ts` | 三端恒定窗口（可视 2000 + 预热 300，步长 1000，上限 3300）、左右补删、Worker 通信 |
| 浮窗 | `src/renderer/src/popup/PopupApp.tsx`、`use-popup-data-window.ts`、`popup-main.tsx` | 独立浮窗渲染与自身窗口化取数 |
| 跨窗同步 | `src/renderer/src/sync/` | 下单意图、回放指令、画线增量、焦点窗广播的收发与防回环 |
| 交互 hooks | `src/renderer/src/hooks/usePriceAxisZoom.ts`、`use-training-clock.ts`、`useDisplayScale.ts`、`use-draggable.ts` | 价格轴缩放、回放时钟、跨屏缩放、拖拽 |
| Worker | `src/renderer/src/workers/market-data.worker.ts` | 基于 `compact-bars` 底座的全量指标递推与切片输出 |
| 国际化与样式 | `src/renderer/src/i18n/`、`styles/` | 中英词典（`messages.ts`）、全局样式与主题变量 |

### 2.3 共享层与工具

- `src/shared/constants/`：`ipc.ts`（IPC 通道名，当前 213 个）、`catalog.ts`（品种与数据源目录）、`trading.ts`（交易常量）。
- `src/shared/types/`：主/渲染共享的类型定义（含 `drawing.ts`、`multi-window.ts`、`mcp.ts` 等）。
- `src/shared/utils/`：`pane-window-math.ts`（窗口纯函数，供生产与 Vitest 共用）、`compact-bars.ts`（48B/根紧凑底座与惰性 `Bar` 视图）、指标、时间周期、盈亏与 RR 等纯函数。
- 根目录 `scripts/`：图标生成、i18n 检查、CDP 调试探针、`release-gh.mjs` / `release-gitee.mjs` 发版脚本。

## 3. 数据流

### 3.1 行情入库

cTrader 本地 MCP（`127.0.0.1:9876/mcp/`）、cTrader Open API 与 OKX / Binance 公开接口 → `candle-api.ts` 统一适配器翻页拉取 → `dataset-repo.ts` 增量合并写入 `market.db` 的 `candles` 表；M5～MN1 周期由 M1 聚合，断档记录写 `dataset_download_gaps`。

### 3.2 图表窗口化与指标

1. 主窗 / 分屏格子 / 浮窗各自通过 `use-pane-data-window` 或 `use-popup-data-window` 发起 `DB_GET_CANDLES_RANGE` / `DB_GET_CANDLES_BEFORE` / `DB_GET_CANDLES_AFTER` 请求；主进程 `candle-cache.ts` 按 `range:` 与 `before:` 不同前缀缓存，反向取页使用 `WHERE time < ? ORDER BY time DESC LIMIT ?`。
2. 返回的二进制切片由 `compact-bars.ts` 组织为 `Float64Array` 紧凑底座（48B/根），UI 侧按需生成惰性 `Bar` 视图。
3. `market-data.worker.ts` 对全量数据精确递推指标，回传窗口切片（transferable ArrayBuffer）；`use-market-indicators-worker.ts` 以 `configVersion` 管理配置变更与尾部增量。
4. 图表库只接收 `viewBars` 窗口切片，视野操作基于窗口逻辑下标；左右补删按真实根数对称执行，左补保留重叠段以维持时间锚点，触底由 `reachedHistoryStart` 标记而非清空画面。

### 3.3 多窗同步与回放

- 主窗 store 是回放进度、画线、工具武装与焦点状态的唯一真源；浮窗与分屏格子经三段式 IPC 中继下单意图、回放指令、指标操作与画线同步开关，补丁带 `sourcePaneId` 防止回环。
- 焦点窗上报决定画线广播源；画线增量独立通道同步，不进入 150ms 高频回放快照。
- 点击平仓记录触发跨窗定位：主窗与副窗同时校验 `entryTime` / `exitTime`，按窗口切片重算视野并强制重绘订单连线。

### 3.4 本地只读查询

外部 AI 客户端经 `http://127.0.0.1:47821/mcp` 调用 `list_sessions`、`list_trades`、`get_trade`、`get_trade_context`、`get_candles`、`analyze_trades`，由 `trade-analytics.ts` 直接读取双库并归一化口径；不提供任何写接口。

## 4. 模块边界与依赖规则

1. **`shared/` 不得依赖 Electron 或 React**：它被主进程与渲染进程同时引用，只允许类型、常量与纯函数。
2. **渲染进程不得直接访问 Node、SQLite 或文件系统**：一律经 `preload/index.ts` 暴露的 `window.api` 与 IPC 通道。
3. **新增 IPC 通道必须三处同步**：`src/shared/constants/ipc.ts`（通道名）、`src/preload/index.ts`（桥接方法）、`src/shared/types/`（入参/返回类型）。
4. **主进程持有浮窗生命周期**：浮窗几何与格子状态经 `PopupManager` 转给主窗口；主窗关闭时所有浮窗跟随关闭。
5. **主窗 store 唯一真源**：跨窗画线/工具/焦点状态由主窗分配版本并广播，任何一侧不得自行充当真源。
6. **缓存键按接口语义隔离**：`range` 与 `before` 类查询不得共用缓存前缀。

## 5. 关键约束

- **内存基线（8GB）**：全量 K 线不常驻 UI 对象堆；恒定窗口 + 48B/根紧凑底座 + transferable ArrayBuffer + 带上限 LRU 缓存 + 卸载清理；方案需标注内存影响。
- **三端一致性**：主窗、分屏格子、独立浮窗同类交互行为同口径；已授权差异见 [AGENTS.md](../AGENTS.md)。
- **窗口下标与时间口径**：图表渲染层混用全量下标与窗口下标、秒时间戳与数组长度是高危错误源；程序化 `setVisibleLogicalRange` 必须受 `rangeGenRef` 代数守卫保护，细则见 [AGENTS.md](../AGENTS.md)。
- **热更新边界**：仅渲染进程改动可热更新；`src/main/**`、`src/preload/**` 与数据库 schema 改动必须完全重启 dev 实例。
- **安全边界**：软件无账号、无云端；本地 MCP 仅绑定 `127.0.0.1`、拒绝非本机 Origin 且只读；详情见 [docs/mcp.md](mcp.md)。
- **原生模块构建**：`better-sqlite3` 由 `postinstall` 编译匹配 Electron ABI；`electron-builder.yml` 中 `npmRebuild: false`，不得改回 `true`（Windows 上会失败）。

## 6. 目录映射

```text
TraderRewind/
├── src/
│   ├── shared/            # 主/渲染共享：constants、types、utils（无 Electron/React 依赖）
│   ├── main/              # 主进程：index.ts、db/、ipc/、services/、windows/、workers/、utils/
│   ├── preload/           # contextBridge API 暴露
│   └── renderer/src/      # 渲染层：App.tsx、components/、stores/、hooks/、popup/、
│                          #         sync/、workers/、i18n/、styles/、utils/
├── docs/                  # 架构、MCP 与截图资源
├── analysis/              # 基于 MCP 的复盘分析脚本（见 analysis/README.md）
├── integrations/dsh-mcp/  # DeepSeek Harness 接入 bundle
├── scripts/               # 图标、i18n 检查、CDP 探针、发版脚本
├── tests/                 # Vitest 窗口逻辑单测
├── AGENTS.md              # AI 编码防错门禁与文档路由
├── MEMORY.md              # 仓库坐标、发版流程与环境记忆
└── CHANGELOG.md           # 对外版本变更历史
```
