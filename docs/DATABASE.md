# 数据库说明

> 只描述当前数据模型、迁移策略、关键表关系与缓存边界；进程职责与目录映射见 [docs/ARCHITECTURE.md](ARCHITECTURE.md)。

## 1. 数据模型

双库按用途拆分，连接与 PRAGMA 由 `src/main/db/connection.ts` 统一管理（`journal_mode = WAL`、`foreign_keys = ON`、`synchronous = NORMAL`）：

| 库 | 默认目录 | 业务表 | 主要内容 |
|---|---|---|---|
| `market.db` | `<userData>/data/kline` | 7 | 分组、数据集、K 线、阶梯 K 线、Tick、Tick 文件、下载断档 |
| `training.db` | `<userData>/data/training` | 24 | 会话、持仓、成交、截图、日志、账户、策略、指标、期货汇总、系统元数据 |

两库另有 `_migrations` 表记录已执行的迁移版本号。

### 表清单（与 `src/main/db/schema.ts` 的 `MARKET_TABLES` / `TRAINING_TABLES` 一致）

- **行情库（7）**：`groups`、`datasets`、`candles`、`candles_ladder`、`ticks`、`tick_files`、`dataset_download_gaps`
- **训练库（24）**：`strategies`、`strategy_definitions`、`custom_indicators`、`sessions`、`session_symbols`、`positions`、`pending_orders`、`closed_trades`、`session_cash_flows`、`session_data_requirements`、`session_performance_snapshots`、`accounts`、`account_events`、`imported_trades`、`futures_daily_summary`、`futures_open_positions`、`cfmmc_period_end_lots`、`journal_notes`、`note_images`、`note_templates`、`trade_screenshots`、`s3_backup_settings`、`persistence_resource_usage`、`meta`

## 2. 迁移策略

1. **版本化迁移**：`applyMigrations()` 按版本号顺序执行 `migrations` 数组，已执行版本记录在 `_migrations(version, applied_at)`；`runMarketMigrations()` 与 `runTrainingMigrations()` 各自独立。
2. **幂等补列**：`ensureColumn()` 通过 `PRAGMA table_info` 检查并 `ALTER TABLE ADD COLUMN`，**不占用迁移版本号**，避免版本号错位漏列。
3. **结构校验**：`assertSchema()` 校验必需表与列，发现缺失时报错，避免旧库静默异常。
4. **旧单库拆分**：启动时若 `<userData>/traderrewind.db` 存在且新库缺失，`migrateLegacyIfNeeded()` 按 `MARKET_TABLES` / `TRAINING_TABLES` 复制数据，随后把 `.db`、`.db-wal`、`.db-shm` 一并改名为 `*.migrated`。
5. **数据目录切换**：关闭对应库 → 目标无库文件时复制 → 更新 `settings.json` → 重开；失败自动回滚。

## 3. 关键表与关系

- `groups` 1:N `datasets` 1:N `candles` / `candles_ladder` / `ticks` / `tick_files` / `dataset_download_gaps`，均通过 `dataset_id` 关联；K 线与 Tick 的核心索引为 `(dataset_id, time)` / `(dataset_id, time_ms)`。行情库基准是 M1，M5～MN1 由 M1 聚合。
- `sessions` 是训练主体，关联 `session_symbols`、`positions`、`pending_orders`、`closed_trades`、`session_cash_flows`、`session_data_requirements`、`session_performance_snapshots`、`journal_notes`、`trade_screenshots`。
- `sessions.dataset_id` 与 `session_symbols.dataset_id` 指向行情库数据集，但**跨库外键不生效**，仅为普通列，引用完整性由应用层保证。
- `closed_trades` 存平仓订单，`r_multiple` 为「盈亏 ÷ 平仓时止损距离」（跨单比较应用 `profit / session.risk_per_trade`，即 MCP 的 `rOnRiskTarget`）；`trade_screenshots` 存交易截图，与 Excel 导出嵌入单元格图片对应。
- `accounts` / `account_events` / `imported_trades` / `futures_*` / `cfmmc_period_end_lots` 属真实交易与期货汇总域，与训练会话域分离。

## 4. 查询与缓存边界

主进程 `src/main/ipc/candle-cache.ts` 对 K 线查询结果做双池 LRU 缓存：按结果 `count >= 5000` 分为大查询池（`MAIN_MAX = 3`）与小查询池（`POPUP_MAX = 6`），命中时刷新时间戳。

| 查询接口 | 缓存键 | SQL 取数语义 |
|---|---|---|
| `DB_GET_CANDLES_RANGE` | `${datasetId}:${fromTime}:${toTime}` | 时间区间正序取页 |
| `DB_GET_CANDLES_BEFORE` | `before:${datasetId}:${beforeTime}:${max}` | `WHERE time < ? ORDER BY time DESC LIMIT ?`，按真实 K 线根数反向取页 |

## 5. 禁止事项

- **不要手动删除 `*.migrated` 文件**：它是旧单库拆分后的恢复依据。
- **不要混用缓存键前缀**：`before:` 与 `${datasetId}:` 语义不同，串用会导致左翻命中错误区间、画面硬跳。注意当前 `invalidateDataset(datasetId)` 以 `startsWith(`${datasetId}:`)` 清理，**不会清除 `before:${datasetId}:...` 缓存**；数据集导入/删除等大批次变更后应调用 `invalidateAllCandles()` 或确认失效范围。
- **不要把缓存里的 `ArrayBuffer` 直接 transfer**：IPC 结构化克隆返回的是副本；若改 transferable 零拷贝，必须先 `buffer.slice(0)`，否则缓存本体被 detach。
- **不要跨库建外键或假设级联生效**：`market.db` 与 `training.db` 的关联由应用层维护。
- **不要提交本地数据库文件**（含 `*.db`、`*.db-wal`、`*.db-shm`、`*.migrated`）。
