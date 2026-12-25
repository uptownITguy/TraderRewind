// ============================================================
// TraderRewind — 应用级模块导航（嵌入 TitleBar 同一行）
//
// F1/C2：把原 Sidebar 的 5 个模块页签移到标题栏，与 "TraderRewind" 同一水平线。
// 按钮严格沿用原侧边栏的字号/尺寸（12px、lucide 16px、约 20px 高），选中态紫字淡紫底。
// 三档响应式断点用 ResizeObserver 量可用宽度，避免被 Windows 系统按钮（CAPTION_WIDTH）遮挡。
// ============================================================

import React, { useEffect, useRef, useState } from 'react'
import clsx from 'clsx'
import { LayoutDashboard, Database, PlayCircle, BarChart3, Settings, MoreHorizontal } from 'lucide-react'
import { useAppStore, type PaneId } from '../../stores/app-store'
import { useT } from '../../i18n'
import type { MessageKey } from '../../i18n/messages'

const NAV_ITEMS: { id: PaneId; labelKey: MessageKey; icon: React.ReactNode }[] = [
  { id: 'hub', labelKey: 'nav.hub', icon: <LayoutDashboard size={16} /> },
  { id: 'data', labelKey: 'nav.data', icon: <Database size={16} /> },
  { id: 'training', labelKey: 'nav.training', icon: <PlayCircle size={16} /> },
  { id: 'journal', labelKey: 'nav.journal', icon: <BarChart3 size={16} /> },
  { id: 'settings', labelKey: 'nav.settings', icon: <Settings size={16} /> }
]

type Density = 'full' | 'icon' | 'minimal'

/**
 * 依据可用宽度选档：
 * - full    >= 560px：图标 + 文字
 * - icon    >= 360px：仅图标 + tooltip
 * - minimal <  360px：只保留「工作台 / 训练」+ 溢出菜单
 * 断点按 5 个页签估算（full 每页约 108px），窄窗时优先保住高频入口。
 */
function densityFor(width: number): Density {
  if (width >= 560) return 'full'
  if (width >= 360) return 'icon'
  return 'minimal'
}

export function TopNav(): React.JSX.Element {
  const { activePane, setActivePane } = useAppStore()
  const { t } = useT()
  const wrapRef = useRef<HTMLDivElement>(null)
  const [density, setDensity] = useState<Density>('full')
  const [overflowOpen, setOverflowOpen] = useState(false)

  useEffect(() => {
    const el = wrapRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width ?? 0
      setDensity(densityFor(w))
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const renderTab = (item: (typeof NAV_ITEMS)[number], showLabel: boolean): React.JSX.Element => {
    const active = activePane === item.id
    return (
      <button
        key={item.id}
        type="button"
        onClick={() => setActivePane(item.id)}
        title={t(item.labelKey)}
        aria-current={active ? 'page' : undefined}
        className={clsx(
          'flex h-5 items-center gap-1 rounded px-1.5 py-0.5 text-[12px] transition-colors',
          active
            ? 'bg-[var(--c-accent-tint)] text-[var(--c-accent)]'
            : 'text-[var(--text-secondary)] hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)]'
        )}
      >
        <span className="shrink-0">{item.icon}</span>
        {showLabel && <span className="truncate">{t(item.labelKey)}</span>}
      </button>
    )
  }

  if (density === 'minimal') {
    const primary = NAV_ITEMS.filter((i) => i.id === 'hub' || i.id === 'training')
    const rest = NAV_ITEMS.filter((i) => i.id !== 'hub' && i.id !== 'training')
    return (
      <div ref={wrapRef} className="relative flex min-w-0 items-center gap-0.5">
        {primary.map((i) => renderTab(i, false))}
        <button
          type="button"
          title={t('nav.more')}
          aria-label={t('nav.more')}
          onClick={() => setOverflowOpen((v) => !v)}
          className="flex h-5 w-5 items-center justify-center rounded text-[var(--text-secondary)] hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)]"
        >
          <MoreHorizontal size={16} />
        </button>
        {overflowOpen && (
          <div className="absolute left-0 top-full z-40 mt-1 rounded-md border border-[var(--border-strong)] bg-[var(--surface-1)] py-1">
            {rest.map((i) => (
              <button
                key={i.id}
                type="button"
                onClick={() => {
                  setActivePane(i.id)
                  setOverflowOpen(false)
                }}
                className={clsx(
                  'flex w-full items-center gap-1.5 px-2 py-1 text-[12px]',
                  activePane === i.id
                    ? 'text-[var(--c-accent)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                )}
              >
                {i.icon}
                <span>{t(i.labelKey)}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    )
  }

  return (
    <div ref={wrapRef} className="flex min-w-0 items-center gap-0.5">
      {NAV_ITEMS.map((i) => renderTab(i, density === 'full'))}
    </div>
  )
}
