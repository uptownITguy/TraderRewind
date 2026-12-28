# 文档目录

> 面向人工快速浏览与定位的仓库文档总览。各文档内容以原文件为准；给 AI 的发现索引见 [`llms.txt`](../llms.txt)。
> 文档体系职责划分与单源真相约定见 [`AGENTS.md`](../AGENTS.md)「文档路由」。

## 1. 快速入口

| 文档名称 | 路径 | 简要说明 |
|---|---|---|
| [README.md](../README.md) | `README.md` | 中文主入口：项目简介、功能详解、快速开始、目录结构与参与贡献 |
| [README.en.md](../README.en.md) | `README.en.md` | 英文入口，与中文 README 对应 |

## 2. AI 协作与规范

| 文档名称 | 路径 | 简要说明 |
|---|---|---|
| [AGENTS.md](../AGENTS.md) | `AGENTS.md` | AI 核心入口：项目概述、快速命令、五条防错硬红线、数据边界、6 步门禁、文档路由与会话工作流 |
| [CLAUDE.md](../CLAUDE.md) | `CLAUDE.md` | Claude Code 兼容入口，仅指向 `AGENTS.md`，不复制规则 |
| [llms.txt](../llms.txt) | `llms.txt` | 给 AI 的文档发现索引，列出各文档用途并标注不适用项 |
| [CONVENTIONS.md](CONVENTIONS.md) | `docs/CONVENTIONS.md` | **编码规范唯一事实来源**：代码风格、命名、测试要求、代码审查技术标准与 AI 协作规则 |
| [CONTRIBUTING.md](../CONTRIBUTING.md) | `CONTRIBUTING.md` | 贡献流程：报告 bug、提交 PR、分支策略、提交信息、行为准则与开发环境搭建 |
| [MEMORY.md](../MEMORY.md) | `MEMORY.md` | 项目长期记忆：仓库坐标、发版流程、检查更新约定、常用命令与环境备忘 |

## 3. 当前状态与决策

| 文档名称 | 路径 | 简要说明 |
|---|---|---|
| [STATE.md](STATE.md) | `docs/STATE.md` | 当前状态快照：分支/版本、进行中、阻塞项、最近变更、下一步（会话开始读取、结束更新） |
| [ROADMAP.md](ROADMAP.md) | `docs/ROADMAP.md` | 任务队列：进行中、排队中、近期交付，不写决策原因 |
| [DECISIONS.md](DECISIONS.md) | `docs/DECISIONS.md` | 决策记录：日期、背景、备选方案、结论、影响与 TODO 清单 |
| [CHANGELOG.md](../CHANGELOG.md) | `CHANGELOG.md` | 对外变更历史，按版本记录新增、性能、修复与调整 |

## 4. 架构、数据与接口

| 文档名称 | 路径 | 简要说明 |
|---|---|---|
| [ARCHITECTURE.md](ARCHITECTURE.md) | `docs/ARCHITECTURE.md` | 当前系统架构：进程拓扑、组件与职责、数据流、模块边界、关键约束与目录映射 |
| [DATABASE.md](DATABASE.md) | `docs/DATABASE.md` | 双库数据模型（7+24 表）、迁移策略、关键表关系、缓存键隔离与禁止事项 |
| [API.md](API.md) | `docs/API.md` | IPC 接口契约、三段式中继、错误与版本策略，以及本地 MCP 索引 |
| [mcp.md](mcp.md) | `docs/mcp.md` | 本地只读 MCP 服务：工具参数、R 口径、时间口径、安全与故障排查 |

## 5. 部署与操作手册

| 文档名称 | 路径 | 简要说明 |
|---|---|---|
| [DEPLOYMENT.md](DEPLOYMENT.md) | `docs/DEPLOYMENT.md` | 环境拓扑、打包发布流程、回滚与旧仓库迁移提醒，标注监控告警不适用 |
| [add-ipc-channel.md](guides/add-ipc-channel.md) | `docs/guides/add-ipc-channel.md` | 操作手册：新增 IPC 通道的四处同步、验证与回滚 |
| [add-indicator-worker.md](guides/add-indicator-worker.md) | `docs/guides/add-indicator-worker.md` | 操作手册：新增指标与扩展 Worker 递推、内存影响评估 |
| [release.md](guides/release.md) | `docs/guides/release.md` | 操作手册：版本号、更新日志、打包、预演与 GitHub Release 发布 |

## 6. 社区与贡献模板

| 文档名称 | 路径 | 简要说明 |
|---|---|---|
| [SECURITY.md](../SECURITY.md) | `SECURITY.md` | 安全支持版本、私下漏洞报告渠道与项目安全边界 |
| [CODE_OF_CONDUCT.md](../CODE_OF_CONDUCT.md) | `CODE_OF_CONDUCT.md` | 贡献者行为准则 |
| [PULL_REQUEST_TEMPLATE.md](../.github/PULL_REQUEST_TEMPLATE.md) | `.github/PULL_REQUEST_TEMPLATE.md` | PR 描述结构与提交前自查清单 |

## 7. 附属资料与集成

| 文档名称 | 路径 | 简要说明 |
|---|---|---|
| [analysis/README.md](../analysis/README.md) | `analysis/README.md` | 基于 MCP 的复盘分析流水线与单集诊断步骤 |
| [integrations/dsh-mcp/README.md](../integrations/dsh-mcp/README.md) | `integrations/dsh-mcp/README.md` | DeepSeek Harness 的 TraderRewind MCP 接入 bundle 说明 |

---

**当前文档**：`docs/INDEX.md`（本文件，人工浏览用总目录；25 份其他文档已全部收录）。
