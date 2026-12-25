// 下单备注弹窗（主窗与浮窗共用同一份文案）

export const zh = {
  'noteModal.title': '开仓备注（可跳过）',
  'noteModal.hotkeyHint': '不点框不抢焦点，可直接按 {key} 下单',
  'noteModal.summary': '以 {side} {symbol} {lot} 手 · 价格 ',
  'noteModal.placeholder': '写下这笔交易的计划、理由或复盘要点…',
  'noteModal.tags': '标签'
} as const

export const en = {
  'noteModal.title': 'Order note (optional)',
  'noteModal.hotkeyHint': 'The box never steals focus — just press {key} to place the order',
  'noteModal.summary': '{side} {symbol} {lot} lots · price ',
  'noteModal.placeholder': 'Write your plan, reason, or review notes for this trade…',
  'noteModal.tags': 'Tags'
} as const
