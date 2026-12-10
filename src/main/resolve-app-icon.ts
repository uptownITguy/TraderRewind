// ============================================================
// TraderRewind — 应用图标路径解析（主窗与弹窗共用唯一真源）
//
// A3：生产环境 files 只包含 out/**/* + package.json，build/icon.ico 不进包，
// 因此生产不能按运行时路径引用图标；图标由 exe 自身提供。
// dev 下 Electron 会退回默认图标，需要显式传 resources/icon.png。
// ============================================================

import { join } from 'path'
import { is } from '@electron-toolkit/utils'

/**
 * 返回 BrowserWindow 的 icon 参数：
 * - dev：resources/icon.png 绝对路径（与主窗历史行为一致）
 * - 生产：undefined —— 沿用 exe 自带图标，不引用未打包的 build/icon.ico
 */
export function resolveAppIcon(): string | undefined {
  return is.dev ? join(__dirname, '../../resources/icon.png') : undefined
}
