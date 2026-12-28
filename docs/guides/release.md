# 操作手册：发版操作

## 前置条件

- 当前分支为 `main`，工作区干净，远端 main 与本地一致。
- 已阅读 [MEMORY.md](../../MEMORY.md) 的「发版流程」与「凭据与环境备忘」。
- 本机 git 凭据具备 `repo` 权限的 GitHub token（`scripts/release-gh.mjs` 经 `git credential fill` 读取，不落盘、不打印）。

## 步骤

1. **升版本号**：修改 `package.json` 的 `version`（语义化版本）。
2. **补更新日志**：在 `CHANGELOG.md` 顶部新增 `## [<版本>] - <日期>`；发版脚本直接抠该节作为 Release 正文。
3. **同步文档链接**：检查 README 中/英与 Issue / PR 模板链接仍指向 `uptownITguy/TraderRewind`。
4. **打安装包**：`npm run package:win`，产物落在 `release/`；若首次打包报 `winCodeSign` 符号链接错误，按 `MEMORY.md` 手动解压缓存后重跑。
5. **复制资产**：将 `release/` 下 `TraderRewind-<版本>-setup.exe`（及 `.blockmap` / `-x64.zip`）复制到 `release-<version>/`，与 `scripts/release-gh.mjs` 读取目录一致。
6. **预演并发布**：先 `npm run release:gh -- --dry` 预览，再 `npm run release:gh` 创建/更新 `v<版本>` Release 并上传 `setup.exe`。
7. **推送 main**：按项目约定提交并推送到 GitHub 远端；若遇 `schannel: server closed abruptly`，加 `-c http.sslBackend=openssl`。

## 验证方式

- `npm run typecheck`、`npm test`、`npm run build` 全部通过。
- GitHub `releases/latest` 指向新版本，Release 正文与 `CHANGELOG.md` 对应节一致，`setup.exe` 可下载安装。
- 应用内「检查更新」能识别新版本；从上游旧仓库迁移的机器需手动覆盖安装一次首个自有仓库 Release。

## 回滚方式

- Release 资产有误：修正 `release-<版本>/` 后重跑 `npm run release:gh`（同 tag 幂等更新）。
- 版本缺陷：从 GitHub Releases 取上一版 `setup.exe` 覆盖安装；用户数据目录不随卸载删除，详见 [docs/DEPLOYMENT.md](../DEPLOYMENT.md) 第 3 节。
