// ============================================================
// TraderRewind — 画线属性「行 id → 控件语义 + 写回」
//
// 来源：deepentropy/opentrader
//   src/window/drawings/settings/style-tab.tsx（styleRow 分派）
//   src/window/drawings/settings/style-sections.tsx（复合控件）
//   commit efbe9d46f2e66e155a93a67877f6b7f396a17fae
//   MIT License, Copyright (c) 2026 OpenTrader contributors
// 改写：SolidJS → React；字段路径、默认值、写回结构与原文件逐条对齐。
// 本文件只负责「一行 id 渲染成什么控件、怎么 patch style」，不含面板框架。
// ============================================================

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import type { Drawing as LwcDrawing, DrawingStyle, LevelDef } from 'lightweight-charts-drawing'
import {
  BAR_PATTERN_MODE_LABELS, BAR_PATTERN_MODE_VALUES, ELLIOTT_DEGREE_NAMES, ELLIOTT_DEFAULT_DEGREE,
  EXTEND_KINDS, FONT_SIZES, LEVEL_FRAGMENT_KINDS, LEVEL_KIND_DEFAULTS, LEVELS_LINE_KINDS,
  PITCHFORK_STYLES, STAT_FIELDS, STATS_POSITIONS, HIGHLIGHTER_PX,
  sizeOptions, vertAlignFromTitle, vertTitle
} from './field-whitelist'
import type { Locale } from '@shared/types/locale'
import { propText } from './prop-zh'
import { ColorPopover } from './color-popover'
import { registerPopover } from './popover-registry'
import { opacityToTransparency, parseColor, transparencyToOpacity, withOpacity } from './color-utils'

/** 复合对象本地类型（库主入口未导出 RegressionLine/LineStyle，用同形结构 + 断言写回） */
type LineStyle = 'solid' | 'dashed' | 'dotted'
type RegLine = { visible: boolean; color: string; width: number; style: LineStyle }
type GhostCandle = {
  upColor: string; downColor: string; drawBorder: boolean; drawWick: boolean;
  borderUpColor: string; borderDownColor: string; wickColor: string
}
const GHOST_DEFAULT: GhostCandle = {
  upColor: '#26a69a', downColor: '#ef5350', drawBorder: false, drawWick: true,
  borderUpColor: '#26a69a', borderDownColor: '#ef5350', wickColor: '#737373'
}
/** 写回时把本地复合类型断言成库内部类型（库未导出故无法直接引用） */
const patchAs = (c: RowCtx, patch: Record<string, unknown>): void => c.patch(patch as Partial<DrawingStyle>)

export interface RowCtx {
  kind: string
  drawing: LwcDrawing
  /** 局部 patch 样式（单字段或复合对象） */
  patch: (p: Partial<DrawingStyle>) => void
  /** 替换整份 drawing（改 kind / 坐标等结构变更） */
  onUpdate?: (d: LwcDrawing) => void
  /** React key 前缀 */
  tag?: string
  /** 当前界面语言，决定所有行标签 / 选项的显示文字 */
  locale: Locale
}

const st = (c: RowCtx): Record<string, unknown> => c.drawing.style as unknown as Record<string, unknown>
const num = (v: unknown, d = 0): number => (typeof v === 'number' ? v : d)
const str = (v: unknown, d = ''): string => (typeof v === 'string' ? v : d)
const bool = (v: unknown, d = false): boolean => (typeof v === 'boolean' ? v : d)

/** 默认色：跟随当前主线色 */
const defColor = (c: RowCtx, d = '#2962ff'): string => str(st(c).color, d)
const LINE_STYLES = ['solid', 'dashed', 'dotted'] as const

/** 下拉选项：value 是写回 DrawingStyle 的值，label 是当前语言显示文字 */
export interface SelOption { value: string; label: string }
const selOpts = (c: RowCtx, values: readonly string[]): SelOption[] =>
  values.map((v) => ({ value: v, label: propText(c.locale, v) }))

// ---- 基础控件（本项目 CSS 变量配色） ----
function Row({ label, children, ctx }: { label: string; children: ReactNode; ctx: RowCtx }): ReactNode {
  return (
    <div key={ctx.tag} className="prop-row">
      <span className="prop-row-label" title={propText(ctx.locale, label)}>{propText(ctx.locale, label)}</span>
      <span className="prop-row-ctl">{children}</span>
    </div>
  )
}
function Check({ label, checked, onChange, ctx }: { label: string; checked: boolean; onChange: (v: boolean) => void; ctx: RowCtx }): ReactNode {
  return (
    <label key={ctx.tag} className="prop-check">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{propText(ctx.locale, label)}</span>
    </label>
  )
}
function Sel({ value, options, onChange }: { value: string; options: SelOption[]; onChange: (v: string) => void }): ReactNode {
  return (
    <select className="prop-sel" value={value} onChange={(e) => onChange(e.target.value)}>
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  )
}
/**
 * 色块入口。V13B：属性框内不再显示任何不透明度数字行，
 * 透明度只在点击色块弹出的取色窗里调。
 *
 * channel='color'      → 色值写 rgba(hex, α)，调用方只管 patch 颜色字段
 * channel='background' → 色值写纯 hex，调用方自己 patch 透明度字段（背景 transparency / ghostFeed）
 */
function ColorSwatch({
  color, onChange, width, lineStyle, channel = 'color', opacity
}: {
  color: string
  onChange: (color: string, opacity: number) => void
  width?: number
  lineStyle?: string
  channel?: 'color' | 'background'
  opacity?: number
}): ReactNode {
  const anchorRef = useRef<HTMLSpanElement>(null)
  const [open, setOpen] = useState(false)
  const lastClick = useRef(0)
  const parsed = parseColor(color)
  const currentOpacity = Math.min(100, Math.max(0, Math.round(opacity ?? parsed.alpha * 100)))
  const display = channel === 'color' ? withOpacity(parsed.hex, currentOpacity) : color

  const close = useCallback(() => setOpen(false), [])
  useEffect(() => (open ? registerPopover(close) : undefined), [open, close])

  const onClick = (e: React.MouseEvent): void => {
    e.stopPropagation()
    const now = Date.now()
    if (now - lastClick.current < 250) return // 双击第二次：不 toggle 关闭
    lastClick.current = now
    setOpen((v) => !v)
  }

  return (
    <>
      <span
        ref={anchorRef}
        className="prop-color"
        title={display}
        onClick={onClick}
      >
        <i style={{ background: display }} />
      </span>
      {open && anchorRef.current && (
        <ColorPopover
          anchor={anchorRef.current}
          color={parsed.hex}
          opacity={currentOpacity}
          onClose={close}
          // 只在取色窗点「确定」时调用一次；草稿期不写 store
          onChange={(hex, op) => onChange(channel === 'color' ? withOpacity(hex, op) : hex, op)}
        />
      )}
    </>
  )
}
function Num({ value, onChange, step = 'any' }: { value: number; onChange: (v: number) => void; step?: string }): ReactNode {
  return <input className="prop-num" type="number" step={step} value={Number.isFinite(value) ? value : 0} onChange={(e) => { const n = Number(e.target.value); if (!Number.isNaN(n)) onChange(n) }} />
}
/** 勾选 + 复合线（颜色/线宽/线型） */
function CheckLine({ label, line, onPatch, locale }: { label: string; line: RegLine; onPatch: (p: Partial<RegLine>) => void; locale: Locale }): ReactNode {
  const fake: RowCtx = { kind: '', drawing: {} as LwcDrawing, patch: () => {}, locale }
  return (
    <div className="prop-inline">
      <Check ctx={fake} label={label} checked={line.visible} onChange={(v) => onPatch({ visible: v })} />
      <ColorSwatch color={line.color} onChange={(c) => onPatch({ color: c })} width={line.width} lineStyle={line.style} />
      <Sel value={String(line.width)} options={selOpts(fake, ['1', '2', '3', '4'])} onChange={(v) => onPatch({ width: Number(v) })} />
      <Sel value={line.style} options={selOpts(fake, LINE_STYLES)} onChange={(v) => onPatch({ style: v as LineStyle })} />
    </div>
  )
}

/** 从 style 取复合线，带工厂默认 */
function regLine(c: RowCtx, key: string, dflt: RegLine): RegLine {
  const v = st(c)[key] as Partial<RegLine> | undefined
  return { ...dflt, ...(v ?? {}) }
}

/** 档位双列网格（逐档：勾选 + 系数 + 颜色） */
function levelGrid(c: RowCtx, key: string, defaults: LevelDef[]): ReactNode {
  const levels = (st(c)[key] as LevelDef[] | undefined) ?? defaults
  const twoCol = LEVEL_FRAGMENT_KINDS.has(c.kind)
  const patchLevel = (i: number, patch: Partial<LevelDef>): void => {
    const cur = levels.map((l) => ({ ...l }))
    cur[i] = { ...cur[i], ...patch }
    patchAs(c, { [key]: cur })
  }
  return (
    <div key={c.tag} className={'prop-levels' + (twoCol ? ' two-col' : '')}>
      {levels.map((lv, i) => (
        <div key={i} className={'prop-level-row' + (lv.visible === false ? ' off' : '')}>
          <input type="checkbox" checked={lv.visible !== false} onChange={(e) => patchLevel(i, { visible: e.target.checked })} />
          <Num value={num(lv.coeff)} onChange={(v) => patchLevel(i, { coeff: v })} />
          <ColorSwatch color={str(lv.color, '#2962ff')} onChange={(v) => patchLevel(i, { color: v })} />
        </div>
      ))}
    </div>
  )
}

/**
 * 单个样式行 id 的渲染。id 形如 `line:Border` / `priceLabel:Price labels`，
 * 冒号后是行标题（走中文词条）。
 */
export function renderStyleRow(id: string, c: RowCtx): ReactNode {
  const [key, title = ''] = id.split(':')
  const s = st(c)
  const tag = `${c.tag ?? ''}-${id}`
  const ctx: RowCtx = { ...c, tag }

  switch (key) {
    case 'line':
    case 'line+ends':
    case 'line+endsNoStyle':
    case 'lineNoStyle': {
      const noStyle = key === 'lineNoStyle' || key === 'line+endsNoStyle'
      const ends = key === 'line+ends' || key === 'line+endsNoStyle'
      return (
        <Row label={title || '线条'} ctx={ctx}>
          <ColorSwatch color={defColor(c)} onChange={(v) => c.patch({ color: v })} width={num(s.width, 2)} lineStyle={noStyle ? undefined : str(s.lineStyle, 'solid')} />
          {!noStyle && <Sel value={str(s.width, '2')} options={selOpts(c, ['1', '2', '3', '4'])} onChange={(v) => c.patch({ width: Number(v) })} />}
          {!noStyle && <Sel value={str(s.lineStyle, 'solid')} options={selOpts(c, LINE_STYLES)} onChange={(v) => patchAs(c, { lineStyle: v })} />}
          {ends && <Check ctx={ctx} label="左端" checked={num(s.leftEnd) === 1} onChange={(v) => c.patch({ leftEnd: v ? 1 : 0 })} />}
          {ends && <Check ctx={ctx} label="右端" checked={num(s.rightEnd) === 1} onChange={(v) => c.patch({ rightEnd: v ? 1 : 0 })} />}
        </Row>
      )
    }
    case 'color':
      return <Row label={title || '颜色'} ctx={ctx}><ColorSwatch color={defColor(c)} onChange={(v) => c.patch({ color: v })} /></Row>
    case 'thickness':
      return <Row label="粗细" ctx={ctx}><Sel value={`${num(s.width, 20)}px`} options={selOpts(c, HIGHLIGHTER_PX)} onChange={(v) => c.patch({ width: parseInt(v, 10) })} /></Row>
    case 'extend': {
      // 4 态多选：写回 extendLeft + extendRight 两个布尔
      const left = bool(s.extendLeft)
      const right = bool(s.extendRight)
      const labels = (c.kind === 'date-range') ? ['向上延伸', '向下延伸'] : ['向左延伸', '向右延伸']
      return (
        <Row label="延伸" ctx={ctx}>
          <Check ctx={ctx} label={labels[0]} checked={left} onChange={(v) => c.patch({ extendLeft: v })} />
          <Check ctx={ctx} label={labels[1]} checked={right} onChange={(v) => c.patch({ extendRight: v })} />
          {!left && !right && <span className="prop-hint">{propText(ctx.locale, '不延伸')}</span>}
        </Row>
      )
    }
    case 'vlineExtend':
      return <Check ctx={ctx} label="延伸" checked={s.extendLine !== false} onChange={(v) => c.patch({ extendLine: v })} />
    case 'pitchforkExtend':
      return <Check ctx={ctx} label="延伸线条" checked={bool(s.extendLines)} onChange={(v) => c.patch({ extendLines: v })} />
    case 'regressionExtend':
      return <Check ctx={ctx} label="延伸线条" checked={bool(s.extendRight)} onChange={(v) => c.patch({ extendRight: v })} />
    case 'rangeExtend': {
      const fields = c.kind === 'date-range'
        ? [['extendTop', '向上延伸'], ['extendBottom', '向下延伸']]
        : [['extendLeft', '向左延伸'], ['extendRight', '向右延伸']]
      return (
        <Row label="延伸" ctx={ctx}>
          {fields.map(([k, t]) => <Check key={k} ctx={ctx} label={t} checked={bool(s[k])} onChange={(v) => c.patch({ [k]: v } as Partial<DrawingStyle>)} />)}
        </Row>
      )
    }
    case 'middlePoint':
      return <Check ctx={ctx} label="中点" checked={bool(s.showMiddlePoint)} onChange={(v) => c.patch({ showMiddlePoint: v })} />
    case 'priceLabel':
      return <Check ctx={ctx} label={title || '价格标签'} checked={bool(s.showPriceLabels)} onChange={(v) => c.patch({ showPriceLabels: v })} />
    case 'timeLabel':
      return <Check ctx={ctx} label="时间标签" checked={bool(s.showTime)} onChange={(v) => c.patch({ showTime: v })} />
    case 'labels':
      return <Check ctx={ctx} label="标签" checked={s.showLabels !== false} onChange={(v) => c.patch({ showLabels: v })} />
    case 'showCoeffs':
      return <Check ctx={ctx} label="水平位" checked={s.showCoeffs !== false} onChange={(v) => c.patch({ showCoeffs: v })} />
    case 'coeffsAsPercents':
      return <Check ctx={ctx} label="系数显示为百分比" checked={bool(s.fibLevelsAsPercents)} onChange={(v) => c.patch({ fibLevelsAsPercents: v })} />
    case 'fullCircles':
      return <Check ctx={ctx} label="完整圆" checked={bool(s.fullCircles)} onChange={(v) => c.patch({ fullCircles: v })} />
    case 'counterclockwise':
      return <Check ctx={ctx} label="逆时针" checked={bool(s.counterclockwise)} onChange={(v) => c.patch({ counterclockwise: v })} />
    case 'fibLog':
      return <Check ctx={ctx} label="斐波那契档位基于对数刻度" checked={bool(s.fibLevelsBasedOnLogScale)} onChange={(v) => c.patch({ fibLevelsBasedOnLogScale: v })} />
    case 'reverse':
      return <Check ctx={ctx} label="反手" checked={bool(s.reverse)} onChange={(v) => c.patch({ reverse: v })} />
    case 'pearsons':
      return <Check ctx={ctx} label="皮尔逊系数" checked={s.showPearsons !== false} onChange={(v) => c.patch({ showPearsons: v })} />
    case 'wave':
      return (
        <Row label="浪" ctx={ctx}>
          <Check ctx={ctx} label="显示浪" checked={s.showWave !== false} onChange={(v) => c.patch({ showWave: v })} />
          <Sel value={String(num(s.width, 2))} options={selOpts(ctx, ['1', '2', '3', '4'])} onChange={(v) => c.patch({ width: Number(v) })} />
        </Row>
      )
    case 'degree': {
      const opts = ELLIOTT_DEGREE_NAMES.map((name, i) => ({ value: String(i), label: propText(ctx.locale, name) }))
      const cur = String(num(s.elliottDegree, ELLIOTT_DEFAULT_DEGREE))
      return <Row label="级别" ctx={ctx}><Sel value={cur} options={opts} onChange={(v) => c.patch({ elliottDegree: Number(v) })} /></Row>
    }
    case 'background': {
      const bg = bool(s.fillBackground)
      const bgColor = str(s.backgroundColor, defColor(c))
      return (
        <Row label="背景" ctx={ctx}>
          <Check ctx={ctx} label="启用" checked={bg} onChange={(v) => c.patch({ fillBackground: v })} />
          <ColorSwatch
            color={bgColor}
            channel="background"
            opacity={transparencyToOpacity(num(s.transparency, 50))}
            onChange={(v, op) => c.patch({ backgroundColor: v, transparency: opacityToTransparency(op) })}
          />
        </Row>
      )
    }
    case 'rectMiddleLine': {
      const dflt: RegLine = { visible: false, color: defColor(c), width: 1, style: 'dashed' }
      const line = regLine(c, 'rectMiddleLine', dflt)
      return <Row label="中线" ctx={ctx}><CheckLine label="中线" locale={c.locale} line={line} onPatch={(p) => c.patch({ rectMiddleLine: { ...line, ...p } })} /></Row>
    }
    case 'fibTrendLine': {
      const dflt: RegLine = { visible: true, color: defColor(c), width: 1, style: 'solid' }
      const line = regLine(c, 'fibTrendLine', dflt)
      return <Row label="趋势线" ctx={ctx}><CheckLine label="趋势线" locale={c.locale} line={line} onPatch={(p) => c.patch({ fibTrendLine: { ...line, ...p } })} /></Row>
    }
    case 'regressionLines': {
      const all = (s.regressionLines ?? {}) as Record<string, RegLine>
      const defs: RegLine = { visible: true, color: defColor(c), width: 1, style: 'solid' }
      return (
        <div key={ctx.tag} className="prop-stack">
          {(['base', 'up', 'down'] as const).map((k) => {
            const line = { ...defs, ...(all[k] ?? {}) }
            return <Row key={k} label={{ base: '基准线', up: '上升线', down: '下降线' }[k]} ctx={{ ...ctx, tag: `${tag}-${k}` }}>
              <CheckLine label="" locale={c.locale} line={line} onPatch={(p) => patchAs(c, { regressionLines: { ...all, [k]: { ...line, ...p } } })} />
            </Row>
          })}
        </div>
      )
    }
    case 'vwapBands': {
      const dflt: RegLine = { visible: false, color: '#4caf50', width: 1, style: 'solid' }
      return (
        <div key={ctx.tag} className="prop-stack">
          {[0, 1, 2].map((i) => (['lower', 'upper'] as const).map((side) => {
            const arrKey = side === 'upper' ? 'vwapUpper' : 'vwapLower'
            const arr = (st(c)[arrKey] as RegLine[] | undefined) ?? []
            const line = { ...dflt, ...(arr[i] ?? {}) }
            return <Row key={`${side}${i}`} label={`${side === 'upper' ? '上轨' : '下轨'} #${i + 1}`} ctx={{ ...ctx, tag: `${tag}-${side}${i}` }}>
              <CheckLine label="" locale={c.locale} line={line} onPatch={(p) => {
                const cur = [0, 1, 2].map((k) => ({ ...dflt, ...(arr[k] ?? {}) }))
                cur[i] = { ...cur[i], ...p }
                c.patch({ [arrKey]: cur } as Partial<DrawingStyle>)
              }} />
            </Row>
          }))}
          <Check ctx={ctx} label="价格标签" checked={s.vwapPriceLabel !== false} onChange={(v) => c.patch({ vwapPriceLabel: v })} />
        </div>
      )
    }
    case 'levels': {
      const defaults = LEVEL_KIND_DEFAULTS[c.kind] ?? (st(c).levels as LevelDef[] | undefined) ?? []
      return (
        <div key={ctx.tag} className="prop-stack">
          {LEVELS_LINE_KINDS.has(c.kind) && <Row label="水平位线" ctx={ctx}>
            <Sel value={String(num((defaults[0] as { width?: number } | undefined)?.width, num(s.width, 2)))} options={selOpts(ctx, ['1', '2', '3', '4'])} onChange={(v) => c.patch({ levels: (st(c).levels as LevelDef[] ?? defaults).map((l) => ({ ...l, width: Number(v) })) })} />
            <Sel value={str((defaults[0] as { style?: string } | undefined)?.style, str(s.lineStyle, 'solid'))} options={selOpts(ctx, LINE_STYLES)} onChange={(v) => patchAs(c, { levels: (st(c).levels as LevelDef[] ?? defaults).map((l) => ({ ...l, style: v })) })} />
          </Row>}
          {LEVELS_LINE_KINDS.has(c.kind) && EXTEND_KINDS.has(c.kind) && <Row label="延伸" ctx={ctx}>
            <Check ctx={ctx} label="向左延伸" checked={bool(s.extendLeft)} onChange={(v) => c.patch({ extendLeft: v })} />
            <Check ctx={ctx} label="向右延伸" checked={bool(s.extendRight)} onChange={(v) => c.patch({ extendRight: v })} />
          </Row>}
          {levelGrid({ ...ctx, tag: `${tag}-grid` }, 'levels', (st(c).levels as LevelDef[] | undefined) ?? defaults)}
          <Row label="统一颜色" ctx={ctx}><ColorSwatch color={str((defaults[0] as { color?: string } | undefined)?.color, '#808080')} onChange={(v) => c.patch({ levels: (st(c).levels as LevelDef[] ?? defaults).map((l) => ({ ...l, color: v })) })} /></Row>
        </div>
      )
    }
    case 'stats': {
      const fields = c.kind === 'trend-angle' ? STAT_FIELDS.slice(0, 4) : STAT_FIELDS
      return (
        <div key={ctx.tag} className="prop-stack">
          <div className="prop-section">{propText(ctx.locale, '信息')}</div>
          <Row label="统计" ctx={ctx}>
            {fields.map(([k, t]) => <Check key={String(k)} ctx={ctx} label={t} checked={bool(s[k as string])} onChange={(v) => c.patch({ [k]: v } as Partial<DrawingStyle>)} />)}
          </Row>
          <Row label="统计位置" ctx={ctx}><Sel value={STATS_POSITIONS[num(s.statsPosition, c.kind === 'info-line' ? 1 : 2)]} options={selOpts(ctx, STATS_POSITIONS)} onChange={(v) => c.patch({ statsPosition: STATS_POSITIONS.indexOf(v as typeof STATS_POSITIONS[number]) as 0 | 1 | 2 | 3 })} /></Row>
          <Check ctx={ctx} label="始终显示统计" checked={bool(s.showStats)} onChange={(v) => c.patch({ showStats: v })} />
        </div>
      )
    }
    case 'rangeStats': {
      const price = [['showPriceRange', '价格范围'], ['showPercentPriceRange', '百分比变化'], ['showPipsPriceRange', '点数范围']] as const
      const date = [['showBarsRange', 'K 线范围'], ['showDateTimeRange', '日期时间范围'], ['showVolume', '成交量']] as const
      const fields = c.kind === 'price-range' ? price : c.kind === 'date-range' ? date : [...price, ...date]
      return <div key={ctx.tag} className="prop-stack"><div className="prop-section">{propText(ctx.locale, '信息')}</div><Row label="统计" ctx={ctx}>
        {fields.map(([k, t]) => <Check key={k} ctx={ctx} label={t} checked={s[k] !== false} onChange={(v) => c.patch({ [k]: v } as Partial<DrawingStyle>)} />)}
      </Row></div>
    }
    case 'patternLabel':
      return <Row label="标签" ctx={ctx}>
        <ColorSwatch color={str(s.textColor, '#ffffff')} onChange={(v) => c.patch({ textColor: v })} />
        <Sel value={String(num(s.fontSize, 12))} options={selOpts(ctx, sizeOptions(FONT_SIZES, String(num(s.fontSize, 12))))} onChange={(v) => c.patch({ fontSize: Number(v) })} />
        <Check ctx={ctx} label="粗体" checked={bool(s.bold)} onChange={(v) => c.patch({ bold: v })} />
        <Check ctx={ctx} label="斜体" checked={bool(s.italic)} onChange={(v) => c.patch({ italic: v })} />
      </Row>
    case 'channelPrices':
      return <Row label="价格" ctx={ctx}>
        <Check ctx={ctx} label="显示" checked={bool(s.showPrices)} onChange={(v) => c.patch({ showPrices: v })} />
        <ColorSwatch color={str(s.priceLabelTextColor, defColor(c))} onChange={(v) => c.patch({ priceLabelTextColor: v })} />
        <Sel value={String(num(s.priceLabelFontSize, 12))} options={selOpts(ctx, sizeOptions(FONT_SIZES, String(num(s.priceLabelFontSize, 12))))} onChange={(v) => c.patch({ priceLabelFontSize: Number(v) })} />
      </Row>
    case 'rangeLabel':
      return <div key={ctx.tag} className="prop-stack">
        <Row label="标签" ctx={ctx}>
          <ColorSwatch color={str(s.textColor, '#ffffff')} onChange={(v) => c.patch({ textColor: v })} />
          <Sel value={String(num(s.fontSize, 12))} options={selOpts(ctx, sizeOptions(FONT_SIZES, String(num(s.fontSize, 12))))} onChange={(v) => c.patch({ fontSize: Number(v) })} />
        </Row>
        <Check ctx={ctx} label="标签背景" checked={s.fillLabelBackground !== false} onChange={(v) => c.patch({ fillLabelBackground: v })} />
      </div>
    case 'rangeBorder':
      return <Row label="边框" ctx={ctx}>
        <Check ctx={ctx} label="启用" checked={bool(s.drawBorder)} onChange={(v) => c.patch({ drawBorder: v })} />
        <ColorSwatch color={str(s.borderColor, defColor(c))} onChange={(v) => c.patch({ borderColor: v })} />
      </Row>
    case 'fibLabels':
    case 'fibChannelLabels': {
      const withText = key === 'fibLabels'
      return <div key={ctx.tag} className="prop-stack">
        <Check ctx={ctx} label="价格" checked={s.showPrices !== false} onChange={(v) => c.patch({ showPrices: v })} />
        <Row label="水平位" ctx={ctx}>
          <Check ctx={ctx} label="显示" checked={s.showCoeffs !== false} onChange={(v) => c.patch({ showCoeffs: v })} />
          <Sel value={bool(s.fibLevelsAsPercents) ? '百分比' : '数值'} options={selOpts(ctx, ['数值', '百分比'])} onChange={(v) => c.patch({ fibLevelsAsPercents: v === '百分比' })} />
        </Row>
        <Row label="标签" ctx={ctx}>
          <Sel value={vertTitle(str(s.vertLabelsAlign, 'bottom'), c.kind)} options={selOpts(ctx, ['上', '中', '下'])} onChange={(v) => c.patch({ vertLabelsAlign: vertAlignFromTitle(v) })} />
          <Sel value={String(num(s.labelFontSize, 12))} options={selOpts(ctx, ['8', '10', '11', '12', '14', '16', '18', '20', '22', '24'])} onChange={(v) => c.patch({ labelFontSize: Number(v) })} />
        </Row>
        {withText && <Check ctx={ctx} label="文本" checked={s.showText !== false} onChange={(v) => c.patch({ showText: v })} />}
      </div>
    }
    case 'ftzLabels':
      return <Row label="标签" ctx={ctx}>
        <Check ctx={ctx} label="显示" checked={s.showLabels !== false} onChange={(v) => c.patch({ showLabels: v })} />
        <Sel value={String(num(s.labelFontSize, 12))} options={selOpts(ctx, ['8', '10', '12', '14', '16', '20', '24'])} onChange={(v) => c.patch({ labelFontSize: Number(v) })} />
      </Row>
    case 'pitchforkStyle': {
      const opts = PITCHFORK_STYLES.map(([k, t]) => ({ value: k, label: propText(ctx.locale, t) }))
      return <Row label="样式" ctx={ctx}><Sel value={c.kind} options={opts} onChange={(v) => {
        if (v !== c.kind && c.onUpdate) c.onUpdate({ ...c.drawing, kind: v } as LwcDrawing)
      }} /></Row>
    }
    case 'barPattern':
      return <div key={ctx.tag} className="prop-stack">
        <Row label="模式" ctx={ctx}><Sel value={BAR_PATTERN_MODE_LABELS[Math.max(0, BAR_PATTERN_MODE_VALUES.indexOf(str(s.patternMode, 'bars') as typeof BAR_PATTERN_MODE_VALUES[number]))]} options={selOpts(ctx, BAR_PATTERN_MODE_LABELS)} onChange={(v) => c.patch({ patternMode: BAR_PATTERN_MODE_VALUES[BAR_PATTERN_MODE_LABELS.indexOf(v as typeof BAR_PATTERN_MODE_LABELS[number])] })} /></Row>
        <Check ctx={ctx} label="镜像" checked={bool(s.mirrored)} onChange={(v) => c.patch({ mirrored: v })} />
        <Check ctx={ctx} label="翻转" checked={bool(s.flipped)} onChange={(v) => c.patch({ flipped: v })} />
      </div>
    case 'ghostFeed': {
      const cs: GhostCandle = { ...GHOST_DEFAULT, ...((s.ghostCandle ?? {}) as Partial<GhostCandle>) }
      const patchCandle = (p: Partial<GhostCandle>): void => patchAs(c, { ghostCandle: { ...cs, ...p } })
      return <div key={ctx.tag} className="prop-stack">
        <Row label="蜡烛" ctx={ctx}>
          <ColorSwatch
            color={cs.upColor}
            channel="background"
            opacity={transparencyToOpacity(num(s.transparency, 50))}
            onChange={(v, op) => { patchCandle({ upColor: v }); c.patch({ transparency: opacityToTransparency(op) }) }}
          />
          <ColorSwatch
            color={cs.downColor}
            channel="background"
            opacity={transparencyToOpacity(num(s.transparency, 50))}
            onChange={(v, op) => { patchCandle({ downColor: v }); c.patch({ transparency: opacityToTransparency(op) }) }}
          />
        </Row>
        <Check ctx={ctx} label="边框" checked={cs.drawBorder} onChange={(v) => patchCandle({ drawBorder: v })} />
        <Check ctx={ctx} label="影线" checked={cs.drawWick} onChange={(v) => patchCandle({ drawWick: v })} />
      </div>
    }
    case 'sector':
      return <div key={ctx.tag} className="prop-stack">
        <Row label="背景" ctx={ctx}>
          <ColorSwatch color={str(s.sectorColor1, '#2962ff')} onChange={(v) => c.patch({ sectorColor1: v })} />
          <ColorSwatch color={str(s.sectorColor2, '#9c27b0')} onChange={(v) => c.patch({ sectorColor2: v })} />
        </Row>
        <Row label="边框" ctx={ctx}><ColorSwatch color={defColor(c)} onChange={(v) => c.patch({ color: v })} width={num(s.width, 2)} /></Row>
      </div>
    case 'table':
      return <div key={ctx.tag} className="prop-stack">
        <Row label="背景" ctx={ctx}><ColorSwatch color={str(s.backgroundColor, '#0f0f0f')} onChange={(v) => c.patch({ backgroundColor: v })} /></Row>
        <Row label="边框" ctx={ctx}><ColorSwatch color={defColor(c)} onChange={(v) => c.patch({ color: v })} /></Row>
        <Row label="文本" ctx={ctx}>
          <ColorSwatch color={str(s.textColor, '#dbdbdb')} onChange={(v) => c.patch({ textColor: v })} />
          <Sel value={String(num(s.fontSize, 14))} options={selOpts(ctx, sizeOptions(FONT_SIZES, String(num(s.fontSize, 14))))} onChange={(v) => c.patch({ fontSize: Number(v) })} />
        </Row>
      </div>
    case 'noteLabel':
      return <div key={ctx.tag} className="prop-stack">
        <Row label="标签背景" ctx={ctx}>
          <Check ctx={ctx} label="启用" checked={s.fillBackground !== false} onChange={(v) => c.patch({ fillBackground: v })} />
          <ColorSwatch color={str(s.backgroundColor, '#2e2e2e')} onChange={(v) => c.patch({ backgroundColor: v })} />
        </Row>
        <Row label="标签边框" ctx={ctx}>
          <Check ctx={ctx} label="启用" checked={bool(s.drawBorder)} onChange={(v) => c.patch({ drawBorder: v })} />
          <ColorSwatch color={str(s.borderColor, '#4a4a4a')} onChange={(v) => c.patch({ borderColor: v })} />
        </Row>
      </div>
    case 'priceNote':
      return <div key={ctx.tag} className="prop-stack">
        <Row label="标签文本" ctx={ctx}>
          <ColorSwatch color={str(s.priceLabelTextColor, '#ffffff')} onChange={(v) => c.patch({ priceLabelTextColor: v })} />
          <Sel value={String(num(s.priceLabelFontSize, 12))} options={selOpts(ctx, sizeOptions(FONT_SIZES, String(num(s.priceLabelFontSize, 12))))} onChange={(v) => c.patch({ priceLabelFontSize: Number(v) })} />
        </Row>
        <Row label="标签背景" ctx={ctx}><ColorSwatch color={str(s.priceLabelBackgroundColor, '#2962ff')} onChange={(v) => c.patch({ priceLabelBackgroundColor: v })} /></Row>
        <Row label="标签边框" ctx={ctx}><ColorSwatch color={str(s.priceLabelBorderColor, '#2962ff')} onChange={(v) => c.patch({ priceLabelBorderColor: v })} /></Row>
      </div>
    case 'priceLabelTool':
      return <div key={ctx.tag} className="prop-stack">
        <Row label="文本" ctx={ctx}>
          <ColorSwatch color={str(s.textColor, '#ffffff')} onChange={(v) => c.patch({ textColor: v })} />
          <Sel value={String(num(s.fontSize, 14))} options={selOpts(ctx, sizeOptions(FONT_SIZES, String(num(s.fontSize, 14))))} onChange={(v) => c.patch({ fontSize: Number(v) })} />
        </Row>
        <Row label="边框" ctx={ctx}><ColorSwatch color={str(s.borderColor, defColor(c))} onChange={(v) => c.patch({ borderColor: v })} /></Row>
      </div>
    case 'emojiPin':
      return <Row label="表情图钉" ctx={ctx}>
        <Check ctx={ctx} label="显示" checked={bool(s.showImage)} onChange={(v) => c.patch({ showImage: v })} />
        <ColorSwatch color={str(s.plateColor, '#2962ff')} onChange={(v) => c.patch({ plateColor: v })} />
      </Row>
    case 'position':
      return <div key={ctx.tag} className="prop-stack">
        <Row label="线条" ctx={ctx}><ColorSwatch color={defColor(c)} onChange={(v) => c.patch({ color: v })} width={num(s.width, 2)} /></Row>
        <Row label="止损颜色" ctx={ctx}><ColorSwatch color={str(s.stopColor, '#f23645')} onChange={(v) => c.patch({ stopColor: v })} /></Row>
        <Row label="止盈颜色" ctx={ctx}><ColorSwatch color={str(s.targetColor, '#089981')} onChange={(v) => c.patch({ targetColor: v })} /></Row>
        <Check ctx={ctx} label="价格标签" checked={s.showPriceLabels !== false} onChange={(v) => c.patch({ showPriceLabels: v })} />
        <Check ctx={ctx} label="紧凑统计模式" checked={bool(s.compactStats)} onChange={(v) => c.patch({ compactStats: v })} />
        <Check ctx={ctx} label="始终显示统计" checked={bool(s.showStats)} onChange={(v) => c.patch({ showStats: v })} />
      </div>
    case 'forecastColors': {
      const rows: [string, string][] = [
        ['sourceTextColor', '来源文本'], ['sourceBackColor', '来源背景'], ['sourceStrokeColor', '来源边框'],
        ['targetTextColor', '目标文本'], ['targetBackColor', '目标背景'], ['targetStrokeColor', '目标边框'],
        ['successTextColor', '成功文本'], ['successBackground', '成功背景'],
        ['failureTextColor', '失败文本'], ['failureBackground', '失败背景']
      ]
      return <div key={ctx.tag} className="prop-stack">{rows.map(([k, t]) => <Row key={k} label={t} ctx={{ ...ctx, tag: `${tag}-${k}` }}>
        <ColorSwatch color={str(s[k], '#2962ff')} onChange={(v) => c.patch({ [k]: v } as Partial<DrawingStyle>)} />
      </Row>)}</div>
    }
    case 'gannBox': {
      const h = (st(c).levels as LevelDef[] | undefined) ?? LEVEL_KIND_DEFAULTS['gann-box'] ?? []
      const v = (st(c).vLevels as LevelDef[] | undefined) ?? LEVEL_KIND_DEFAULTS['gann-box'] ?? []
      return <div key={ctx.tag} className="prop-stack">
        <div className="prop-section">{propText(ctx.locale, '价格水平位')}</div>
        {levelGrid({ ...ctx, tag: `${tag}-lv` }, 'levels', h)}
        <div className="prop-section">{propText(ctx.locale, '时间水平位')}</div>
        {levelGrid({ ...ctx, tag: `${tag}-vl` }, 'vLevels', v)}
        <Check ctx={ctx} label="反转" checked={bool(s.reverse)} onChange={(v2) => c.patch({ reverse: v2 })} />
      </div>
    }
    case 'gannSquare':
      return <div key={ctx.tag} className="prop-stack">
        <div className="prop-section">{propText(ctx.locale, '水平位')}</div>
        {levelGrid({ ...ctx, tag: `${tag}-gann` }, 'gannLevels', [])}
        <Check ctx={ctx} label="反转" checked={bool(s.reverse)} onChange={(v) => c.patch({ reverse: v })} />
      </div>
    case 'speedFan':
      return <div key={ctx.tag} className="prop-stack">
        <div className="prop-section">{propText(ctx.locale, '价格水平位')}</div>
        {levelGrid({ ...ctx, tag: `${tag}-speed` }, 'levels', LEVEL_KIND_DEFAULTS['fib-speed-resistance-fan'] ?? [])}
        <Check ctx={ctx} label="反转" checked={bool(s.reverse)} onChange={(v) => c.patch({ reverse: v })} />
      </div>
    case 'vwapBandsStyle':
    case 'vpStyle':
    case 'image':
      // 复杂页（成交量分布 / 图片替换）保留库原生行为，属性框里给简要入口
      return <div key={ctx.tag} className="prop-hint">{propText(ctx.locale, '该项请在图表上调整')}</div>
    default:
      return null
  }
}
