// ============================================================
// TraderRewind — 自写取色窗（预设 48 色 + 自定义 7 色 + hex + 不透明度）
//
// V17 draft 确认制：窗内所有操作只改本地 draft 并预览（画布不变），
// 只有点「确定」才调用一次 onChange 写入；取消 / Esc / 点外部 / 拖动属性框
// 一律丢弃 draft 并关闭。自定义色板数据（localStorage）与 draft 无关，
// 点 + 立即持久化，但不会应用到画线。
// ============================================================

import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useT } from '../../../i18n'
import { parseColor, toRgba } from './color-utils'

const PRESET_COLORS = [
  '#ffffff', '#d9d9d9', '#b3b3b3', '#808080', '#595959', '#333333', '#1a1a1a', '#000000',
  '#ff4d4f', '#ff7875', '#ffa39e', '#ffccc7', '#ff7a45', '#ffa940', '#ffc069', '#ffd591',
  '#fadc19', '#ffe58f', '#bae637', '#d3f261', '#73d13d', '#95de64', '#36cfc9', '#5cdbd3',
  '#40a9ff', '#69c0ff', '#91d5ff', '#1677ff', '#2962ff', '#597ef7', '#85a5ff', '#adc6ff',
  '#9254de', '#b37feb', '#d3adf7', '#722ed1', '#eb2f96', '#f759ab', '#ff85c0', '#ffc0cb',
  '#8b5cf6', '#a78bfa', '#c4b5fd', '#6d28d9', '#26a69a', '#5fbfb0', '#94d9cf', '#138a80'
]

const POP_W = 288
const CUSTOM_KEY = 'tr:drawCustomColors'
const CUSTOM_MAX = 7

interface CustomColor { hex: string; opacity: number }

function readCustom(): CustomColor[] {
  try {
    const raw = JSON.parse(localStorage.getItem(CUSTOM_KEY) ?? '[]') as unknown
    if (!Array.isArray(raw)) return []
    return raw.slice(-CUSTOM_MAX).filter((v): v is CustomColor => {
      if (!v || typeof v !== 'object') return false
      const c = v as Partial<CustomColor>
      return typeof c.hex === 'string' && /^#[0-9a-f]{6}$/i.test(c.hex) && typeof c.opacity === 'number'
    }).map((c) => ({ hex: c.hex.toLowerCase(), opacity: Math.min(100, Math.max(0, Math.round(c.opacity))) }))
  } catch { return [] }
}

function writeCustom(next: CustomColor[]): void {
  try { localStorage.setItem(CUSTOM_KEY, JSON.stringify(next.slice(-CUSTOM_MAX))) } catch { /* 存储不可用时仅内存保留 */ }
}

const normHex = (value: string): string | null => {
  const v = value.trim().replace('#', '')
  if (/^[0-9a-f]{3}$/i.test(v)) return `#${v[0]}${v[0]}${v[1]}${v[1]}${v[2]}${v[2]}`.toLowerCase()
  if (/^[0-9a-f]{6}$/i.test(v)) return `#${v.toLowerCase()}`
  return null
}

export interface ColorPopoverProps {
  /** 触发色块，用于锚定弹层；点击它自身不算「点外部」 */
  anchor: HTMLElement | null
  color: string
  /** UI 不透明度 0-100，越大越不透明 */
  opacity: number
  /** 只在点「确定」时调用一次 */
  onChange: (color: string, opacity: number) => void
  onClose: () => void
}

export function ColorPopover({ anchor, color, opacity, onChange, onClose }: ColorPopoverProps): React.JSX.Element {
  const { t } = useT()
  const popRef = useRef<HTMLDivElement>(null)
  const hexRef = useRef<HTMLInputElement>(null)
  const [pos, setPos] = useState({ left: 0, top: 0 })

  const initial = parseColor(color)
  const [draftHex, setDraftHex] = useState(initial.hex)
  const [draftOpacity, setDraftOpacity] = useState(Math.min(100, Math.max(0, Math.round(opacity))))
  const [hexDraft, setHexDraft] = useState(initial.hex.slice(1).toUpperCase())
  const [previewHex, setPreviewHex] = useState<string | null>(null)
  const [custom, setCustom] = useState<CustomColor[]>(readCustom)

  const displayedHex = previewHex ?? draftHex
  const displayed = toRgba(displayedHex, draftOpacity / 100)

  // 定位：高度自适应（自定义色行数变化后重算）
  useLayoutEffect(() => {
    const update = (): void => {
      if (!anchor) return
      const r = anchor.getBoundingClientRect()
      const h = popRef.current?.offsetHeight ?? 300
      const left = Math.max(8, Math.min(r.left, window.innerWidth - POP_W - 8))
      const below = r.bottom + 6
      const top = below + h > window.innerHeight ? Math.max(8, r.top - h - 6) : below
      setPos({ left, top })
    }
    update()
    window.addEventListener('resize', update)
    window.addEventListener('scroll', update, true)
    const ro = typeof ResizeObserver !== 'undefined' && popRef.current
      ? new ResizeObserver(update) : null
    if (ro && popRef.current) ro.observe(popRef.current)
    return () => {
      window.removeEventListener('resize', update)
      window.removeEventListener('scroll', update, true)
      ro?.disconnect()
    }
  }, [anchor])

  // 跨窗同步自定义色板
  useEffect(() => {
    const onStorage = (e: StorageEvent): void => {
      if (e.key === CUSTOM_KEY) setCustom(readCustom())
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])

  // 关闭链路：点外部 / Esc / Tab 焦点陷阱；统一丢弃 draft
  useEffect(() => {
    const onDown = (e: MouseEvent): void => {
      const target = e.target as Node
      if (popRef.current?.contains(target)) return
      if (anchor?.contains(target)) return
      onClose()
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        onClose()
        return
      }
      if (e.key === 'Tab' && popRef.current) {
        const items = Array.from(popRef.current.querySelectorAll<HTMLElement>('button, input')).filter((el) => !el.hasAttribute('disabled'))
        if (items.length === 0) return
        const first = items[0]
        const last = items[items.length - 1]
        const active = document.activeElement as HTMLElement | null
        if (e.shiftKey && (active === first || !popRef.current.contains(active))) {
          e.preventDefault(); last.focus()
        } else if (!e.shiftKey && (active === last || !popRef.current.contains(active))) {
          e.preventDefault(); first.focus()
        }
      }
    }
    document.addEventListener('mousedown', onDown, true)
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('mousedown', onDown, true)
      document.removeEventListener('keydown', onKey, true)
    }
  }, [anchor, onClose])

  // 打开即聚焦 HEX 并全选
  useEffect(() => { hexRef.current?.focus(); hexRef.current?.select() }, [])

  const pick = useCallback((hex: string, op?: number): void => {
    setDraftHex(hex)
    setHexDraft(hex.slice(1).toUpperCase())
    setPreviewHex(null)
    if (op !== undefined) setDraftOpacity(op)
  }, [])

  const addCustom = (): void => {
    const entry: CustomColor = { hex: draftHex, opacity: draftOpacity }
    const next = custom.filter((c) => c.hex !== entry.hex) // 已存在则移到末尾
    next.push(entry)
    while (next.length > CUSTOM_MAX) next.shift() // FIFO，无提示
    setCustom(next)
    writeCustom(next)
  }

  const commitHex = (): void => {
    const v = normHex(hexDraft)
    if (v) setDraftHex(v)
    else setHexDraft(draftHex.slice(1).toUpperCase())
  }

  const confirm = (): void => {
    const v = normHex(hexDraft)
    const finalHex = v ?? draftHex
    onChange(finalHex, draftOpacity) // 只在确定时写一次
    onClose()
  }

  return createPortal(
    <div
      ref={popRef}
      className="cp-pop"
      style={{ left: pos.left, top: pos.top }}
      onMouseDown={(e) => e.stopPropagation()}
    >
      <div className="cp-title">
        <span>{t('dp.presetColors')}</span>
        <span>{t('dp.colorPicker')}</span>
      </div>
      <div className="cp-grid">
        {PRESET_COLORS.map((h) => (
          <button
            key={h}
            type="button"
            className={'cp-chip' + (h === draftHex ? ' sel' : '')}
            style={{ background: h }}
            title={h.toUpperCase()}
            onMouseEnter={() => setPreviewHex(h)}
            onMouseLeave={() => setPreviewHex(null)}
            onClick={() => pick(h)}
          />
        ))}
      </div>

      <div className="cp-custom-head">{t('dp.customColor')} <span className="cp-hint">{t('dp.customHint')}</span></div>
      <div className="cp-custom-row">
        {custom.map((c) => (
          <button
            key={c.hex}
            type="button"
            className={'cp-chip cp-chip-custom' + (c.hex === draftHex ? ' sel' : '')}
            title={c.hex.toUpperCase()}
            onMouseEnter={() => setPreviewHex(c.hex)}
            onMouseLeave={() => setPreviewHex(null)}
            onClick={() => pick(c.hex, c.opacity)}
          >
            <i style={{ background: toRgba(c.hex, c.opacity / 100) }} />
          </button>
        ))}
        <button type="button" className="cp-plus" title={t('dp.customColor')} onClick={addCustom}>＋</button>
      </div>

      <div className="cp-current">
        <span className="cp-checker"><i style={{ background: displayed }} /></span>
        <i className="cp-solid-dot" style={{ background: displayedHex }} />
        <span className="cp-hex-label">{displayedHex.toUpperCase()}</span>
      </div>
      <div className="cp-hex-row">
        <span>#</span>
        <input
          ref={hexRef}
          id="cp-hex"
          className="cp-hex"
          value={hexDraft}
          maxLength={6}
          spellCheck={false}
          onChange={(e) => {
            const v = e.target.value
            setHexDraft(v)
            const n = normHex(v)
            if (n) setDraftHex(n)
          }}
          onBlur={commitHex}
          onKeyDown={(e) => {
            if (e.key === 'Enter') { e.preventDefault(); commitHex() }
          }}
        />
      </div>
      <div className="cp-opacity">
        <div className="cp-opacity-head">
          <span>{t('dp.opacity')}</span>
          <span className="cp-hint">{t('dp.opacityHint')}</span>
        </div>
        <div className="cp-slider-row">
          <span className="cp-slider-track">
            <input
              className="cp-slider"
              type="range"
              min={0}
              max={100}
              value={draftOpacity}
              onChange={(e) => setDraftOpacity(Number(e.target.value))}
            />
          </span>
          <input
            className="cp-num"
            type="number"
            min={0}
            max={100}
            value={draftOpacity}
            onChange={(e) => {
              const n = Number(e.target.value)
              if (!Number.isNaN(n)) setDraftOpacity(Math.min(100, Math.max(0, Math.round(n))))
            }}
          />
          <span>%</span>
        </div>
      </div>
      <div className="cp-actions">
        <button type="button" className="prop-btn" onClick={onClose}>{t('dp.cancel')}</button>
        <button type="button" className="prop-btn pri" onClick={confirm}>{t('dp.ok')}</button>
      </div>
    </div>,
    document.body
  )
}
