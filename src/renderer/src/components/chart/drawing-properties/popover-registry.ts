// ============================================================
// TraderRewind — 取色窗单例注册表
//
// 同一渲染进程内，多个 ColorSwatch 共用「同时只有一个取色窗打开」。
// 属性框需要两处联动：
//   · 拖动标题栏 → closeActivePopover()（关掉取色窗，草稿丢弃）
//   · Esc → isPopoverOpen() 让位，不抢先关属性框
// 每个窗口（主 / 副 / 浮）各自加载一份模块实例，互不干扰。
// ============================================================

type CloseFn = () => void

let activeClose: CloseFn | null = null

/** 注册当前打开的取色窗；若已有旧的先关掉（草稿随之丢弃）。返回注销函数。 */
export function registerPopover(close: CloseFn): () => void {
  const prev = activeClose
  activeClose = close
  if (prev && prev !== close) prev()
  return () => {
    if (activeClose === close) activeClose = null
  }
}

/** 当前是否有取色窗打开 */
export function isPopoverOpen(): boolean {
  return activeClose !== null
}

/** 关闭当前取色窗（拖动属性框时调用；草稿由弹层自身丢弃） */
export function closeActivePopover(): void {
  const close = activeClose
  activeClose = null
  close?.()
}
