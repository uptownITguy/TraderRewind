// ============================================================
// TraderRewind — 时间轴双击复位的共享口径（bug14①）
//
// 主图（ReplayChart）与副图/浮窗（SecondaryChart）的双击复位各自写了一份
// span / 命中带 / 价格轴宽度的魔数，改一处漏一处就是三端不一致。这里收敛成
// 一份常量 + 一个计算函数，两端统一调用。
//
// 复位语义（bug14① 拍板版）：位置 + 横向大小一起复位 —— 右端锚在当前 K 线
// +6 根留白，每根 K 线回到默认 6px，可见根数随窗口宽度自适应。
// ============================================================

/** 双击复位后的默认横向密度：每根 6px（与图表初始 barSpacing 一致） */
export const TIME_AXIS_RESET_BAR_SPACING = 6
/** 双击命中带：时间轴区域为容器底部 N px */
export const TIME_AXIS_HIT_BAND_PX = 30
/** 右侧价格轴 stub 宽度（双击命中与宽度反推都要避开它） */
export const PRICE_AXIS_STUB_PX = 72

/**
 * 按容器宽度反推复位后的可视根数：每根回到默认 6px，根数随窗宽自适应。
 * last 为当前最后一根真实 K 线的逻辑下标；下限 20 根，上限多留 20 根余量。
 */
export function computeTimeAxisResetSpan(containerWidth: number, last: number): number {
  const usable = Math.max(0, containerWidth - PRICE_AXIS_STUB_PX)
  const span = Math.round(usable / TIME_AXIS_RESET_BAR_SPACING)
  return Math.min(Math.max(20, span), last + 20)
}
