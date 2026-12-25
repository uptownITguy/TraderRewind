// ============================================================
// TraderRewind — 图表缩放交互「正常态」选项
//
// Q2 横向锁死根因（V27 修复）：关锁用 handleScale:false 会把 LWC 的
// 所有子项（mouseWheel / pinch / axisPressedMouseMove）置成 false，
// 而恢复时只写回 axisDoubleClickReset 一项 —— 另外三项永久停在 false，
// 表现就是「拖完止损后滚轮缩放再也回不来」。
//
// LWC 的 applyOptions 对 handleScale 是合并而非替换：没写到的子项保持现状，
// 不会回到默认值。所以恢复必须显式写全所有子项。
// 一处定义、初始化与三处恢复共用，杜绝以后再漏字段。
// ============================================================

export const HANDLE_SCALE_NORMAL = {
  axisPressedMouseMove: { time: true, price: true },
  axisDoubleClickReset: { time: false, price: true },
  mouseWheel: true,
  pinch: true
}
