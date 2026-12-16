// ============================================================
// TraderRewind — 画线工具栏 13 分组定义（对齐 TradingView 侧边栏顺序）
//
// 分组与顺序依据「画线工具优化1.docx」截图：
// 光标 → 趋势线 → 斐波那契 → 形状 → 文字 → 形态 → 预测 → 测量
// → 磁铁 → 全部隐藏 → 锁定绘图 → 同步 → 删除。
//
// 图标全部复用项目已有的 TradingView 官方 SVG（KIND_TO_SVG），
// 「缺」项指库无对应 DrawingKind、点不出线的工具：仍显示官方图标 + 灰色 + 「缺」标记，
// 但不可选中。项目独有可能库支持的工具收进对应组末尾，避免丢功能入口。
// ============================================================

import type { DrawingKind } from 'lightweight-charts-drawing'
import { KIND_TO_SVG } from './drawing-icon-map'

export type GroupId =
  | 'cursor'
  | 'trend'
  | 'fib'
  | 'shape'
  | 'text'
  | 'pattern'
  | 'forecast'
  | 'measure'
  | 'magnet'
  | 'hide'
  | 'lock'
  | 'sync'
  | 'trash'

export type GroupAction =
  | 'cursor'
  | 'crosshair'
  | 'clear'
  | 'sync'
  | 'hide'
  | 'lock'
  | 'magnet-strong'
  | 'magnet-weak'
  | 'erase-drawings'
  | 'erase-indicators'
  | 'erase-both'
  | 'eraser'

export interface GroupItem {
  key: string
  zh: string
  en?: string
  /** 官方 SVG id（LineToolXxx）或 lucide 标识（cursor/hide/lock/sync/...） */
  icon: string
  /** 可武装的画线工具 */
  tool?: DrawingKind
  /** 功能动作（非画线工具） */
  action?: GroupAction
  /** 库无对应工具：灰色 + 「缺」，不可选 */
  missing?: boolean
  /** 动态数量标签：主窗渲染时用跨窗实际条数替换「N/M」；浮窗无计数时用通用文案 */
  dynamic?: 'drawings' | 'indicators' | 'both'
  /** 浮窗（无计数）时显示的通用文案，不带数字 */
  genericZh?: string
  genericEn?: string
}

export interface ToolGroup {
  id: GroupId
  zh: string
  en: string
  /** 默认组图标（无「上次使用」记忆时） */
  icon: string
  /** 有子菜单的组；功能按钮组（hide/lock/sync）无 items */
  items?: GroupItem[]
  /** 无子菜单的功能按钮动作 */
  action?: 'hide' | 'lock' | 'sync'
  /** 组前加分隔线 */
  sepBefore?: boolean
}

/**
 * bug15③：工具值 = 库画线工具 + 十字线模式 + null（移动光标）。
 * 十字线不是画线工具（bridge 收到时按 null 处理），但走同一个 tool 通道，
 * 以便跨窗同步与默认光标语义复用。
 */
export type ToolKind = DrawingKind | 'crosshair' | 'eraser' | null

const S = (kind: DrawingKind): string => KIND_TO_SVG[kind] || ''
const T = (kind: DrawingKind, zh: string, en?: string): GroupItem => ({
  key: kind,
  zh,
  en,
  icon: S(kind),
  tool: kind
})
const M = (key: string, zh: string, en: string, icon: string): GroupItem => ({
  key: `miss:${key}`,
  zh,
  en,
  icon,
  missing: true
})
const A = (key: string, zh: string, en: string, icon: string, action: GroupAction): GroupItem => ({
  key: `act:${key}`,
  zh,
  en,
  icon,
  action
})

export const GROUPS: ToolGroup[] = [
  {
    id: 'cursor',
    zh: '光标',
    en: 'Cursor',
    icon: 'cursor',
    items: [
      A('move', '移动', 'Move', 'cursor', 'cursor'),
      M('dot', '圆点', 'Dot', 'dot'),
      // bug15③：原 missing 占位做成真身 —— TradingView 式十字线 + 多图联动（默认光标）
      // icon 走官方 SVG 通道（LineToolCrossLine），与工具栏其它图标同一显示逻辑
      A('crosshair', '十字', 'Crosshair', 'cross-line', 'crosshair'),
      A('erase', '橡皮擦', 'Eraser', 'cursor-eraser', 'eraser')
    ]
  },
  {
    id: 'trend',
    zh: '趋势线',
    en: 'Trend Lines',
    icon: S('trend-line'),
    items: [
      T('trend-line', '趋势线', 'Trend Line'),
      T('arrow', '箭头', 'Arrow'),
      T('ray', '射线', 'Ray'),
      T('info-line', '信息线', 'Info Line'),
      T('extended-line', '延长线', 'Extended Line'),
      T('trend-angle', '趋势线角度', 'Trend Angle'),
      T('horizontal-line', '水平线', 'Horizontal Line'),
      T('horizontal-ray', '水平射线', 'Horizontal Ray'),
      T('vertical-line', '垂直线', 'Vertical Line'),
      T('cross-line', '十字线', 'Cross Line'),
      T('parallel-channel', '平行通道', 'Parallel Channel'),
      T('regression-trend', '回归趋势线', 'Regression Trend'),
      T('flat-top-bottom', '平滑顶/底', 'Flat Top/Bottom'),
      T('disjoint-channel', '不相交通道', 'Disjoint Channel'),
      T('pitchfork', '分叉线', 'Pitchfork'),
      // 分叉线（B1-a 拍板保留）；其余项目独有工具已并入各自所属组，避免重复入口
      T('schiff-pitchfork', '希夫分叉线', 'Schiff Pitchfork'),
      T('modified-schiff-pitchfork', '改良希夫分叉线', 'Modified Schiff'),
      T('inside-pitchfork', '内部分叉线', 'Inside Pitchfork')
    ]
  },
  {
    id: 'fib',
    zh: '斐波那契/江恩',
    en: 'Fibonacci / Gann',
    icon: S('fib-retracement'),
    items: [
      T('fib-retracement', '斐波那契回撤', 'Fib Retracement'),
      T('trend-based-fib-extension', '斐波那契趋势扩展', 'Fib Extension'),
      T('gann-box', '江恩箱', 'Gann Box'),
      T('gann-fan', '江恩角度线', 'Gann Fan'),
      // 项目独有（库支持）
      T('fib-time-zone', '斐波那契时区', 'Fib Time Zone'),
      T('fib-circles', '斐波那契圆', 'Fib Circles'),
      T('fib-speed-resistance-fan', '斐波那契扇形', 'Fib Fan'),
      T('fib-speed-resistance-arcs', '斐波那契弧线', 'Fib Arcs'),
      T('fib-spiral', '斐波那契螺旋', 'Fib Spiral'),
      T('fib-wedge', '斐波那契楔形', 'Fib Wedge'),
      T('fib-channel', '斐波那契通道', 'Fib Channel'),
      T('trend-based-fib-time', '趋势斐波那契时间', 'Trend Fib Time'),
      T('gann-square', '江恩方阵', 'Gann Square'),
      T('gann-square-fixed', '江恩方阵（固定）', 'Gann Square Fixed')
    ]
  },
  {
    id: 'shape',
    zh: '形状',
    en: 'Shapes',
    icon: S('brush'),
    items: [
      T('brush', '笔刷', 'Brush'),
      T('highlighter', '荧光笔', 'Highlighter'),
      T('rectangle', '矩形', 'Rectangle'),
      T('rotated-rectangle', '旋转矩形', 'Rotated Rectangle'),
      T('circle', '圆', 'Circle'),
      T('ellipse', '椭圆', 'Ellipse'),
      T('polyline', '折线', 'Polyline'),
      T('triangle', '三角形', 'Triangle'),
      T('curve', '曲线', 'Curve'),
      T('path', '路径', 'Path'),
      // 项目独有（库支持）
      T('sector', '扇形', 'Sector'),
      T('arc', '弧线', 'Arc'),
      T('double-curve', '双曲线', 'Double Curve')
    ]
  },
  {
    id: 'text',
    zh: '文字',
    en: 'Text',
    icon: S('text'),
    items: [
      T('text', '文字', 'Text'),
      T('note', '注释', 'Note'),
      T('price-note', '价格注释', 'Price Note'),
      T('callout', '标注', 'Callout'),
      T('comment', '评论', 'Comment'),
      T('price-label', '价格标签', 'Price Label'),
      // 箭头标记 5 项：TV 归 Annotation 注释类（V2 按 UI 实际分组对齐 TV）
      T('arrow-marker', '箭头标记', 'Arrow Marker'),
      M('arrow-left', '向左箭头', 'Arrow Left', 'LineToolArrowMarkLeft'),
      M('arrow-right', '向右箭头', 'Arrow Right', 'LineToolArrowMarkRight'),
      T('arrow-mark-up', '向上箭头', 'Arrow Up'),
      T('arrow-mark-down', '向下箭头', 'Arrow Down'),
      // 项目独有（库支持）
      T('pin', '图钉', 'Pin'),
      T('signpost', '路标', 'Signpost'),
      T('flag-mark', '旗帜标记', 'Flag Mark'),
      T('font-icon', '字体图标', 'Font Icon'),
      T('image', '图片', 'Image'),
      T('table', '表格', 'Table')
    ]
  },
  {
    id: 'pattern',
    zh: '形态',
    en: 'Patterns',
    icon: S('xabcd-pattern'),
    items: [
      T('xabcd-pattern', 'XABCD 形态', 'XABCD'),
      T('triangle-pattern', '三角形态', 'Triangle Pattern'),
      T('head-and-shoulders', '头肩型', 'Head & Shoulders'),
      T('abcd-pattern', 'ABCD 形态', 'ABCD'),
      T('elliott-impulse', '艾略特推动浪', 'Elliott Impulse'),
      T('elliott-correction', '艾略特调整浪', 'Elliott Correction'),
      T('cyclic-lines', '循环线', 'Cyclic Lines'),
      // 项目独有（库支持）
      T('cypher-pattern', '密码形态', 'Cypher Pattern'),
      T('three-drives-pattern', '三推形态', 'Three Drives'),
      T('elliott-triangle', '艾略特三角浪', 'Elliott Triangle'),
      T('elliott-double-combo', '艾略特双组合', 'Elliott Double Combo'),
      T('elliott-triple-combo', '艾略特三组合', 'Elliott Triple Combo'),
      // 周期三兄弟：TV 把正弦线/周期循环与循环线同归 Patterns（V2 对齐）
      T('sine-line', '正弦线', 'Sine Line'),
      T('time-cycles', '周期循环', 'Time Cycles')
    ]
  },
  {
    id: 'forecast',
    zh: '预测',
    en: 'Forecast',
    icon: S('long-position'),
    items: [
      T('long-position', '多头', 'Long'),
      T('short-position', '空头', 'Short'),
      T('position-forecast', '预测', 'Forecast'),
      T('fixed-range-volume-profile', '固定范围成交量分布', 'Fixed Range Volume Profile'),
      // 项目独有（库支持）
      T('anchored-volume-profile', '锚定成交量剖面', 'Anchored Volume Profile'),
      T('anchored-vwap', '锚定 VWAP', 'Anchored VWAP'),
      // K 线形态复制 / 幽灵回放：TV 归 Predictions & Measurement（V2 对齐）
      T('bar-pattern', 'K 线形态复制', 'Bar Pattern'),
      T('ghost-feed', '幽灵回放', 'Ghost Feed')
    ]
  },
  {
    id: 'measure',
    zh: '测量',
    en: 'Measuring',
    icon: S('date-and-price-range'),
    items: [
      T('date-and-price-range', '时空尺', 'Date & Price Range'),
      T('date-range', '时间尺', 'Date Range'),
      T('price-range', '空间尺', 'Price Range')
    ]
  },
  {
    id: 'magnet',
    zh: '磁铁',
    en: 'Magnet',
    icon: 'magnet',
    items: [
      M('magnet-strong', '强磁铁', 'Strong Magnet', 'magnet-on'),
      M('magnet-weak', '弱磁铁', 'Weak Magnet', 'magnet')
    ]
  },
  {
    id: 'hide',
    zh: '全部隐藏',
    en: 'Hide All',
    icon: 'hide',
    action: 'hide'
  },
  {
    id: 'lock',
    zh: '锁定绘图',
    en: 'Lock Drawings',
    icon: 'lock',
    action: 'lock'
  },
  {
    id: 'sync',
    zh: '同步',
    en: 'Sync',
    icon: 'sync',
    action: 'sync'
  },
  {
    id: 'trash',
    zh: '删除',
    en: 'Delete',
    icon: 'trash',
    items: [
      A('clear', '清空绘图', 'Clear Drawings', 'trash', 'clear'),
      {
        key: 'erase-drawings',
        zh: '删除 {n} 个绘图',
        en: 'Delete {n} Drawings',
        icon: 'trash',
        action: 'erase-drawings',
        dynamic: 'drawings',
        genericZh: '删除所有绘图',
        genericEn: 'Delete All Drawings'
      },
      {
        key: 'erase-indicators',
        zh: '删除 {n} 个指标',
        en: 'Delete {n} Indicators',
        icon: 'trash',
        action: 'erase-indicators',
        dynamic: 'indicators',
        genericZh: '删除所有指标',
        genericEn: 'Delete All Indicators'
      },
      {
        key: 'erase-both',
        zh: '删除 {n} 个绘图和 {m} 个指标',
        en: 'Delete {n} Drawings & {m} Indicators',
        icon: 'trash',
        action: 'erase-both',
        dynamic: 'both',
        genericZh: '删除所有绘图和指标',
        genericEn: 'Delete All Drawings & Indicators'
      }
    ]
  }
]

/** 某个工具属于哪些组（同一工具可能出现在多组，如荧光笔） */
export function groupsOfTool(kind: DrawingKind): GroupId[] {
  const out: GroupId[] = []
  for (const g of GROUPS) {
    if (g.items?.some((it) => it.tool === kind)) out.push(g.id)
  }
  return out
}

/** 找到工具在组内的显示项（用于组图标记忆） */
export function findToolItem(kind: DrawingKind): GroupItem | undefined {
  for (const g of GROUPS) {
    const it = g.items?.find((x) => x.tool === kind)
    if (it) return it
  }
  return undefined
}

/** bug17：kind → 显示元数据（收藏条 tooltip 用）；组外工具返回 undefined */
export function toolMetaOf(kind: DrawingKind): { zh: string; en: string } | undefined {
  for (const g of GROUPS) {
    const it = g.items?.find((x) => x.tool === kind)
    if (it) return { zh: it.zh, en: it.en ?? it.zh }
  }
  return undefined
}
