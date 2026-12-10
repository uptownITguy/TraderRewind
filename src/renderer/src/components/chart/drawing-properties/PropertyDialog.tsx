// ============================================================
// TraderRewind — 画线属性编辑框（三端共用：主图 / 副窗 / 浮窗）
//
// 双击画线弹出。布局按 deepentropy/opentrader 的 SettingsDialog 迁移：
//   中国工具名 + ✎ 重命名（本地元数据）+ 可拖拽标题栏（边界钳制）
//   动态标签页（输入/样式/文字/坐标/可见范围，按工具而定）
//   样式行由 kind 白名单逐条渲染（见 field-whitelist / row-controls）
//   底部 模板 / 取消 / 确定（改即生效，按钮只关框）
//
// 来源：deepentropy/opentrader · SettingsDialog.tsx, style-tab.tsx,
//       style-sections.tsx, drawing-settings.css · commit efbe9d46
//       MIT License, Copyright (c) 2026 OpenTrader contributors
//
// 走 createPortal 挂到 document.body + fixed 定位，避免被图表容器裁剪；
// 三端挂载方式完全一致（项目铁律）。配色全部走 CSS 变量，跟随深/浅主题。
// ============================================================

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { defaultStyleFor, type Drawing as LwcDrawing, type DrawingKind, type DrawingStyle } from 'lightweight-charts-drawing'
import {
  INPUTS_KINDS, NO_COORDINATES_KINDS, NO_STYLE_KINDS, STYLE_ROWS,
  styleRowsFor, tabsFor, type PropTabId
} from './field-whitelist'
import { useT, type MessageKey } from '../../../i18n'
import { propText, toolLabel } from './prop-zh'
import { renderStyleRow, type RowCtx } from './row-controls'
import { closeActivePopover, isPopoverOpen } from './popover-registry'
import {
  clearDefaultStyle, deleteTemplate, getTemplateStyle, listTemplates,
  setDefaultStyle, saveTemplate
} from './template-store'
import {
  INTERVAL_LABELS, VISIBILITY_INTERVALS, isIntervalShown, normalizeInterval,
  toggleInterval, type IntervalVisibility
} from './visibility-meta'

export interface PropertyDialogProps {
  drawing: LwcDrawing
  timeframe: string
  anchor: { x: number; y: number }
  onStyleChange: (key: keyof DrawingStyle, value: unknown) => void
  onTextChange: (text: string) => void
  onPointChange: (index: number, price: number) => void
  onApplyStyle: (style: DrawingStyle) => void
  onVisibilityChange: (visibility: IntervalVisibility) => void
  onClose: () => void
}

/** 标签页文案走 i18n，英文模式用 TradingView / OpenTrader 原词 */
const TAB_KEYS: Record<PropTabId, MessageKey> = {
  inputs: 'dp.tab.inputs', style: 'dp.tab.style', text: 'dp.tab.text',
  coords: 'dp.tab.coords', visibility: 'dp.tab.visibility'
}

/** 重命名仅存本地（localStorage），不改画线 text / 不进 IPC，避免图上显示多余字 */
const NAME_KEY = 'tr:drawingNames'
function readName(id: string, kind: string, locale: Parameters<typeof toolLabel>[1]): string {
  try {
    const map = JSON.parse(localStorage.getItem(NAME_KEY) ?? '{}') as Record<string, string>
    return map[id] ?? toolLabel(kind, locale)
  } catch { return toolLabel(kind, locale) }
}
function writeName(id: string, name: string): void {
  try {
    const map = JSON.parse(localStorage.getItem(NAME_KEY) ?? '{}') as Record<string, string>
    map[id] = name
    localStorage.setItem(NAME_KEY, JSON.stringify(map))
  } catch { /* 存储不可用时忽略，显示名退回工具名 */ }
}

/** 把样式变更代理给 hook：key 是字段名，value 可为复合对象 */
function makePatch(onStyleChange: PropertyDialogProps['onStyleChange']): (p: Partial<DrawingStyle>) => void {
  return (p) => { for (const [k, v] of Object.entries(p)) onStyleChange(k as keyof DrawingStyle, v) }
}

/**
 * 把弹框左上角钳制在宿主窗口视口内。
 * 尺寸必须传真实 offsetWidth/Height —— 不能用写死估算值，
 * 否则高框（斐波那契含锚点页等）会底部溢出。初始定位、拖拽、resize 三处共用此函数，口径一致。
 */
function clampToViewport(x: number, y: number, w: number, h: number): { x: number; y: number } {
  return {
    x: Math.max(4, Math.min(x, window.innerWidth - w - 4)),
    y: Math.max(4, Math.min(y, window.innerHeight - h - 4))
  }
}

export function PropertyDialog({
  drawing, timeframe, anchor, onStyleChange, onTextChange, onPointChange,
  onApplyStyle, onVisibilityChange, onClose
}: PropertyDialogProps) {
  const kind = drawing.kind as DrawingKind
  const { t, locale } = useT()
  const tabs = useMemo(() => tabsFor(kind), [kind])
  const [tab, setTab] = useState<PropTabId>(tabs[0] ?? 'style')
  const [name, setName] = useState(() => readName(drawing.id, kind, locale))
  const [renaming, setRenaming] = useState(false)
  const [templateName, setTemplateName] = useState('')
  const rootRef = useRef<HTMLDivElement>(null)
  // 初始只用 anchor 作种子，不在此 clamp —— 此处拿不到真实尺寸，写死估算会溢出。
  const [pos, setPos] = useState(() => ({ x: anchor.x, y: anchor.y }))
  const drag = useRef<{ sx: number; sy: number; ox: number; oy: number } | null>(null)

  // 挂载后、绘制前量真实宽高再把弹框收回视口内（React/tooltip 通用做法，无可见跳动）。
  // 修复：原写死 460×360 估算，高框（斐波那契锚点页/多行色块）底部被屏幕裁掉。
  useLayoutEffect(() => {
    const recalc = (): void => {
      const el = rootRef.current
      if (!el) return
      const w = el.offsetWidth
      const h = el.offsetHeight
      setPos((p) => clampToViewport(p.x, p.y, w, h))
    }
    recalc()
    window.addEventListener('resize', recalc)
    return () => window.removeEventListener('resize', recalc)
  }, [])
  const [templates, setTemplates] = useState(() => listTemplates(kind))
  const visibility = (drawing as { visibility?: IntervalVisibility }).visibility
  const patch = useMemo(() => makePatch(onStyleChange), [onStyleChange])

  // 切换工具时确保当前 tab 仍存在
  useEffect(() => {
    if (!tabs.includes(tab)) setTab(tabs[0] ?? 'style')
  }, [tabs, tab])

  // Esc / 点外部关闭（capture 先于库的 Esc 删线）
  // 取色窗打开时：Esc 让位给它丢弃 draft；点取色窗内部不算「点外部」
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return
      if (isPopoverOpen()) return // 让 document 捕获阶段的取色窗处理
      e.stopPropagation()
      onClose()
    }
    const onDown = (e: MouseEvent): void => {
      const target = e.target as HTMLElement
      if (target.closest?.('.cp-pop')) return // 取色窗是 portal 到 body 的
      if (rootRef.current && !rootRef.current.contains(target as Node)) onClose()
    }
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('mousedown', onDown, true)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('mousedown', onDown, true)
    }
  }, [onClose])

  // 标题栏拖拽 + 边界钳制；拖动即关闭取色窗（草稿丢弃）
  const onDragStart = (e: React.PointerEvent): void => {
    if ((e.target as HTMLElement).closest('button,input')) return
    closeActivePopover()
    drag.current = { sx: e.clientX, sy: e.clientY, ox: pos.x, oy: pos.y }
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  }
  const onDragMove = (e: React.PointerEvent): void => {
    if (!drag.current) return
    const el = rootRef.current
    const w = el?.offsetWidth ?? 400
    const h = el?.offsetHeight ?? 300
    setPos(clampToViewport(
      drag.current.ox + e.clientX - drag.current.sx,
      drag.current.oy + e.clientY - drag.current.sy,
      w, h
    ))
  }
  const onDragEnd = (): void => { drag.current = null }

  const refreshTemplates = useCallback(() => setTemplates(listTemplates(kind)), [kind])
  const handleSaveTemplate = useCallback(() => {
    const n = templateName.trim()
    if (!n) return
    if (saveTemplate(kind, n, drawing.style) === 'ok') { setTemplateName(''); refreshTemplates() }
  }, [kind, drawing.style, templateName, refreshTemplates])
  const handleApplyTemplate = useCallback((n: string) => {
    const style = getTemplateStyle(kind, n)
    if (style) onApplyStyle(style)
  }, [kind, onApplyStyle])
  /** Q1-b：应用默认 = 当前线恢复出厂 + 清掉已存默认（后续新建也恢复出厂） */
  const handleApplyFactoryDefault = useCallback(() => {
    onApplyStyle(defaultStyleFor(kind))
    clearDefaultStyle(kind)
  }, [kind, onApplyStyle])
  /** Q1-a：点确定时把当前样式存为该类新画线的默认；随后只关框 */
  const handleConfirm = useCallback(() => {
    setDefaultStyle(kind, drawing.style)
    onClose()
  }, [kind, drawing.style, onClose])
  const toggleVisibility = useCallback((interval: string) => {
    const show = !isIntervalShown(visibility, interval)
    onVisibilityChange(toggleInterval(visibility, interval, show))
  }, [visibility, onVisibilityChange])

  const rowCtx: RowCtx = { kind, drawing, patch, onUpdate: undefined, tag: kind, locale }

  const renderStyle = (): React.ReactNode => {
    const rows = STYLE_ROWS[kind] ?? styleRowsFor(kind)
    return <div className="prop-style">{rows.map((id) => renderStyleRow(id, { ...rowCtx, tag: `${kind}-${id}` }))}</div>
  }
  const renderText = (): React.ReactNode => (
    <div className="prop-text">
      <label className="prop-row">
        <span className="prop-row-label">{t('dp.textContent')}</span>
        <span className="prop-row-ctl">
          <input type="text" className="prop-input" value={(drawing as { text?: string }).text ?? ''} onChange={(e) => onTextChange(e.target.value)} />
        </span>
      </label>
      <p className="prop-hint">{t('dp.textHint')}</p>
    </div>
  )
  const renderCoords = (): React.ReactNode => {
    const pts = drawing.points ?? []
    if (!pts.length) return <p className="prop-hint">{t('dp.noCoords')}</p>
    return <div className="prop-coords">
      {pts.map((p, i) => (
        <label key={i} className="prop-row">
          <span className="prop-row-label">{t('dp.anchor', { n: i + 1 })}</span>
          <span className="prop-row-ctl">
            <span className="prop-hint">{t('dp.price')}</span>
            <input className="prop-num" type="number" step="any" value={p.price} onChange={(e) => onPointChange(i, Number(e.target.value))} />
          </span>
        </label>
      ))}
      <p className="prop-hint">{t('dp.coordsHint')}</p>
    </div>
  }
  const renderVisibility = (): React.ReactNode => (
    <div className="prop-vis">
      <div className="prop-section">{t('dp.intraday')}</div>
      <div className="prop-vis-grid">
        {VISIBILITY_INTERVALS.filter((v) => !['1D', '1W', '1M'].includes(v)).map((interval) => (
          <label key={interval} className={'prop-vis-cell' + (interval === normalizeInterval(timeframe) ? ' a' : '')}
            title={`${INTERVAL_LABELS[interval] ?? interval}：${isIntervalShown(visibility, interval) ? t('dp.show') : t('dp.hide')}`}>
            <input type="checkbox" checked={isIntervalShown(visibility, interval)} onChange={() => toggleVisibility(interval)} />
            {INTERVAL_LABELS[interval] ?? interval}
          </label>
        ))}
      </div>
      <div className="prop-section">{t('dp.dailyAbove')}</div>
      <div className="prop-vis-grid">
        {VISIBILITY_INTERVALS.filter((v) => ['1D', '1W', '1M'].includes(v)).map((interval) => (
          <label key={interval} className={'prop-vis-cell' + (interval === normalizeInterval(timeframe) ? ' a' : '')}>
            <input type="checkbox" checked={isIntervalShown(visibility, interval)} onChange={() => toggleVisibility(interval)} />
            {INTERVAL_LABELS[interval] ?? interval}
          </label>
        ))}
      </div>
    </div>
  )

  return createPortal(
    <div
      ref={rootRef}
      data-draw-menu="1"
      className="prop-dialog"
      style={{ left: pos.x, top: pos.y }}
      onContextMenu={(e) => e.preventDefault()}
    >
      {/* 标题栏：可拖拽 + 重命名 + 关闭 */}
      <div className="prop-header" onPointerDown={onDragStart} onPointerMove={onDragMove} onPointerUp={onDragEnd} onPointerCancel={onDragEnd}>
        <span className="prop-grip">⠿</span>
        {renaming ? (
          <input
            className="prop-name-input"
            autoFocus
            defaultValue={name}
            onBlur={(e) => {
              const v = e.target.value.trim()
              if (v) { setName(v); writeName(drawing.id, v) }
              setRenaming(false)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur()
              if (e.key === 'Escape') setRenaming(false)
            }}
          />
        ) : (
          <span className="prop-name" title={name}>{name}</span>
        )}
        <button className="prop-icon" title={t('dp.rename')} onClick={() => setRenaming(true)}>✎</button>
        <button className="prop-icon prop-close" title={t('dp.close')} onClick={onClose}>×</button>
      </div>

      {/* 标签页：按工具动态 */}
      <div className="prop-tabs">
        {tabs.map((tabId) => (
          <button key={tabId} className={tab === tabId ? 'a' : ''} onClick={() => setTab(tabId)}>{t(TAB_KEYS[tabId])}</button>
        ))}
      </div>

      {/* 内容区 */}
      <div className="prop-body">
        {tab === 'inputs' && <div className="prop-hint">{t('dp.inputsHint')}</div>}
        {tab === 'style' && !NO_STYLE_KINDS.has(kind) && renderStyle()}
        {tab === 'style' && NO_STYLE_KINDS.has(kind) && <div className="prop-hint">{t('dp.noStyle')}</div>}
        {tab === 'text' && renderText()}
        {tab === 'coords' && !NO_COORDINATES_KINDS.has(kind) && renderCoords()}
        {tab === 'visibility' && renderVisibility()}
      </div>

      {/* 底栏：模板 / 取消 / 确定 */}
      <div className="prop-footer">
        <select
          className="prop-sel prop-tpl"
          value=""
          onChange={(e) => {
            const v = e.target.value
            if (v === '__default__') handleApplyFactoryDefault()
            else if (v) handleApplyTemplate(v)
          }}
        >
          <option value="">{t('dp.templates')}</option>
          <option value="__default__">{t('dp.applyDefault')}</option>
          {templates.map((tp) => <option key={tp.name} value={tp.name}>{tp.name}</option>)}
        </select>
        <input className="prop-input prop-tpl-name" placeholder={t('dp.templateName')} value={templateName} onChange={(e) => setTemplateName(e.target.value)} />
        <button className="prop-btn" onClick={handleSaveTemplate}>{t('dp.saveShort')}</button>
        {templates.length > 0 && (
          <button className="prop-btn" title={t('dp.deleteFirstTemplate')} onClick={() => {
            if (window.confirm(t('dp.deleteTemplateConfirm', { name: templates[0].name }))) { deleteTemplate(kind, templates[0].name); refreshTemplates() }
          }}>{t('dp.deleteShort')}</button>
        )}
        <span className="prop-sp" />
        <button className="prop-btn" onClick={onClose}>{t('dp.cancel')}</button>
        <button className="prop-btn pri" onClick={handleConfirm}>{t('dp.ok')}</button>
      </div>
    </div>,
    document.body
  )
}
