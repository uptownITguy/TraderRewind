// ============================================================
// TraderRewind — 画线库运行时标签中文词条（尺子 / 测量工具统计框）
//
// 这些字由 lightweight-charts-drawing 画在 canvas 上，不在属性框词条里。
// 通过 DrawingManager 的 formatLabel 钩子按 id 取本表，只改显示文字。
// 时间跨度按用户拍板用紧凑格式「4时15分」；英文模式走库默认，不用本表。
// ============================================================

export const zh = {
  'dl.bar': '{n} 根',
  'dl.span.day': '{n}天',
  'dl.span.hour': '{n}时',
  'dl.span.minute': '{n}分',
  'dl.span.second': '{n}秒',
  'dl.distance': '距离 {n} 像素',
  'dl.angle': '{n}°',
  'dl.volume': '成交量 {n}',
  'dl.caption.addText': '添加文字',
  'dl.caption.leftShoulder': '左肩',
  'dl.caption.head': '头顶',
  'dl.caption.rightShoulder': '右肩',
  'dl.caption.success': '成功',
  'dl.caption.failure': '失败'
} as const

/** 英文侧只供 MessageKey 类型对齐；运行时 formatLabel 返回 undefined 走库默认文案 */
export const en = {
  'dl.bar': '{n} bars',
  'dl.span.day': '{n}d',
  'dl.span.hour': '{n}h',
  'dl.span.minute': '{n}m',
  'dl.span.second': '{n}s',
  'dl.distance': 'distance: {n} px',
  'dl.angle': '{n}º',
  'dl.volume': 'Vol {n}',
  'dl.caption.addText': 'Add text',
  'dl.caption.leftShoulder': 'Left Shoulder',
  'dl.caption.head': 'Head',
  'dl.caption.rightShoulder': 'Right Shoulder',
  'dl.caption.success': 'SUCCESS',
  'dl.caption.failure': 'FAILURE'
} as const
