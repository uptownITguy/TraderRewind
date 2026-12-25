// ============================================================
// TraderRewind — 唯一键位表（设置页「快捷键」栏）
// 主窗主图 / 主窗副图格 / 浮窗逐键同义；训练页底部横条已移除。
// ============================================================

import React from 'react'
import { useT, type MessageKey } from '../../i18n'

interface ShortcutRow {
  keys: string[]
  label: MessageKey
}

interface ShortcutGroup {
  title: MessageKey
  rows: ShortcutRow[]
}

const GROUPS: ShortcutGroup[] = [
  {
    title: 'shortcuts.group.playback',
    rows: [
      { keys: ['Enter'], label: 'shortcuts.enter' },
      { keys: ['Shift', '←'], label: 'shortcuts.shiftLeft' },
      { keys: ['Shift', '→'], label: 'shortcuts.shiftRight' },
      { keys: ['Space'], label: 'shortcuts.space' },
      { keys: ['T'], label: 'shortcuts.t' }
    ]
  },
  {
    title: 'shortcuts.group.trade',
    rows: [
      { keys: ['B'], label: 'shortcuts.buy' },
      { keys: ['S'], label: 'shortcuts.sell' },
      { keys: ['B/S'], label: 'shortcuts.noteFast' },
      { keys: ['B/S'], label: 'shortcuts.noteSubmit' },
      { keys: ['C'], label: 'shortcuts.c' }
    ]
  },
  {
    title: 'shortcuts.group.view',
    rows: [{ keys: ['←', '→'], label: 'shortcuts.lr' }]
  },
  {
    title: 'shortcuts.group.general',
    rows: [
      { keys: ['↑', '↓'], label: 'shortcuts.ud' },
      { keys: ['Shift', '↑', '↓'], label: 'shortcuts.shiftUD' },
      { keys: ['Esc'], label: 'shortcuts.esc' },
      { keys: ['Delete'], label: 'shortcuts.delete' }
    ]
  }
]

function Kbd({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <kbd className="inline-flex h-[19px] min-w-[19px] shrink-0 items-center justify-center rounded-[3px] border border-[var(--border-strong)] bg-[var(--surface-2)] px-[5px] font-mono text-[10.5px] leading-none text-[var(--text-secondary)]">
      {children}
    </kbd>
  )
}

export function ShortcutHints(): React.JSX.Element {
  const { t } = useT()
  return (
    <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-1)] p-4">
      <h3 className="text-[13px] font-semibold text-[var(--text-primary)]">
        {t('shortcuts.title')}
      </h3>
      <p className="mt-1 text-[11px] leading-relaxed text-[var(--text-muted)]">
        {t('shortcuts.desc')}
      </p>
      <div className="mt-4 grid grid-cols-1 gap-x-8 gap-y-5 lg:grid-cols-2">
        {GROUPS.map((group) => (
          <div key={group.title}>
            <div className="mb-2 border-b border-[var(--border-subtle)] pb-1 text-[11.5px] font-medium text-[var(--c-accent)]">
              {t(group.title)}
            </div>
            <div className="flex flex-col gap-1.5">
              {group.rows.map((row, i) => (
                <div key={`${group.title}-${i}`} className="flex items-start gap-2.5">
                  <span className="flex shrink-0 items-center gap-1 pt-[1px]">
                    {row.keys.map((key, j) => (
                      <Kbd key={j}>{key}</Kbd>
                    ))}
                  </span>
                  <span className="text-[11px] leading-[19px] text-[var(--text-secondary)]">
                    {t(row.label)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
      <div className="mt-4 rounded-md border border-dashed border-[var(--border-subtle)] px-3 py-2 text-[10.5px] leading-relaxed text-[var(--text-faint)]">
        {t('shortcuts.stepPlay')}
      </div>
    </div>
  )
}
