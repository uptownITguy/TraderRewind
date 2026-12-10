#!/usr/bin/env bash
# TraderRewind 启动脚本（Git Bash / WSL / macOS / Linux）
# 自定位到脚本所在目录，清除会破坏 Electron 的宿主注入变量，缺依赖时自动安装。

cd "$(dirname "$0")" || exit 1

echo "============================================"
echo " TraderRewind - dev launcher"
echo "============================================"

# 宿主注入的这两个变量会让 Electron 启动时报 "app is undefined"
unset ELECTRON_RUN_AS_NODE
unset NODE_OPTIONS

if [ ! -d node_modules ]; then
  echo "[setup] 未找到 node_modules，正在执行 npm install ..."
  npm install || exit 1
fi

echo "[start] 正在启动 electron-vite dev ..."
exec npm run dev
