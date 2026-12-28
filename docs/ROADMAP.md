# 路线图与任务队列

> 只管理任务队列，不写决策原因（见 `docs/DECISIONS.md`）；当前快照见 `docs/STATE.md`。
> 会话开始读取、任务结束更新。

## 进行中

- 文档体系分批落地（按《AI 项目文档体系生成指令》）：
  - [x] 批次 1（P0）：`README.md` / `README.en.md` 更新通道描述与 `SECURITY.md` 支持版本表纠错
  - [x] 批次 2（P0）：`docs/ARCHITECTURE.md` 按当前架构重写并统一文件名大小写
  - [x] 批次 3（P1）：`docs/CONVENTIONS.md` 单源、`CONTRIBUTING.md` 精简、`AGENTS.md` 路由与会话工作流补齐
  - [x] 批次 4（P1）：`docs/STATE.md`、`docs/ROADMAP.md`、`docs/DECISIONS.md`
  - [ ] 批次 5（P2）：`docs/DATABASE.md`、`docs/API.md`、`docs/DEPLOYMENT.md`、`docs/guides/*.md`
  - [ ] 批次 6（P2/P3）：`llms.txt`、`CLAUDE.md`、PR 模板与附属 README 修正、§8 验收清单

## 排队中

- 暂无已排期的业务功能任务（以 `v0.10.9` 现有交付为基线）。

## 已完成/近期交付

- `v0.10.9`（2026-12-27）：三端统一恒定窗口 + Worker 指标底座、48B/根紧凑底座、`getCandlesBefore` 反向取页、左右补删对称、11 条 Vitest 窗口逻辑单测。
- `v0.10.9`（2026-12-27）：点击平仓记录跨窗定位与订单连线、归位与双击复位口径、浮窗补载边界修复。
- `v0.10.9`（2026-12-27）：检查更新定向自有 GitHub 仓库、单通道线路行文案收口、发版脚本与元数据同步。
