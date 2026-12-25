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
  /**
   * 本组件所在窗的 paneId（主窗=activePane，浮窗=PANE_ID）。
   * 提供时：点按钮主动上报焦点、且菜单开时收到「焦点切到别的窗」的广播就关闭，
   * 避免主窗/浮窗两个菜单同时开着、或切到对方图表后菜单不消失。
   */
  paneId?: string
  /**
   * 窗口级标识（主窗固定 '__main__'，浮窗=PANE_ID），用于跨窗菜单互斥。
   * paneId 可能因"浮窗由主窗选中格弹出"而与浮窗 PANE_ID 撞车，不能用于区分窗口；
   * windowId 用 localStorage + storage 事件实现互斥（storage 事件只在其它窗口触发）。
   */
  windowId?: string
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
/** 跨窗指标菜单互斥：localStorage key + 模块内 nonce（storage 事件只在其它窗口触发） */
const MENU_OWNER_KEY = 'tr:indicatorMenuOwner'
let menuOwnerSeq = 0

export function IndicatorMenuButton({
  targetLabel,
  overlays,
  subPanes,
  onAdd,
  paneId,
  windowId,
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

  // paneId 用 ref 读最新值：effect 只在 open 变化时挂载/解绑，
  // 焦点回调里比较的是当前窗，不受切格子导致的 prop 更新影响。
  const paneIdRef = useRef(paneId)
  paneIdRef.current = paneId

  // 菜单打开时才算位置 + 挂外部点击/Esc + 跨窗焦点（关闭即解绑，无常驻全局监听）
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
    // 焦点切到别的窗/格子 → 关本菜单。只在「新广播到达」时判断，绝不初始检查，
    // 否则点按钮开菜单的瞬间会因焦点尚未同步而被立刻关掉（一直打不开）。
    const offFocus = paneId
      ? window.api.onFocusPane((state: { focusedPaneId: string | null }) => {
          if (state.focusedPaneId !== paneIdRef.current) setOpen(false)
        })
      : null
    // 跨窗互斥：别的窗打开菜单写 owner（storage 事件只在其它窗口触发）→ 关本菜单。
    // id 用 windowId 而非 paneId——后者在浮窗由主窗选中格弹出时会撞车。
    const onStorage = (e: StorageEvent): void => {
      if (e.key !== MENU_OWNER_KEY || !e.newValue || !windowId) return
      try {
        const owner = JSON.parse(e.newValue) as { id?: string }
        if (owner.id !== windowId) setOpen(false)
      } catch {
        /* 忽略畸形值 */
      }
    }
    window.addEventListener('storage', onStorage)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
      offFocus?.()
      window.removeEventListener('storage', onStorage)
    }
  }, [open, paneId, windowId])

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        onClick={() => {
          // 点本窗指标按钮即宣告焦点：让其它窗的指标菜单据此关闭（不依赖 window focus 事件）
          if (paneIdRef.current) window.api.reportFocus(paneIdRef.current)
          // 跨窗菜单互斥：打开时写一个 owner 标记，其它窗的菜单（订阅 storage）会据此关闭。
          // 用 nonce 保证每次打开都是新值，storage 事件才会触发（相同值不触发）。
          if (!open && windowId) {
            try {
              localStorage.setItem(
                MENU_OWNER_KEY,
                JSON.stringify({ id: windowId, nonce: ++menuOwnerSeq })
              )
            } catch {
              /* localStorage 不可用则退化为仅靠焦点联动 */
            }
          }
          setOpen((v) => !v)
        }}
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
