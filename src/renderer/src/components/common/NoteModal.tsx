// ============================================================
// TraderRewind — 共享下单备注框（V25 甲方案）
//
// 主窗与浮窗各渲染一份；草稿真源在主窗 TrainingPane，经快照下发。
// 组件内部只保留「临时标签输入」这一类局部态，其余全部由 props 注入，
// 通过 handle.submit() 提交时从 ref 读取最新 payload，避开闭包 stale。
// ============================================================

import React, {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState
} from 'react'
import clsx from 'clsx'
import { Plus, X } from 'lucide-react'
import {
  MAX_TRADE_TAG_LEN,
  MAX_TRADE_TAGS,
  normalizeTagInput,
  stripEmoji
} from '@shared/types/trade-tags'
import { formatPrice } from '../../utils/format'
import { useT } from '../../i18n'
import { tagChipClass, sortTagsByText, useTagColors } from '../../utils/tag-color'

export interface NoteModalPayload {
  note: string
  tags: string[]
}

export interface NoteModalProps {
  open: boolean
  side: 'buy' | 'sell' | null
  symbol: string
  lot: number
  entryPrice: number | null
  priceDigits: number
  tagLibrary: string[]
  maxTags: number
  note: string
  tags: string[]
  onChange: (payload: NoteModalPayload) => void
  onSubmit: (withNote: boolean, payload: NoteModalPayload) => void
  onCancel: () => void
}

export interface NoteModalHandle {
  /** 用当前最新 payload 提交；withNote=false = 空备注快成交 */
  submit: (withNote: boolean) => void
  cancel: () => void
}

/** 底部快捷键小标签，样式与训练页 Kbd 保持一致 */
function Kbd({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <kbd className="inline-flex h-[17px] min-w-[17px] items-center justify-center rounded-[3px] border border-[var(--border-strong)] bg-[var(--surface-2)] px-[4px] font-mono text-[10px] leading-none text-[var(--text-secondary)]">
      {children}
    </kbd>
  )
}

export const NoteModal = forwardRef<NoteModalHandle, NoteModalProps>(function NoteModal(props, ref) {
  const { t } = useT()
  const {
    open,
    side,
    symbol,
    lot,
    entryPrice,
    priceDigits,
    tagLibrary,
    maxTags,
    note,
    tags,
    onChange,
    onSubmit,
    onCancel
  } = props

  useTagColors() // 跨窗首次分配新标签时刷新底色
  const [tagDraft, setTagDraft] = useState('')
  const [tagEditing, setTagEditing] = useState(false)
  const tagInputRef = useRef<HTMLInputElement>(null)
  /** props 即时值：handle 与各事件回调都读它，不受渲染帧闭包影响 */
  const propsRef = useRef(props)
  propsRef.current = props
  const tagDraftRef = useRef(tagDraft)
  tagDraftRef.current = tagDraft

  useEffect(() => {
    if (!open) {
      setTagDraft('')
      setTagEditing(false)
    }
  }, [open])

  useEffect(() => {
    if (tagEditing) tagInputRef.current?.focus()
  }, [tagEditing])

  /** 把输入框里未回车的标签结算进最终 tags（不改 state，避免异步竞态） */
  const resolveTags = (): string[] => {
    const p = propsRef.current
    const pending = normalizeTagInput(tagDraftRef.current)
    return pending && !p.tags.includes(pending) && p.tags.length < p.maxTags
      ? [...p.tags, pending]
      : [...p.tags]
  }
  const resolvePayload = (): NoteModalPayload => ({
    note: propsRef.current.note,
    tags: resolveTags()
  })

  useImperativeHandle(
    ref,
    (): NoteModalHandle => ({
      submit: (withNote: boolean) => onSubmit(withNote, resolvePayload()),
      cancel: () => onCancel()
    })
  )

  if (!open || !side) return null

  const toggleTag = (tag: string): void => {
    const p = propsRef.current
    const next = p.tags.includes(tag)
      ? p.tags.filter((x) => x !== tag)
      : p.tags.length >= p.maxTags
        ? p.tags
        : [...p.tags, tag]
    onChange({ note: p.note, tags: next })
  }

  const commitTagDraft = (): void => {
    const p = propsRef.current
    const value = normalizeTagInput(tagDraftRef.current)
    setTagDraft('')
    setTagEditing(false)
    if (!value) return
    if (p.tags.includes(value) || p.tags.length >= p.maxTags) return
    onChange({ note: p.note, tags: [...p.tags, value] })
  }

  const sideKey = side === 'buy' ? 'b' : 's'
  const isBuy = side === 'buy'

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onCancel()
      }}
    >
      <div
        className="flex max-h-[calc(100vh-32px)] w-full max-w-[min(560px,calc(100vw-24px))] flex-col rounded-lg border border-[var(--border-strong)] bg-[var(--surface-1)] p-4 shadow-2xl"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-baseline gap-2">
          <h3 className="text-[13px] font-semibold text-[var(--text-primary)]">
            {t('noteModal.title')}
          </h3>
          <span className="ml-auto text-[10px] text-[var(--text-faint)]">
            {t('noteModal.hotkeyHint', { key: isBuy ? 'B' : 'S' })}
          </span>
        </div>
        <p className="mt-1 shrink-0 text-[11px] text-[var(--text-muted)]">
          {t('noteModal.summary', {
            side: isBuy ? t('training.buy') : t('training.sell'),
            symbol,
            lot: lot.toFixed(2)
          })}{' '}
          <span className="font-mono">
            {entryPrice != null ? formatPrice(entryPrice, priceDigits) : '--'}
          </span>
        </p>
        <textarea
          value={note}
          onChange={(e) => onChange({ note: e.target.value, tags: [...propsRef.current.tags] })}
          onKeyDown={(e) => {
            // 同方向键 + 空备注 = 跳过备注直接成交（与主窗老路径同义）
            const key = e.key.toLowerCase()
            if (
              key === sideKey &&
              !e.nativeEvent.isComposing &&
              note.trim() === '' &&
              !e.ctrlKey &&
              !e.metaKey &&
              !e.altKey
            ) {
              e.preventDefault()
              onSubmit(false, resolvePayload())
              return
            }
            if (e.key === 'Escape') {
              e.preventDefault()
              e.stopPropagation()
              onCancel()
            }
          }}
          rows={4}
          placeholder={t('noteModal.placeholder')}
          className="mt-2.5 w-full shrink-0 resize-none rounded-md border border-[var(--border-subtle)] bg-[var(--surface-2)] px-2.5 py-2 text-[12px] leading-relaxed text-[var(--text-primary)] outline-none placeholder:text-[var(--text-faint)] focus:border-[var(--c-accent)]"
        />
        {/* 标签区：计数行固定，chips 在框内滚动（100/30 标签不撑高弹框），标题/输入/按钮始终可见 */}
        <div className="mt-2 flex shrink-0 items-center gap-1.5">
          <span className="text-[10px] text-[var(--text-faint)]">{t('noteModal.tags')}</span>
          {tags.length > 0 && (
            <span className="ml-auto text-[9.5px] leading-none text-[var(--text-faint)]">
              {tags.length}/{maxTags}
            </span>
          )}
        </div>
        <div className="mt-1 min-h-0 flex-1 overflow-y-auto">
          <div className="flex flex-wrap items-center gap-1.5">
          {sortTagsByText(tagLibrary).map((tag) => {
            const on = tags.includes(tag)
            return (
              <button
                key={`lib-${tag}`}
                onClick={() => toggleTag(tag)}
                title={on ? t('training.tagCancelHint') : t('training.tagAddHint')}
                className={clsx(
                  'inline-flex items-center gap-1 rounded border px-1.5 py-[1px] text-[10.5px] leading-none transition-colors',
                  tagChipClass(tag),
                  on ? 'tag-chip-selected' : 'border-dashed hover:border-[var(--border-strong)]'
                )}
              >
                <span className="min-w-0 break-all">{tag}</span>
                {on && <X size={9} />}
              </button>
            )
          })}
          {sortTagsByText(tags.filter((tag) => !tagLibrary.includes(tag)))
            .map((tag) => (
              <button
                key={`own-${tag}`}
                onClick={() => toggleTag(tag)}
                title={t('training.removeTag')}
                className={clsx(
                  'inline-flex items-center gap-1 rounded border px-1.5 py-[1px] text-[10.5px] leading-none tag-chip-selected',
                  tagChipClass(tag)
                )}
              >
                <span className="min-w-0 break-all">{tag}</span>
                <X size={9} />
              </button>
            ))}
          {tagEditing ? (
            <input
              ref={tagInputRef}
              value={tagDraft}
              maxLength={MAX_TRADE_TAG_LEN}
              onChange={(e) => setTagDraft(stripEmoji(e.target.value))}
              onCompositionEnd={(e) => setTagDraft(stripEmoji(e.currentTarget.value))}
              onBlur={commitTagDraft}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  e.stopPropagation()
                  commitTagDraft()
                } else if (e.key === 'Escape') {
                  e.stopPropagation()
                  setTagDraft('')
                  setTagEditing(false)
                }
              }}
              placeholder={t('settings.tags.placeholder')}
              className="w-[72px] rounded border border-[var(--c-accent)] bg-[var(--surface-2)] px-1.5 py-[1px] text-[10.5px] leading-none text-[var(--text-primary)] outline-none placeholder:text-[var(--text-faint)]"
            />
          ) : tags.length < maxTags ? (
            <button
              onClick={() => setTagEditing(true)}
              title={t('settings.tags.add', { max: maxTags })}
              className="inline-flex h-[17px] w-[17px] shrink-0 items-center justify-center rounded border border-dashed border-[var(--border-strong)] text-[var(--text-faint)] transition-colors hover:border-[var(--c-accent)] hover:text-[var(--c-accent)]"
            >
              <Plus size={11} />
            </button>
          ) : null}
          </div>
        </div>

        <div className="mt-2.5 flex shrink-0 flex-col items-center gap-2">
          <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-center text-[10.5px] leading-none text-[var(--text-faint)]">
            <span className="flex items-center gap-1.5" title={t('training.orderNoteAgainHint')}>
              {t('training.orderNotePressKey')}
              <Kbd>{isBuy ? 'B' : 'S'}</Kbd>
              {t('training.orderNoteSubmit')}
            </span>
            <span className="flex items-center gap-1.5">
              <Kbd>Esc</Kbd>
              {t('training.escCancel')}
            </span>
          </div>
          <div className="flex items-center justify-center gap-2">
            <button
              onClick={onCancel}
              className="inline-flex h-7 shrink-0 items-center justify-center whitespace-nowrap rounded-md border border-[var(--border-subtle)] px-3 text-[11.5px] leading-none text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              {t('training.cancel')}
            </button>
            <button
              onClick={() => onSubmit(false, resolvePayload())}
              title={t('training.orderNoteSkipHint')}
              className="inline-flex h-7 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-strong)] px-3 text-[11.5px] leading-none text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              {t('training.orderNoteSkip')}
            </button>
            <button
              onClick={() => onSubmit(true, resolvePayload())}
              title={t('training.orderNoteConfirmHint')}
              className={clsx(
                'inline-flex h-7 shrink-0 items-center justify-center whitespace-nowrap rounded-md px-3 text-[11.5px] font-medium leading-none text-white transition hover:brightness-110',
                isBuy ? 'bg-[var(--c-neg)]' : 'bg-[var(--c-pos)]'
              )}
            >
              {t('training.orderNoteConfirm')}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
})
