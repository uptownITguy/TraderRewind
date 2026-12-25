// ============================================================
// TraderRewind — 原生标题栏/弹窗底色主题（主进程唯一持有）
//
// C1：主进程原有的 titleBarOverlay.color / symbolColor、弹窗 backgroundColor
// 写死为深色。这里集中成一份可变状态，渲染进程主题变化时通过 IPC 更新，
// 让原生区域跟随。默认值对应 globals.css :root 的深色取值：
//   --surface-0 #0b0b0b / --surface-1 #111111 / --text-secondary #a3a3a3
// 若将来新增浅色外壳，渲染进程传入新色即可，主进程无需改代码。
// ============================================================

import type { NativeTheme } from '@shared/types/multi-window'
import type { BrowserWindow } from 'electron'
import { IPC } from '@shared/constants/ipc'

export const DARK_NATIVE_THEME: NativeTheme = {
  backgroundColor: '#0b0b0b',
  titleBarColor: '#111111',
  popupTitleBarColor: '#1a1527',
  symbolColor: '#a3a3a3'
}

let current: NativeTheme = { ...DARK_NATIVE_THEME }

/**
 * 浮窗标记：用 WeakSet 显式登记，而不是靠 URL 含 popup.html 判断。
 * 理由：主题切换可能发生在浮窗已创建但尚未 loadURL 的窗口期，那时 URL 是空的，
 * 靠 URL 会误判成主窗、刷成白色。创建时登记一次，全程可靠，且窗口销毁自动回收。
 */
const popupWindows = new WeakSet<BrowserWindow>()

export function markPopupWindow(win: BrowserWindow): void {
  popupWindows.add(win)
}

export function getNativeTheme(): NativeTheme {
  return current
}

/** 渲染进程切换主题时调用：更新状态并把所有窗口的原生区域一起刷新 */
export function applyNativeTheme(next: NativeTheme, windows: BrowserWindow[]): void {
  current = {
    backgroundColor: next.backgroundColor,
    titleBarColor: next.titleBarColor,
    popupTitleBarColor: next.popupTitleBarColor,
    symbolColor: next.symbolColor
  }
  for (const win of windows) {
    if (win.isDestroyed()) continue
    // B5：Electron 支持窗口存活期动态改 backgroundColor（浅/深外壳切换时
    // 原生标题栏背后那一层否则会留住旧色）。Windows 下个别窗口会抛错，容错跳过。
    try {
      win.setBackgroundColor(current.backgroundColor)
    } catch {
      // 该窗口不支持动态改底色，忽略
    }
    if (process.platform === 'win32') {
      // titleBarOverlay 仅 Windows 且仅 titleBarStyle:'hidden' 的窗口有效。
      // 主窗标题栏是 surface-1（白），浮窗抬头是 accent-tint（浅蓝），
      // 两份底色不同，按窗口标记分流，避免浮窗三按钮白配浅蓝脱节。
      // 个别窗口不支持时容错跳过。
      try {
        win.setTitleBarOverlay({
          color: popupWindows.has(win) ? current.popupTitleBarColor : current.titleBarColor,
          symbolColor: current.symbolColor,
          height: 36
        })
      } catch {
        // 该窗口不支持原生覆盖层，忽略
      }
    }
  }
}

/** 把当前主题推给指定窗口（新弹窗创建后调用，保证与主题一致） */
export function sendNativeTheme(win: BrowserWindow): void {
  if (!win.isDestroyed()) win.webContents.send(IPC.THEME_UPDATE, current)
}
