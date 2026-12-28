# 部署说明

> TraderRewind 是本地桌面应用，无服务端部署。本文描述构建、打包、发布与回滚流程；环境凭据与常见故障备忘见 [MEMORY.md](../MEMORY.md)。

## 1. 环境拓扑

```text
开发者机器（Node >= 20 + npm）
  ├─ npm install / postinstall → electron-rebuild 编译 better-sqlite3 匹配 Electron ABI
  ├─ npm run package:win → electron-builder（输出 release/）
  │    ├─ TraderRewind-<版本>-setup.exe   NSIS 安装程序（Release 上传物）
  │    └─ TraderRewind-<版本>-x64.zip     免安装包（本地留存）
  └─ 复制资产到 release-<版本>/ → npm run release:gh → GitHub Release

用户机器（Windows 10 / 11 x64）
  └─ 安装后运行；应用内检查更新查询自有 GitHub releases/latest
```

- 打包配置：`electron-builder.yml`（`npmRebuild: false`，原生模块由 `postinstall` 独家编译；`deleteAppDataOnUninstall: false`，卸载不删用户数据）。
- 更新来源：`src/main/services/updater.ts` 固定查询 `uptownITguy/TraderRewind`，码云通道由 `ENABLE_GITEE_CHANNEL = false` 预留。
- macOS / Linux：提供 `package:mac`（dmg），从源码构建；Release 仅提供 Windows `setup.exe`。

## 2. 发布流程

1. **升版本号**：修改 `package.json` 的 `version`，遵循语义化版本。
2. **写更新日志**：在 `CHANGELOG.md` 顶部加 `## [<版本>] - <日期>`；`scripts/release-gh.mjs` 直接抠此节作为 Release 正文。
3. **打安装包**：`npm run package:win`，产物落在 `release/`（含 `setup.exe`、`-x64.zip`、`.blockmap`）。
4. **复制到发布目录**：`electron-builder.yml` 输出 `release/`，而 `scripts/release-gh.mjs` 读取 `release-<version>/`，需把 `setup.exe`（及 `.blockmap` / `.zip`）复制到 `release-<version>/`。
5. **发布到 GitHub**：`npm run release:gh`（支持 `-- --dry` 预览），创建/更新 `v<版本>` tag 的 Release 并上传 `setup.exe`。
6. **发布后核对**：远端 `main` 与本地一致、`releases/latest` 指向新版本、README 与模板链接仍指向自有仓库。

详细操作步骤见 [docs/guides/release.md](guides/release.md)。

## 3. 回滚方式

- **版本回滚**：从 GitHub Releases 下载上一版 `setup.exe` 覆盖安装即可；因 `deleteAppDataOnUninstall: false`，用户数据目录 `<userData>/data/{kline,training}` 不会被卸载清除。
- **Release 资产错误**：`scripts/release-gh.mjs` 对同一 tag 幂等，修正 `release-<版本>/` 资产后重跑即可更新对应 Release。
- **数据回滚**：用户数据由 SQLite WAL 模式与 `*.migrated` 旧库备份保护；升级前如需回退，先备份 `<userData>/data` 整目录，不要手动删除 `*.migrated`。

## 4. 迁移提醒

从原上游仓库（`liudosen/TraderRewind`）旧版迁移到自有仓库的用户，**须先手动下载安装一次自有仓库的首个 Release（v0.10.9）**，之后才会走自有仓库自动更新。

## 5. 监控与告警

- **不适用**：本软件完全本地运行、无服务端与云端服务，无服务端监控、日志采集或告警通道。
- 本地排障入口：设置页检查更新/MCP 状态、`userData/replay-retreat-diagnostic.log`（临时诊断日志）、`npm run dev` 控制台输出；`TR_DEBUG_PORT` 可开启渲染进程 CDP 调试。
