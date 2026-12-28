# API 说明

> 本项目是本地桌面应用，没有对外 HTTP 业务 API。接口分两类：进程内 IPC（主进程 ↔ 渲染层）与本地只读 MCP（外部 AI ↔ 应用）。
> 通道清单以 `src/shared/constants/ipc.ts` 为唯一事实来源（当前 213 个通道）；MCP 的完整工具参数、字段口径与故障排查见 [docs/mcp.md](mcp.md)，本文不重复。

## 1. 认证与授权

- **无账号体系、无云端鉴权**：软件完全本地运行，所有数据位于用户磁盘。
- **IPC 授权**：仅进程内调用；渲染进程不能直接访问 Node / SQLite，必须经 `src/preload/index.ts` 通过 `contextBridge` 暴露的 `window.api`。
- **本地 MCP 授权**：仅绑定 `127.0.0.1`，拒绝非本机 `Origin`，不经系统代理，且**只读**（无写接口）；多人共用一台机器时用系统账户隔离，详见 `docs/mcp.md`「安全与隐私」。

## 2. 接口契约

### 2.1 IPC 命名与调用方式

- 通道名采用 `namespace:camelCase`，常量键采用 `UPPER_SNAKE_CASE`，统一定义在 `src/shared/constants/ipc.ts`（`IPC` 对象与 `IpcChannel` 类型）。
- 调用模式：`ipcRenderer.invoke(IPC.XXX, ...args)` → `ipcMain.handle(IPC.XXX, (event, ...args) => result)`；大块 K 线/Tick 查询返回二进制 `ArrayBuffer`（结构化克隆副本），以控制跨进程开销。
- 主要命名空间：

| 命名空间 | 功能域 | 实现位置 |
|---|---|---|
| `db:*` | 数据集、K 线/Tick、会话、交易、截图、账户、日志、指标、标签、期货、统计与存储 | `src/main/ipc/db-handlers.ts` |
| `file:*` | 文件读写与导出 | `src/main/ipc/file-handlers.ts` |
| `window:*` | 窗口与浮窗管理、显示器变化通知 | `src/main/ipc/window-handlers.ts`、`src/main/windows/popup-manager.ts` |
| `sync:*` / 多窗口中继 | 回放状态总线、下单意图、回放指令、指标操作、画线增量与同步开关、焦点窗上报 | `src/main/ipc/popup-handlers.ts`、`src/renderer/src/sync/` |
| `data:*` | 数据源检查、下载管理、cTrader 凭据 | `src/main/ipc/data-handlers.ts`、`ctrader-cred-handlers.ts` |
| `settings:*` | 应用设置、图表主题广播、原生主题 | `src/main/ipc/settings-handlers.ts` |
| `mcp:*` | 本地 MCP 服务状态/启停/改端口 | `src/main/ipc/mcp-handlers.ts` |
| `update:*` | 检查更新与下载安装 | `src/main/ipc/update-handlers.ts` |
| `chart:*` / `ai:*` / `backup:*` / `display:*` | 图表截图、AI 导师、备份导入导出、跨屏缩放 | `src/main/ipc/display-handlers.ts` 等 |

### 2.2 三段式中继（多窗口）

浮窗向主窗发起的下单、回放指令、指标操作、画线同步开关等意图采用 `REQUEST → EXECUTE → RESULT` 三段式 IPC；补丁携带 `sourcePaneId` 防止回环，主窗 store 是唯一真源。完整同步模型见 [docs/ARCHITECTURE.md](ARCHITECTURE.md) 第 3.3 节。

### 2.3 本地 MCP 接口索引

默认端点 `http://127.0.0.1:47821/mcp`（MCP Streamable HTTP，JSON-RPC 2.0），提供 `list_sessions`、`list_trades`、`get_trade`、`get_trade_context`、`get_candles`、`analyze_trades` 六个工具与 `traderrewind://sessions`、`traderrewind://trades`、`traderrewind://guide` 三个资源。**工具参数、R 口径与时间口径一律以 `docs/mcp.md` 为准。**

## 3. 错误格式

- **IPC**：无统一错误包装。handler 直接返回结果或抛出异常；异常由 Electron 序列化为 `ipcRenderer.invoke` 的 Promise rejection，调用方负责捕获与提示。
- **本地 MCP**：JSON-RPC 2.0 标准错误对象；参数校验失败、服务未启动或端口被占用的表现与处理见 `docs/mcp.md`「故障排查」。

## 4. 版本策略

- IPC 通道**无版本号字段**；新增或修改通道签名必须同步改 `src/shared/constants/ipc.ts`、`src/preload/index.ts`、`src/shared/types/`，操作步骤见 [docs/guides/add-ipc-channel.md](guides/add-ipc-channel.md)。
- 本地 MCP 协议为 `2025-06-18`，兼容 `2025-03-26` / `2024-11-05`；工具契约变更需同步更新 `docs/mcp.md` 与 `integrations/dsh-mcp/README.md`。

## 5. 禁止事项

- 禁止在渲染层绕过 `preload` 直接调用 `ipcRenderer` 或访问 Node 模块。
- 禁止两个语义不同的查询复用同一缓存键前缀（如 `range:` 与 `before:`），详见 [docs/DATABASE.md](DATABASE.md) 第 4、5 节。
