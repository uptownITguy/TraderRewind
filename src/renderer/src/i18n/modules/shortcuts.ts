// 快捷键唯一键位表（主窗主图 / 主窗副图格 / 浮窗逐键同义）

export const zh = {
  'shortcuts.title': '快捷键',
  'shortcuts.desc': '主图、分屏副图格与浮窗逐键同义；输入框聚焦时全局快捷键不抢键。',
  'shortcuts.group.playback': '回放',
  'shortcuts.group.trade': '交易',
  'shortcuts.group.view': '视图',
  'shortcuts.group.general': '通用',
  'shortcuts.stepPlay':
    '浮窗发起播放按浮窗周期推进；主窗自己按 Enter 恢复主窗选中格口径。',
  'shortcuts.enter': '播放 / 暂停',
  'shortcuts.shiftLeft': '上一根 K 线（按本窗周期，回退并撤销这段成交）',
  'shortcuts.shiftRight': '下一根 K 线（按本窗周期）',
  'shortcuts.space': '归位到最新（只动本窗）',
  'shortcuts.t': '跳到下一交易时段',
  'shortcuts.buy': '买入：摆单 → 进备注 → 下单',
  'shortcuts.sell': '卖出：摆单 → 进备注 → 下单',
  'shortcuts.noteFast': '备注框内空备注时同方向键：跳过备注直接成交',
  'shortcuts.noteSubmit': '备注框外同方向键 / 确认按钮：带备注成交',
  'shortcuts.c': '平最早一笔；400ms 内连按全平',
  'shortcuts.lr': '切换本窗周期',
  'shortcuts.ud': '手数 ±0.01',
  'shortcuts.shiftUD': '手数 ±0.1',
  'shortcuts.esc': '关备注 → 撕待确认单 → 清聚焦 / 取消画线',
  'shortcuts.delete': '删除选中画线'
} as const

export const en = {
  'shortcuts.title': 'Keyboard shortcuts',
  'shortcuts.desc':
    'Main chart, split-pane charts and popups share the same keys. Global shortcuts never steal keys from input fields.',
  'shortcuts.group.playback': 'Replay',
  'shortcuts.group.trade': 'Trading',
  'shortcuts.group.view': 'View',
  'shortcuts.group.general': 'General',
  'shortcuts.stepPlay':
    'Playback started from a popup advances by that popup timeframe; pressing Enter in the main window restores the main selected-pane step.',
  'shortcuts.enter': 'Play / pause',
  'shortcuts.shiftLeft': 'Previous bar (at this pane timeframe, rewinds and undoes trades)',
  'shortcuts.shiftRight': 'Next bar (at this pane timeframe)',
  'shortcuts.space': 'Recenter to latest (this pane only)',
  'shortcuts.t': 'Jump to next trading window',
  'shortcuts.buy': 'Buy: arm → note → submit',
  'shortcuts.sell': 'Sell: arm → note → submit',
  'shortcuts.noteFast': 'Same side key with empty note in the box: skip note and submit',
  'shortcuts.noteSubmit': 'Same side key outside the box / Confirm: submit with note',
  'shortcuts.c': 'Close oldest; press twice within 400ms to close all',
  'shortcuts.lr': 'Cycle this pane timeframe',
  'shortcuts.ud': 'Lot ±0.01',
  'shortcuts.shiftUD': 'Lot ±0.1',
  'shortcuts.esc': 'Close note → cancel pending order → clear focus / drawing tool',
  'shortcuts.delete': 'Delete selected drawing'
} as const
