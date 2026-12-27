# 项目记忆（MEMORY）

> 本文是给「未来会再次打开这个项目的人 / AI」看的长期记忆。
> 记录的是「这个项目是谁的、仓库在哪、怎么发版」这类不会随代码改动而变的上下文，
> 而不是某次提交的细节。改动细节请看 [CHANGELOG.md](CHANGELOG.md)。

## 一句话定位

**TraderRewind** —— 历史行情回放与交易训练工具。把行情当录像看，在上面反复练手。
完全本地运行，不连交易服务器，数据都存在用户自己磁盘上。

- 桌面应用：Electron 33 + React 18 + TypeScript + better-sqlite3 + lightweight-charts
- 许可证：Apache-2.0
- 作者 / 维护者：**uptownITguy**（基于 `liudosen/TraderRewind` fork 并独立维护，Apache-2.0）

## 仓库（自有单仓库）

| 平台 | 仓库地址 | 本地 remote | 备注 |
| --- | --- | --- | --- |
| GitHub | https://github.com/uptownITguy/TraderRewind | `origin`（HTTPS） | 唯一发布主站 |

关键点：

- 应用内检查更新与发版脚本均指向自有仓库 `uptownITguy/TraderRewind`。
- 码云通道预留但未启用：`src/main/services/updater.ts` 中 `ENABLE_GITEE_CHANNEL = false`，
  创建自有码云仓库后改 `GITEE_OWNER` 并打开开关即可恢复双通道测速与故障切换。

## 发版流程（核心记忆）

每次升级开发出新功能，标准发版动作是：

1. **升版本号**：改 `package.json` 的 `version`，并遵循语义化版本。
2. **写更新日志**：在 `CHANGELOG.md` 顶部加一节 `## [<版本>] - <日期>`（Keep a Changelog 格式）。
   发版脚本会直接从 CHANGELOG 里抠这一节作为 Release 正文。
3. **打安装包**：`npm run package:win`，产物落在 `release/` 下：
   - `TraderRewind-<版本>-setup.exe` —— NSIS 安装程序（Release 只上传这个）
   - `TraderRewind-<版本>-x64.zip` —— 免安装包（留本地）
4. **复制发布目录**：`electron-builder.yml` 输出 `release/`，而 `scripts/release-gh.mjs` 读取
   `release-<version>/`，需把 `setup.exe`（及 `.blockmap` / `.zip`）复制到 `release-<version>/`。
5. **发布到 GitHub**：`npm run release:gh`（支持 `-- --dry` 先预览），建 / 更新 `v<版本>` tag 的
   Release 并上传 `setup.exe`，正文来自 CHANGELOG。

**凭据与环境备忘**：

- 代码推送走本机 HTTPS 凭据；若 `git push` 报 `schannel: server closed abruptly`，
  加 `-c http.sslBackend=openssl` 即可直连 github.com。
- Release 脚本用 `git credential fill` 从本机 git 凭据读带 `repo` 权限的 token
  （或环境变量 `GITHUB_TOKEN`），**不落盘、不打印**，走 `api.github.com`。
- 首次打包若 `winCodeSign-2.6.0.7z` 解压报「无法创建符号链接」（darwin 的 dylib），
  用 `7za x -bd -y <7z> -o"%LOCALAPPDATA%\electron-builder\Cache\winCodeSign\winCodeSign-2.6.0" "-xr!darwin/*"`
  手动解压一次缓存后重跑 `package:win` 即可。

## 检查更新约定

- 应用内检查更新只查自有 GitHub `uptownITguy/TraderRewind` 的 `releases/latest`
  （见 `src/main/services/updater.ts`），单通道时不渲染重复线路行。
- 从原仓库旧版迁移时，需先手动安装一次自有仓库的首个 Release，之后才会走自有仓库自动更新。
- 码云通道以 `ENABLE_GITEE_CHANNEL = false` 开关预留，启用步骤见
  `G:\GeminiWorks\TraderRewind-检查更新定向自有仓库修改方案-V1.md` 第五节。

## 常用命令速查

| 命令 | 作用 |
| --- | --- |
| `npm run dev` | 开发环境（渲染进程热更新；主进程/preload/schema 改动要完全重启） |
| `npm run typecheck` | 类型检查，提交前必跑 |
| `npm test` | Vitest 核心窗口逻辑单测 |
| `npm run build` | 构建到 `out/` |
| `npm run package:win` | 打 Windows 安装包（setup.exe + x64.zip，输出到 `release/`） |
| `npm run release:gh` | 发布 GitHub Release（读取 `release-<version>/`） |
| `npm run release:gitee` | 码云发版脚本（码云未启用，暂不使用） |
| `npm run icons` | 由 `build/logo.svg` 重生成各尺寸图标 |

## 需要记住的硬约束

- **主进程 / preload / 数据库 schema 改动不热更新**，必须完全退出应用重开。
- `better-sqlite3` 是原生模块，升级 Electron 后要 `npm run rebuild`；构建时 `npmRebuild: false`，
  ABI 编译交给 `postinstall` 独家负责，别改回 `true`（Windows 上会失败）。
- 数据默认在 `<userData>/data/{kline,training}`；旧版单库 `traderrewind.db` 首次启动自动拆分，
  改名 `*.migrated`，**不要手动删**。
- 提交信息走 Conventional Commits（英文 type + 中文描述），合并用 Squash merge，只维护 `main` 分支。
- 新增 IPC 通道要同步改三处：`shared/constants/ipc.ts`、`preload/index.ts`、`shared/types`。
- **AI 编码防错规范见 [AGENTS.md](AGENTS.md)**：五条硬红线、数据边界与翻页铁律、二分契约法、三端一致性清单、提交前 6 步门禁。

## 发版前核对与迁移提醒

- 发版前依次核对：版本号已递增 → `CHANGELOG.md` 已加新节 → `release/` 资产已复制到 `release-<version>/` → 相关文档链接（README / 模板 / 元数据）已同步。
- 从原仓库（`liudosen/TraderRewind`）旧版迁移到自有仓库时，用户**需先手动下载安装一次自有仓库的首个 Release**，之后才会走自有仓库自动检查更新。
