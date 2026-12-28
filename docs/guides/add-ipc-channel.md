# 操作手册：新增 IPC 通道

## 前置条件

- 已阅读 [docs/CONVENTIONS.md](../CONVENTIONS.md) 三条硬规矩与 [AGENTS.md](../../AGENTS.md) 提交前 6 步门禁。
- 明确通道所属功能域（`db` / `file` / `window` / `data` / `settings` / `mcp` / `update` / 多窗口同步等）。
- 若涉及浮窗向主窗发起意图，优先复用现有三段式中继（`REQUEST → EXECUTE → RESULT`），不要新增裸 invoke 破坏主窗唯一真源。

## 步骤

1. **定义通道名**：在 `src/shared/constants/ipc.ts` 的对应分组添加 `KEY: 'namespace:camelCase'`，键用 `UPPER_SNAKE_CASE`。
2. **定义类型**：在 `src/shared/types/` 中声明入参与返回类型；跨窗传递的载荷放入 `multi-window.ts` 等共享类型文件。
3. **暴露桥接**：在 `src/preload/index.ts` 的 `api` 对象中添加 `ipcRenderer.invoke(IPC.KEY, ...)` 方法，保持命名与既有风格一致。
4. **注册 handler**：在 `src/main/ipc/<domain>-handlers.ts` 中用 `ipcMain.handle(IPC.KEY, (event, ...args) => ...)` 实现；若新建 handler 文件，须在 `src/main/index.ts` 的 `whenReady` 中调用注册函数。
5. **重启验证环境**：`src/main/**` 与 `src/preload/**` 不热更新，必须完全退出应用后重跑 `npm run dev`。

## 验证方式

- `npm run typecheck`、`npm test`、`npm run build` 全部通过。
- 重启后在目标界面实际触发该通道，确认入参、返回值与异常提示正确。
- 涉及浮窗/分屏的改动，按 [AGENTS.md](../../AGENTS.md) 第四节三端一致性清单逐项核对。
- 确认无临时探针或调试日志残留。

## 回滚方式

- 撤销上述四处（通道名、类型、preload、handler）及 `src/main/index.ts` 注册改动，重启 dev 实例确认恢复。
- 若该通道已进入 Release，回滚代码后需递增版本号并补 `CHANGELOG.md` 再发版，不可静默移除已发布通道。
