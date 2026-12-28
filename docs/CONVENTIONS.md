# 编码与协作规范

>本文件是项目编码规范的唯一事实来源。
> `CONTRIBUTING.md` 中的编码规范相关内容仅为指向本文件的链接，不构成独立规则。

## 1. 代码风格

没有强制 linter，但请**跟随周围代码的写法**，别在一个文件里混两种风格：

- 2 空格缩进、**不加分号**、字符串用单引号、多行结构留尾逗号
- TypeScript `strict` 已开启，**不要用 `any` 绕过**；确实需要时写 `unknown` 再收窄
- 组件用函数式 + hooks；跨组件状态放 `zustand` store，不要层层传 props
- 注释写**为什么**，不写**是什么**。`// i++` 这种没有信息量的注释不要留
- 中文注释里中英文之间加空格，标点用中文标点
- 新增界面文案**中英文都加**（见 `src/renderer/src/i18n/messages.ts`）

## 2. 命名约定

- IPC 通道：`src/shared/constants/ipc.ts` 中键用 `UPPER_SNAKE_CASE`，通道字符串用 `namespace:camelCase`
- 数据库表与字段：`snake_case`（见 `src/main/db/schema.ts`）
- React 组件文件用 `PascalCase.tsx`；hook 与工具文件跟随所在目录既有命名风格，不在同一目录混用两种风格
- 分支命名、提交信息格式属贡献流程，见 [CONTRIBUTING.md](../CONTRIBUTING.md)

## 3. 架构与代码审查技术标准

三条硬规矩（代码审查必查）：

1. **`shared/` 里不要 import Electron 或 React**，它被主进程与渲染进程同时引用。
2. **渲染进程不允许直接碰 Node / 数据库**，一切走 `preload` 暴露的 `window.api`。
3. **新增 IPC 通道要同时改三处**：`src/shared/constants/ipc.ts` 的通道名、`preload/index.ts` 的桥接方法、`shared/types` 里的入参/返回类型。

代码审查时还需核对：改动涉及主进程 / preload / 数据库 schema 的已重启验证；无临时日志、探针或调试代码残留（项目级完整门禁见 [AGENTS.md](../AGENTS.md) 第五节）。

## 4. 测试要求

- 提交前必须运行 `npm run typecheck`、`npm test`、`npm run build`，全部通过。
- 纯函数与窗口计算逻辑优先补 Vitest 用例，现有测试见 `tests/pane-window.test.ts`（`src/shared/utils/pane-window-math.ts` 供生产与测试共用）。
- 编译通过不等于功能通过：涉及 UI、主进程或数据库 schema 的改动，还须按 [CONTRIBUTING.md](../CONTRIBUTING.md) 完成人工验证与重启验证。

## 5. 提交与分支

提交信息格式、分支命名与 PR 流程属贡献流程，统一见 [CONTRIBUTING.md](../CONTRIBUTING.md)，本文不重复定义。

## 6. AI 协作规则

- 修改前先读取 [AGENTS.md](../AGENTS.md) 及其文档路由指向的相关文档。
- 不确定时使用 `TODO: 待确认`，不要猜测或编造命令、接口与数据。
- 会话结束按 `AGENTS.md` 的会话工作流更新状态文档。
