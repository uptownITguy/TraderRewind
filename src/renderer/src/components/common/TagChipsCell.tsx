// ============================================================
// TraderRewind — 表格「标签」列单元格（Q2-b / Q2-e）
//
// 全文显示优先：每个标签按全文本显示、宽度自适应。
// 规则 A：只有 1 个标签 → 永远全文，超长靠自适应宽度消化（列宽放开）。
// 规则 B：多个标签整体放不下 → 尾部折叠成精致 ··· 按钮，浮层只读看全文。
// chip 点击沿用「点亮/熄灭筛选」语义，与筛选条完全一致。
// bug15 V2（3.4 方案 1）：compact（表格列等宽度受限场景）下，单标签降到
// 8px 仍放不下的极端情况也折叠成 ···（浮层看全文），保证行高恒定；
// 非 compact 保持规则 A（8px 兜底全文）。
// ============================================================

import React, { useCallback, useMemo, useState } from 'react'
import clsx from 'clsx'
import { MoreHorizontal } from 'lucide-react'
import { useT } from '../../i18n'
import {
  tagChipClass,
  sortTagsByText,
  useTagColors,
  useOverflowTags,
  measureTextWidth
} from '../../utils/tag-color'

interface Props {
  tags: string[]
  /** 当前筛选选中的标签（空数组 = 不显示选中态） */
  selected?: string[]
  /** 点 chip 切换筛选；不传则 chip 只读（当前持仓列） */
  onToggle?: (tag: string) => void
  /**
   * 紧凑模式（表格列等宽度受限场景）：单标签降到 8px 仍放不下时也折叠成
   * ···（浮层看全文），保证行高恒定；非 compact 保持规则 A 全文兜底。
   */
  compact?: boolean
}

export function TagChipsCell({ tags, selected = [], onToggle, compact = false }: Props): React.JSX.Element | null {
  const { t } = useT()
  useTagColors()
  const [open, setOpen] = useState(false)

  const ordered = useMemo(() => sortTagsByText(tags), [tags])
  const noExtra = useCallback(() => 0, [])

  // 表格 td 宽度由表格布局定；span 用 min-w-0 flex-1 撑满单元格，clientWidth 即可用宽度
  const { containerRef, shown, hidden, width, ready } = useOverflowTags(ordered, {
    font: '10px system-ui',
    chipPaddingX: 10, // px-1 = 4*2 + border 2
    gap: 4,
    moreWidth: 26,
    extra: noExtra
  })

  // 规则 A：单标签超长降字号（不省略）；列宽 tag-cell-single 放开上限。
  // 10/9/8 都放不下时非 compact 仍以 8px 兜底全文。
  const singleFontPx = useMemo(() => {
    if (ordered.length !== 1 || !ready || width <= 0) return null
    const tag = ordered[0]
    for (const px of [10, 9, 8]) {
      if (measureTextWidth(tag, `${px}px system-ui`) + 10 <= width) return px
    }
    return 8
  }, [ordered, ready, width])

  // compact：极端单标签（8px 仍放不下）走折叠通道，与多标签规则 B 同款 ···
  const singleOverflow = useMemo(() => {
    if (!compact || ordered.length !== 1 || !ready || width <= 0) return false
    const tag = ordered[0]
    return ![10, 9, 8].some((px) => measureTextWidth(tag, `${px}px system-ui`) + 10 <= width)
  }, [compact, ordered, ready, width])

  if (tags.length === 0) {
    return <span className="text-[11px] text-[var(--text-faint)]">—</span>
  }

  const chipClass = (tag: string, active: boolean): string =>
    clsx(
      'tag-chip-auto rounded border px-1 py-px text-[10px] leading-none transition-colors',
      tagChipClass(tag),
      active && 'tag-chip-selected',
      onToggle && 'cursor-pointer'
    )

  const renderChip = (tag: string) => {
    const active = selected.includes(tag)
    const style = singleFontPx != null ? { fontSize: `${singleFontPx}px` } : undefined
    if (!onToggle) {
      return (
        <span key={tag} className={chipClass(tag, active)} style={style} title={tag}>
          {tag}
        </span>
      )
    }
    return (
      <button
        key={tag}
        type="button"
        onClick={(e) => {
          e.stopPropagation()
          onToggle(tag)
        }}
        className={chipClass(tag, active)}
        style={style}
        title={active ? t('tagFilter.offHint', { tag }) : t('tagFilter.onHint', { tag })}
      >
        {tag}
      </button>
    )
  }

  const single = ordered.length === 1
  // compact 极端单标签：显示层当作「全部折叠」处理，复用多标签的 ··· + 浮层
  const effShown = singleOverflow ? [] : shown
  const effHidden = singleOverflow ? ordered : hidden

  return (
    <span className="relative inline-block w-full min-w-0">
      <span
        ref={containerRef}
        className={clsx('tag-cell-auto', single && 'tag-cell-single')}
      >
        {effShown.map(renderChip)}
        {effHidden.length > 0 && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              setOpen((v) => !v)
            }}
            className="tag-chip-more"
            title={t('tagFilter.moreHint', { n: hidden.length })}
            aria-label={t('tagFilter.moreHint', { n: hidden.length })}
          >
            <MoreHorizontal size={12} strokeWidth={2} />
          </button>
        )}
      </span>
      {open && effHidden.length > 0 && (
        <span className="tag-more-pop" onClick={(e) => e.stopPropagation()}>
          {effHidden.map((tag) => (
            <span
              key={tag}
              className={clsx('tag-more-item rounded border px-1 py-px text-[10px] leading-none', tagChipClass(tag))}
              title={tag}
            >
              {tag}
            </span>
          ))}
        </span>
      )}
    </span>
  )
}
