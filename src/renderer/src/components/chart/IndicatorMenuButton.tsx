// ============================================================
// TraderRewind — 指标下拉按钮（主窗 / 浮窗共用）
//
// 从 TrainingPane 抽出，UI 与主窗原版一致。两端只传入各自的
// 目标窗名称 / 指标清单 / 添加回调：
//   · 主窗：onAdd = addIndicatorToActive（按 focusedPane 选目标）
//   · 浮窗：onAdd = runIndicatorOp（本地执行，绕开焦点竞态）
// 菜单 portal 到 body：浮窗外壳 overflow-hidden 会裁切 absolute 菜单。
// ============================================================

import React, { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Plus, SlidersHorizontal } from 'lucide-react'
import clsx from 'clsx'
import {
  OVERLAYS,
  SUB_PANES,
  MAX_SUB_PANES,
  type IndicatorId,
  type IndicatorKind,
  type IndicatorInstance
} from '@shared/utils/indicators'
import { useT, useLocaleStore, translateLabel } from '../../i18n'

interface Props {
  /** 菜单标题行显示的目标窗：主窗=activePaneName，浮窗=t('training.popupPane') */
  targetLabel: string
  overlays: IndicatorInstance[]
  subPanes: IndicatorInstance[]
  onAdd: (kind: IndicatorKind, id: IndicatorId) => boolean
  className?: string
}

interface MenuPos {
  left: number
  top?: number
  bottom?: number
}

const MENU_WIDTH = 206
/** 菜单高度估上界：低于这个剩余空间就向上弹 */
const MENU_SPACE = 320
const COMPACT_WIDTH = 520

export function IndicatorMenuButton({
  targetLabel,
  overlays,
  subPanes,
  onAdd,
  className
}: Props): React.JSX.Element {
  const { t } = useT()
  const locale = useLocaleStore((s) => s.locale)
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState<MenuPos>({ left: 0, top: 0 })
  const [compact, setCompact] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < COMPACT_WIDTH : false
  )
  const btnRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)

  // 窄窗退化为仅图标（主窗远宽于此，不受影响）
  useEffect(() => {
    const onResize = (): void => setCompact(window.innerWidth < COMPACT_WIDTH)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  // 菜单打开时才算位置 + 挂外部点击/Esc（关闭即解绑，无常驻全局监听）
  useEffect(() => {
    if (!open) return
    const rect = btnRef.current?.getBoundingClientRect()
    if (rect) {
      const below = window.innerHeight - rect.bottom
      const up = below < MENU_SPACE && rect.top > below
      const left = Math.max(4, Math.min(rect.left, window.innerWidth - MENU_WIDTH - 4))
      setPos(
        up
          ? { left, bottom: window.innerHeight - rect.top + 4 }
          : { left, top: rect.bottom + 4 }
      )
    }
    const onDown = (e: MouseEvent): void => {
      const el = e.target as Node
      if (btnRef.current?.contains(el) || menuRef.current?.contains(el)) return
      setOpen(false)
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={clsx(
          'flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md border px-2 py-1 text-[11.5px] transition-colors',
          open
            ? 'border-[var(--c-accent)] bg-[var(--c-accent-tint)] text-[var(--c-accent)]'
            : 'border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
          compact && 'px-1.5',
          className
        )}
      >
        <SlidersHorizontal size={11} />
        {!compact && <span>{t('training.indicators')}</span>}
      </button>
      {open &&
        createPortal(
          <div
            ref={menuRef}
            className="fixed z-[9999] w-[206px] rounded-md border border-[var(--border-strong)] bg-[var(--surface-1)] p-2 shadow-xl"
            style={{ left: pos.left, top: pos.top, bottom: pos.bottom }}
          >
            {/* 指标加到哪个窗口：主图 / 分屏格子 / 本浮窗，一眼可见 */}
            <div className="mb-2 flex items-center gap-1 border-b border-[var(--border-subtle)] pb-1.5 text-[9px] uppercase tracking-wider text-[var(--text-faint)]">
              {t('training.indicatorTarget')}
              <span className="ml-auto rounded bg-[var(--c-accent-tint)] px-1.5 py-0.5 font-mono text-[9.5px] normal-case tracking-normal text-[var(--c-accent)]">
                {targetLabel}
              </span>
            </div>

            <div className="mb-1 flex items-center gap-1 text-[9px] uppercase tracking-wider text-[var(--text-faint)]">
              {t('settings.indicator.overlay')}
              <span className="ml-auto normal-case tracking-normal text-[9px] opacity-70">
                {t('training.repeatable')}
              </span>
            </div>
            {OVERLAYS.map((o) => {
              const count = overlays.filter((x) => x.id === o.id).length
              return (
                <button
                  key={o.id}
                  type="button"
                  onClick={() => onAdd('overlay', o.id)}
                  title={t('training.addOverlay', { name: translateLabel(locale, o.label) })}
                  className="flex w-full items-center gap-1.5 rounded px-1 py-0.5 text-left text-[11px] text-[var(--text-secondary)] transition-colors hover:bg-[var(--surface-3)] hover:text-[var(--text-primary)]"
                >
                  <Plus size={10} className="shrink-0 text-[var(--text-faint)]" />
                  <span className="h-0.5 w-3 shrink-0 rounded" style={{ background: o.color }} />
                  <span className="truncate">{translateLabel(locale, o.label)}</span>
                  {count > 0 && (
                    <span className="ml-auto shrink-0 rounded-full bg-[var(--c-accent-tint)] px-1 font-mono text-[9px] text-[var(--c-accent)]">
                      {count}
                    </span>
                  )}
                </button>
              )
            })}

            <div className="mb-1 mt-2 flex items-center gap-1 text-[9px] uppercase tracking-wider text-[var(--text-faint)]">
              {t('settings.indicator.subPane')}
              <span className="ml-auto font-mono normal-case tracking-normal text-[9px] opacity-70">
                {subPanes.length}/{MAX_SUB_PANES}
              </span>
            </div>
            {SUB_PANES.map((sp) => {
              const count = subPanes.filter((x) => x.id === sp.id).length
              const full = subPanes.length >= MAX_SUB_PANES
              return (
                <button
                  key={sp.id}
                  type="button"
                  onClick={() => onAdd('sub', sp.id)}
                  disabled={full}
                  title={
                    full
                      ? t('training.subPaneLimit', { n: MAX_SUB_PANES })
                      : t('training.addSubPane', { name: translateLabel(locale, sp.label) })
                  }
                  className={clsx(
                    'flex w-full items-center gap-1.5 rounded px-1 py-0.5 text-left text-[11px] transition-colors',
                    full
                      ? 'cursor-not-allowed text-[var(--text-faint)] opacity-50'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--surface-3)] hover:text-[var(--text-primary)]'
                  )}
                >
                  <Plus size={10} className="shrink-0 text-[var(--text-faint)]" />
                  <span className="truncate">{translateLabel(locale, sp.label)}</span>
                  {count > 0 && (
                    <span className="ml-auto shrink-0 rounded-full bg-[var(--c-accent-tint)] px-1 font-mono text-[9px] text-[var(--c-accent)]">
                      {count}
                    </span>
                  )}
                </button>
              )
            })}

            <p className="mt-2 border-t border-[var(--border-subtle)] pt-1.5 text-[9.5px] leading-relaxed text-[var(--text-faint)]">
              {t('training.indicatorMenuNote')}
            </p>
          </div>,
          document.body
        )}
    </>
  )
}
