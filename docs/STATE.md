# 当前状态

> 会话开始读取、会话结束更新。只记录当前快照，不写决策原因（见 `docs/DECISIONS.md`）与任务排期（见 `docs/ROADMAP.md`）；对外变更见 `CHANGELOG.md`。

- 最后更新：2026-12-28
- 当前分支/版本：`main` / `v0.10.9`（`package.json` 为 `0.10.9`，已提交 HEAD `5b1cbac`）
- 当前迭代目标：按《AI 项目文档体系生成指令》分批补齐持久化文档体系，当前落地至批次 4

## 进行中

- 文档体系分批落地：批次 1（P0 事实纠错）、批次 2（架构文档重写与大小写统一）、批次 3（规范单源拆分与 `AGENTS.md` 路由补齐）已完成；批次 4（本批：`STATE.md` / `ROADMAP.md` / `DECISIONS.md`）落地中；批次 5（专项文档与指南）、批次 6（索引与收口验收）待执行。

## 阻塞项

- 无阻塞项。

## 最近重要变更

- `v0.10.9`（2026-12-27）：主窗、分屏、浮窗统一恒定窗口 + Worker 指标底座，48B/根紧凑底座与惰性 `Bar` 视图；新增 `getCandlesBefore` 反向索引取页与三端左右补删对称（1000 根）；新增 11 条 Vitest 窗口逻辑单测。
- `v0.10.9`（2026-12-27）：修复点击平仓记录跨窗定位与订单连线显示、归位与双击复位口径、浮窗左翻重叠段与触底不清空；检查更新定向自有 GitHub 仓库，码云通道以 `ENABLE_GITEE_CHANNEL` 开关预留，单通道不再渲染重复线路行。
- 仓库文档与 Issue 模板链接统一指向 `uptownITguy/TraderRewind`；新增 `AGENTS.md` 编码防错规范并同步 `MEMORY.md`（提交 `5b1cbac`）。
- 2026-12-28 文档体系批次 1–3：修正 `README.md` / `README.en.md` 更新说明与 `SECURITY.md` 支持版本表；重写 `docs/ARCHITECTURE.md`；新建 `docs/CONVENTIONS.md` 为编码规范唯一来源，精简 `CONTRIBUTING.md`，补齐 `AGENTS.md` 概述、命令、职责边界、文档路由与会话工作流。

## 下一步

- 完成批次 5：`docs/DATABASE.md`、`docs/API.md`、`docs/DEPLOYMENT.md`、`docs/guides/*.md`。
- 完成批次 6：`llms.txt`、`CLAUDE.md`、PR 模板与附属 README 修正，并按《AI 项目文档体系生成指令》§8 执行验收清单。
- 文档体系全部落地后，按 `AGENTS.md` 会话工作流在每次会话结束更新本文件与 `docs/ROADMAP.md`。
