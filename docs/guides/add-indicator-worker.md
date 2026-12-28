# 操作手册：新增指标或扩展 Worker 计算

## 前置条件

- 已理解现有指标链路：`src/shared/utils/indicators.ts`（纯函数）→ `src/renderer/src/workers/market-data.worker.ts`（全量精确递推与窗口切片）→ `src/renderer/src/hooks/use-market-indicators-worker.ts`（`configVersion`、尾部增量、transferable 接收）。
- 已了解 `src/shared/utils/compact-bars.ts`（48B/根紧凑底座与惰性 `Bar` 视图）与 `src/renderer/src/hooks/use-pane-data-window.ts`（三端恒定窗口）。
- 已阅读 [AGENTS.md](../../AGENTS.md) 第一、六节（下标口径与 8GB 内存基线）。

## 步骤

1. **纯函数实现**：指标公式优先写在 `src/shared/utils/`，保证无副作用、不依赖 DOM 与 React；在 `tests/` 补 Vitest 用例（参考 `tests/pane-window.test.ts`）。
2. **接入 Worker 递推**：在 `market-data.worker.ts` 中按全量精确递推实现，不直接在渲染层对窗口切片做会失真的有状态递推；回传仍走窗口切片与 transferable `ArrayBuffer`。
3. **配置版本**：新增指标开关或参数时，确保 `configVersion` 变化能触发重算，且尾部增量不会污染历史值（误差 0）。
4. **三端核对**：按 [AGENTS.md](../../AGENTS.md) 第四节逐项确认主窗、分屏格子、独立浮窗的指标计算与展示同口径。
5. **内存影响评估**：方案与提交说明中标注内存影响；禁止常驻全量 `Bar[]` 对象或无上限缓存，遵守 8GB 内存基线。

## 验证方式

- `npm run typecheck`、`npm test`、`npm run build` 全部通过。
- 切换周期、修改指标参数、窗口左右平移与左补右删后，对比窗口切片指标值与「全量重算」基准一致（误差 0）。
- 377 天大会话下观察渲染进程内存与 `setData` 耗时，确认不退化到窗口化前的量级（约 1.2GB / 60ms）。
- 核对 effect 依赖数组包含所有读取的响应式数据，避免 Q-8 类「窗口变了但 LWC 数据未刷新」问题。

## 回滚方式

- 撤回纯函数、Worker 递推与配置项改动，确认 `configVersion` 与缓存状态复位后重启应用。
- 若已发布，按 [docs/guides/release.md](release.md) 递增版本并补变更说明后重发。
