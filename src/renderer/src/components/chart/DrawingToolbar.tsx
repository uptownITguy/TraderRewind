// ============================================================
// TraderRewind — TradingView 式绘图工具栏（垂直工具条 + 分类浮层）
//
// 布局参照 TradingView 左侧工具栏：光标 / 当前工具（带浮层）/ 清空。
// 浮层按 TV 的工具分类组织，85 种工具全量列出（库 specs 全支持），
// 重点交互（选中/编辑/删除/颜色/线型）由 drawing-bridge + 库内置行为承担。
// ============================================================

import React, { useEffect, useRef, useState } from 'react'
import type { DrawingKind } from 'lightweight-charts-drawing'
import type { ToolKind } from './drawing-toolbar-groups'
import { MousePointer2, PenLine, Trash2, ChevronRight, Link2, Link2Off, Lock as LockIcon } from 'lucide-react'
import clsx from 'clsx'
import { useT } from '../../i18n'
import { getDrawingIconRaw } from './drawing-icon-map'

/** v2 画线图标：内联描边 SVG path，24 viewBox / 1.5px / currentColor（与 13 组条、收藏条同源） */
function DrawingIcon({ kind }: { kind: string }): React.JSX.Element | null {
  const raw = getDrawingIconRaw(kind)
  if (!raw) return null
  return (
    <svg
      viewBox="0 0 24 24"
      width={14}
      height={14}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="shrink-0"
      dangerouslySetInnerHTML={{ __html: raw }}
    />
  )
}

/** 工具分类（参照 TradingView 工具栏分组） */
type Cat =
  | 'lines'
  | 'channels'
  | 'fib'
  | 'gann'
  | 'patterns'
  | 'elliott'
  | 'shapes'
  | 'annotations'
  | 'stats'
  | 'position'

interface ToolMeta {
  kind: DrawingKind
  cat: Cat
  zh: string
  en: string
  /** 浮层里显示的短名（默认用 zh/en） */
}

const TOOLS: ToolMeta[] = [
  // ----- 线条 -----
  { kind: 'trend-line', cat: 'lines', zh: '趋势线', en: 'Trend Line' },
  { kind: 'ray', cat: 'lines', zh: '射线', en: 'Ray' },
  { kind: 'extended-line', cat: 'lines', zh: '延长线', en: 'Extended Line' },
  { kind: 'horizontal-line', cat: 'lines', zh: '水平线', en: 'Horizontal Line' },
  { kind: 'horizontal-ray', cat: 'lines', zh: '水平射线', en: 'Horizontal Ray' },
  { kind: 'vertical-line', cat: 'lines', zh: '垂直线', en: 'Vertical Line' },
  { kind: 'cross-line', cat: 'lines', zh: '十字线', en: 'Cross Line' },
  { kind: 'info-line', cat: 'lines', zh: '信息线', en: 'Info Line' },
  { kind: 'trend-angle', cat: 'lines', zh: '趋势角度', en: 'Trend Angle' },
  // ----- 通道 / 分叉 -----
  { kind: 'parallel-channel', cat: 'channels', zh: '平行通道', en: 'Parallel Channel' },
  { kind: 'disjoint-channel', cat: 'channels', zh: '不相交通道', en: 'Disjoint Channel' },
  { kind: 'fib-channel', cat: 'channels', zh: '斐波那契通道', en: 'Fib Channel' },
  { kind: 'pitchfork', cat: 'channels', zh: '分叉线', en: 'Pitchfork' },
  { kind: 'schiff-pitchfork', cat: 'channels', zh: '希夫分叉线', en: 'Schiff Pitchfork' },
  { kind: 'modified-schiff-pitchfork', cat: 'channels', zh: '改良希夫分叉线', en: 'Modified Schiff Pitchfork' },
  { kind: 'inside-pitchfork', cat: 'channels', zh: '内部分叉线', en: 'Inside Pitchfork' },
  { kind: 'flat-top-bottom', cat: 'channels', zh: '平顶/平底', en: 'Flat Top/Bottom' },
  // ----- 斐波那契 -----
  { kind: 'fib-retracement', cat: 'fib', zh: '斐波那契回撤', en: 'Fib Retracement' },
  { kind: 'trend-based-fib-extension', cat: 'fib', zh: '斐波那契扩展', en: 'Fib Extension' },
  { kind: 'fib-time-zone', cat: 'fib', zh: '斐波那契时区', en: 'Fib Time Zone' },
  { kind: 'fib-circles', cat: 'fib', zh: '斐波那契圆', en: 'Fib Circles' },
  { kind: 'fib-speed-resistance-fan', cat: 'fib', zh: '斐波那契扇形', en: 'Fib Speed Resistance Fan' },
  { kind: 'fib-speed-resistance-arcs', cat: 'fib', zh: '斐波那契弧线', en: 'Fib Speed Resistance Arcs' },
  { kind: 'fib-spiral', cat: 'fib', zh: '斐波那契螺旋', en: 'Fib Spiral' },
  { kind: 'fib-wedge', cat: 'fib', zh: '斐波那契楔形', en: 'Fib Wedge' },
  // ----- 江恩 -----
  { kind: 'gann-fan', cat: 'gann', zh: '江恩扇', en: 'Gann Fan' },
  { kind: 'gann-box', cat: 'gann', zh: '江恩箱', en: 'Gann Box' },
  { kind: 'gann-square', cat: 'gann', zh: '江恩方阵', en: 'Gann Square' },
  { kind: 'gann-square-fixed', cat: 'gann', zh: '江恩方阵（固定）', en: 'Gann Square Fixed' },
  // ----- 形态 -----
  { kind: 'abcd-pattern', cat: 'patterns', zh: 'ABCD 形态', en: 'ABCD Pattern' },
  { kind: 'xabcd-pattern', cat: 'patterns', zh: 'XABCD 形态', en: 'XABCD Pattern' },
  { kind: 'cypher-pattern', cat: 'patterns', zh: '密码形态', en: 'Cypher Pattern' },
  { kind: 'head-and-shoulders', cat: 'patterns', zh: '头肩形态', en: 'Head & Shoulders' },
  { kind: 'triangle-pattern', cat: 'patterns', zh: '三角形态', en: 'Triangle Pattern' },
  { kind: 'three-drives-pattern', cat: 'patterns', zh: '三推形态', en: 'Three Drives Pattern' },
  // ----- 艾略特 -----
  { kind: 'elliott-impulse', cat: 'elliott', zh: '艾略特推动浪', en: 'Elliott Impulse Wave' },
  { kind: 'elliott-correction', cat: 'elliott', zh: '艾略特调整浪', en: 'Elliott Correction Wave' },
  { kind: 'elliott-triangle', cat: 'elliott', zh: '艾略特三角浪', en: 'Elliott Triangle Wave' },
  { kind: 'elliott-double-combo', cat: 'elliott', zh: '艾略特双组合', en: 'Elliott Double Combo' },
  { kind: 'elliott-triple-combo', cat: 'elliott', zh: '艾略特三组合', en: 'Elliott Triple Combo' },
  // ----- 形状 -----
  { kind: 'rectangle', cat: 'shapes', zh: '矩形', en: 'Rectangle' },
  { kind: 'rotated-rectangle', cat: 'shapes', zh: '旋转矩形', en: 'Rotated Rectangle' },
  { kind: 'ellipse', cat: 'shapes', zh: '椭圆', en: 'Ellipse' },
  { kind: 'circle', cat: 'shapes', zh: '圆', en: 'Circle' },
  { kind: 'triangle', cat: 'shapes', zh: '三角形', en: 'Triangle' },
  { kind: 'sector', cat: 'shapes', zh: '扇形', en: 'Sector' },
  { kind: 'arc', cat: 'shapes', zh: '弧线', en: 'Arc' },
  { kind: 'curve', cat: 'shapes', zh: '曲线', en: 'Curve' },
  { kind: 'double-curve', cat: 'shapes', zh: '双曲线', en: 'Double Curve' },
  // ----- 标注 -----
  { kind: 'text', cat: 'annotations', zh: '文字', en: 'Text' },
  { kind: 'note', cat: 'annotations', zh: '笔记', en: 'Note' },
  { kind: 'pin', cat: 'annotations', zh: '图钉', en: 'Pin' },
  { kind: 'comment', cat: 'annotations', zh: '评论', en: 'Comment' },
  { kind: 'callout', cat: 'annotations', zh: '标注', en: 'Callout' },
  { kind: 'signpost', cat: 'annotations', zh: '路标', en: 'Signpost' },
  { kind: 'price-label', cat: 'annotations', zh: '价格标签', en: 'Price Label' },
  { kind: 'price-note', cat: 'annotations', zh: '价格注释', en: 'Price Note' },
  { kind: 'flag-mark', cat: 'annotations', zh: '旗帜标记', en: 'Flag Mark' },
  { kind: 'arrow-mark-up', cat: 'annotations', zh: '向上箭头标记', en: 'Arrow Mark Up' },
  { kind: 'arrow-mark-down', cat: 'annotations', zh: '向下箭头标记', en: 'Arrow Mark Down' },
  { kind: 'arrow-marker', cat: 'annotations', zh: '箭头标记', en: 'Arrow Marker' },
  { kind: 'font-icon', cat: 'annotations', zh: '字体图标', en: 'Font Icon' },
  { kind: 'image', cat: 'annotations', zh: '图片', en: 'Image' },
  { kind: 'table', cat: 'annotations', zh: '表格', en: 'Table' },
  // ----- 测量 / 统计 -----
  { kind: 'price-range', cat: 'stats', zh: '价格区间', en: 'Price Range' },
  { kind: 'date-range', cat: 'stats', zh: '日期区间', en: 'Date Range' },
  { kind: 'date-and-price-range', cat: 'stats', zh: '日期价格区间', en: 'Date & Price Range' },
  { kind: 'regression-trend', cat: 'stats', zh: '回归趋势线', en: 'Regression Trend' },
  { kind: 'anchored-vwap', cat: 'stats', zh: '锚定成交量加权价', en: 'Anchored VWAP' },
  { kind: 'fixed-range-volume-profile', cat: 'stats', zh: '固定区间成交量剖面', en: 'Fixed Range Volume Profile' },
  { kind: 'anchored-volume-profile', cat: 'stats', zh: '锚定成交量剖面', en: 'Anchored Volume Profile' },
  // ----- 仓位 / 预测 -----
  { kind: 'long-position', cat: 'position', zh: '多头仓位', en: 'Long Position' },
  { kind: 'short-position', cat: 'position', zh: '空头仓位', en: 'Short Position' },
  { kind: 'position-forecast', cat: 'position', zh: '仓位预测', en: 'Position Forecast' },
  // ----- 其它 -----
  { kind: 'arrow', cat: 'shapes', zh: '箭头', en: 'Arrow' },
  { kind: 'polyline', cat: 'lines', zh: '折线', en: 'Polyline' },
  { kind: 'path', cat: 'lines', zh: '路径', en: 'Path' },
  { kind: 'brush', cat: 'lines', zh: '画笔', en: 'Brush' },
  { kind: 'highlighter', cat: 'lines', zh: '荧光笔', en: 'Highlighter' },
  { kind: 'sine-line', cat: 'lines', zh: '正弦线', en: 'Sine Line' },
  { kind: 'cyclic-lines', cat: 'lines', zh: '循环线', en: 'Cyclic Lines' },
  { kind: 'time-cycles', cat: 'lines', zh: '周期循环', en: 'Time Cycles' },
  { kind: 'bar-pattern', cat: 'patterns', zh: 'K 线形态复制', en: 'Bar Pattern' },
  { kind: 'ghost-feed', cat: 'patterns', zh: '幽灵回放', en: 'Ghost Feed' },
  { kind: 'trend-based-fib-time', cat: 'fib', zh: '趋势斐波那契时间', en: 'Trend-Based Fib Time' }
]

const CAT_LABEL: Record<Cat, { zh: string; en: string }> = {
  lines: { zh: '线条', en: 'Lines' },
  channels: { zh: '通道 / 分叉', en: 'Channels & Forks' },
  fib: { zh: '斐波那契', en: 'Fibonacci' },
  gann: { zh: '江恩', en: 'Gann' },
  patterns: { zh: '形态', en: 'Patterns' },
  elliott: { zh: '艾略特波浪', en: 'Elliott Waves' },
  shapes: { zh: '形状', en: 'Shapes' },
  annotations: { zh: '标注', en: 'Annotations' },
  stats: { zh: '测量', en: 'Measuring' },
  position: { zh: '仓位', en: 'Position' }
}

const CAT_ORDER: Cat[] = [
  'lines',
  'channels',
  'fib',
  'gann',
  'patterns',
  'elliott',
  'shapes',
  'annotations',
  'stats',
  'position'
]

/** 浮层里每个分类先露头的工具数（其余收进该类，保持浮层一屏内） */
const CAT_PREVIEW: Partial<Record<Cat, number>> = {
  lines: 9,
  annotations: 8
}

interface Props {
  /** 当前武装的工具（null = 移动光标；'crosshair' = 十字线，bug15③） */
  tool: ToolKind
  onToolChange: (kind: ToolKind) => void
  /** 清空本窗全部画线 */
  onClearAll: () => void
  /**
   * F8：画线同步开关。传入后显示链环按钮（开=Link2 / 关=Link2Off）；
   * 不传则不显示（无同步概念的纯展示场景）。
   */
  drawingSync?: boolean
  onToggleSync?: () => void
  /** bug16：锁定绘图（主窗浮动小条也提供入口） */
  drawingsLocked?: boolean
  onLockToggle?: () => void
  /** 参与同步的窗口数，显示在链环按钮 title 的「同步至 N 窗」提示里 */
  syncWindowCount?: number
  /** 紧凑模式（副图格子里用）：只显示光标 + 工具 + 清空 */
  compact?: boolean
}

export function DrawingToolbar({ tool, onToolChange, onClearAll, drawingSync, onToggleSync, syncWindowCount, drawingsLocked, onLockToggle, compact = false }: Props): React.JSX.Element {
  const { t, locale } = useT()
  const [open, setOpen] = useState(false)
  const [expandedCat, setExpandedCat] = useState<Cat | null>(null)
  const wrapRef = useRef<HTMLDivElement>(null)

  const zh = locale !== 'en'
  const name = (m: ToolMeta): string => (zh ? m.zh : m.en)
  const activeMeta = TOOLS.find((m) => m.kind === tool) ?? null

  // 点浮层外关闭
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent): void => {
      const node = e.target as HTMLElement | null
      if (node && wrapRef.current && wrapRef.current.contains(node)) return
      setOpen(false)
    }
    window.addEventListener('mousedown', onDown, true)
    return () => window.removeEventListener('mousedown', onDown, true)
  }, [open])

  const btn = (
    active: boolean,
    onClick: () => void,
    title: string,
    children: React.ReactNode,
    pressed = false
  ): React.JSX.Element => (
    <button
      onClick={onClick}
      title={title}
      aria-pressed={pressed}
      className={clsx(
        'flex h-6 w-6 items-center justify-center rounded transition-colors',
        active
          ? 'bg-[var(--c-accent)] text-white'
          : 'text-[var(--text-secondary)] hover:bg-[var(--surface-3)] hover:text-[var(--text-primary)]'
      )}
    >
      {children}
    </button>
  )

  return (
    <div ref={wrapRef} className={clsx('flex flex-col items-center gap-0.5', compact ? 'absolute left-1 top-8 z-20' : '')}>
      {/* 光标 / 取消工具 */}
      {btn(
        tool === null,
        () => onToolChange(null),
        t('training.cursor'),
        <MousePointer2 size={12} />,
        tool === null
      )}
      {/* bug16：锁定绘图切换（与 13 组条的锁定按钮同一状态源） */}
      {onLockToggle &&
        btn(
          !!drawingsLocked,
          () => onLockToggle(),
          drawingsLocked
            ? zh
              ? '锁定绘图（已锁定：绘图不可选中/编辑）'
              : 'Lock drawings (locked: drawings cannot be selected or edited)'
            : zh
              ? '锁定绘图（未锁定）'
              : 'Lock drawings (unlocked)',
          <LockIcon size={12} />,
          !!drawingsLocked
        )}
      {/* 工具浮层入口：显示当前工具名，点击展开分类面板 */}
      <button
        onClick={() => setOpen((v) => !v)}
        title={`${t('chart.drawingTools')} · ${activeMeta ? name(activeMeta) : ''}`}
        aria-pressed={open || tool !== null}
        className={clsx(
          'flex h-6 w-6 items-center justify-center rounded transition-colors',
          tool !== null
            ? 'bg-[var(--c-accent)] text-white'
            : 'text-[var(--text-secondary)] hover:bg-[var(--surface-3)] hover:text-[var(--text-primary)]'
        )}
      >
        <PenLine size={12} />
      </button>
      {/* 清空本窗画线 */}
      {btn(
        false,
        onClearAll,
        t('training.clearDrawings'),
        <Trash2 size={12} />
      )}
      {/* F8：画线同步开关（链环图标，紫字淡紫底选中态，无渐变） */}
      {onToggleSync && (
        <button
          onClick={onToggleSync}
          title={
            (drawingSync ? t('training.drawingSyncOn') : t('training.drawingSyncOff')) +
            (drawingSync && syncWindowCount && syncWindowCount > 1
              ? ` · ${t('training.syncToWindows', { n: syncWindowCount })}`
              : '')
          }
          aria-pressed={!!drawingSync}
          className={clsx(
            'flex h-6 w-6 items-center justify-center rounded transition-colors',
            drawingSync
              ? 'bg-[var(--c-accent-tint)] text-[var(--c-accent)]'
              : 'text-[var(--text-secondary)] hover:bg-[var(--surface-3)] hover:text-[var(--text-primary)]'
          )}
        >
          {drawingSync ? <Link2 size={12} /> : <Link2Off size={12} />}
        </button>
      )}

      {open && (
        <div
          className="absolute left-full top-0 z-40 ml-1 max-h-[70vh] w-[228px] overflow-y-auto rounded-lg border border-[var(--border-strong)] bg-[var(--surface-1)] py-1 shadow-2xl"
          onContextMenu={(e) => e.preventDefault()}
        >
          {CAT_ORDER.map((cat) => {
            const items = TOOLS.filter((m) => m.cat === cat)
            const preview = CAT_PREVIEW[cat] ?? items.length
            const shown = expandedCat === cat ? items : items.slice(0, preview)
            const overflow = items.length - preview
            return (
              <div key={cat}>
                <div className="flex items-center justify-between px-2 pt-1.5">
                  <span className="text-[9.5px] font-medium uppercase tracking-wide text-[var(--text-faint)]">
                    {zh ? CAT_LABEL[cat].zh : CAT_LABEL[cat].en}
                  </span>
                  {overflow > 0 && (
                    <button
                      onClick={() => setExpandedCat((c) => (c === cat ? null : cat))}
                      className="flex items-center gap-0.5 text-[9.5px] text-[var(--text-muted)] transition-colors hover:text-[var(--c-accent)]"
                    >
                      {expandedCat === cat ? '−' : `+${overflow}`}
                      <ChevronRight size={9} className={clsx('transition-transform', expandedCat === cat && 'rotate-90')} />
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-0.5 px-1.5 pb-1 pt-0.5">
                  {shown.map((m) => (
                    <button
                      key={m.kind}
                      onClick={() => {
                        onToolChange(tool === m.kind ? null : m.kind)
                        setOpen(false)
                      }}
                      title={name(m)}
                      className={clsx(
                        'truncate rounded px-1.5 py-1 text-left text-[10.5px] transition-colors',
                        tool === m.kind
                          ? 'bg-[var(--c-accent)] text-white'
                          : 'text-[var(--text-secondary)] hover:bg-[var(--surface-3)] hover:text-[var(--text-primary)]'
                      )}
                    >
                      <span className="flex items-center gap-1">
                        <DrawingIcon kind={m.kind} />
                        <span className="truncate">{name(m)}</span>
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
