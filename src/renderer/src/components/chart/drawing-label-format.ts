// ============================================================
// TraderRewind — 画线库运行时标签汉化（formatLabel 钩子）
//
// 背景：尺子 / 测量工具的统计框文字由 lightweight-charts-drawing 画在 canvas 上，
//       不在 React 属性框词条里。库原生提供 formatLabel 钩子，按 id 回调宿主，
//       返回 string 即替换显示文字，undefined / null 走库默认。
//
// 关键点：
//  · 库的 ho()/wr() 先把每个 part 过 formatLabel，再用 ", " 拼成 stats-row。
//    所以只要汉化原子 part，整行自动变成「17 根, 4时15分」，无需碰 stats-row。
//  · 只改显示文字，label 里的 bars / seconds / change 等数值一个都不动，
//    画线存储 / IPC / 跨窗同步完全不受影响。
//  · 英文模式直接返回 undefined，走库原始英文文案，与改动前逐字一致。
// ============================================================

import type { LabelFormatter, DrawingLabel } from 'lightweight-charts-drawing'
import type { Locale } from '@shared/types/locale'
import { translate, type MessageKey } from '../../i18n'

/** caption 类固定英文词 → 词条键（库原文大小写敏感） */
const CAPTION_KEYS: Record<string, MessageKey> = {
  'Add text': 'dl.caption.addText',
  'Left Shoulder': 'dl.caption.leftShoulder',
  'Head': 'dl.caption.head',
  'Right Shoulder': 'dl.caption.rightShoulder',
  'SUCCESS': 'dl.caption.success',
  'FAILURE': 'dl.caption.failure'
}

/**
 * 秒 → 紧凑中文跨度：4h15m → 4时15分。
 * 对齐库 oo() 的 d/h/m/s 拆分与「只显示非零段」语义；全零返回空串（库也会跳过）。
 */
function formatSpanZh(seconds: number): string {
  const negative = seconds < 0
  let rest = Math.abs(Math.round(seconds))
  const days = Math.floor(rest / 86400); rest -= days * 86400
  const hours = Math.floor(rest / 3600); rest -= hours * 3600
  const minutes = Math.floor(rest / 60); rest -= minutes * 60
  const secs = rest

  const parts: string[] = []
  if (days) parts.push(translate('zh', 'dl.span.day', { n: days }))
  if (hours) parts.push(translate('zh', 'dl.span.hour', { n: hours }))
  if (minutes) parts.push(translate('zh', 'dl.span.minute', { n: minutes }))
  if (secs) parts.push(translate('zh', 'dl.span.second', { n: secs }))
  return (negative ? '-' : '') + parts.join('')
}

/**
 * 生成按当前语言的画线标签格式化器。
 * 英文模式返回空钩子（库默认），中文模式只接管含英文的原子标签。
 */
export function makeDrawingLabelFormatter(locale: Locale): LabelFormatter {
  if (locale === 'en') return () => undefined

  return (label: DrawingLabel): string | undefined => {
    switch (label.id) {
      case 'bars-range':
        return translate('zh', 'dl.bar', { n: label.bars })

      case 'time-span':
        return formatSpanZh(label.seconds)

      case 'distance': {
        // 库原文形如 "distance: 320 px"，只取数字交给词条拼「距离 N 像素」
        const m = /^distance:\s*([\d,]+(?:\.\d+)?)\s*px$/i.exec(label.text)
        return m ? translate('zh', 'dl.distance', { n: m[1] }) : undefined
      }

      case 'volume': {
        // 库原文形如 "Vol 12.3K"，保留紧凑数值
        const m = /^Vol\s+(.+)$/.exec(label.text)
        return m ? translate('zh', 'dl.volume', { n: m[1] }) : undefined
      }

      case 'caption': {
        const key = CAPTION_KEYS[label.text]
        return key ? translate('zh', key) : undefined
      }

      // price-range / price / fib-level / pearson / gann-ratio / forecast*
      // 均为纯数值与符号，中英都不翻译；stats-row 由库用已汉化的 parts 自行拼接。
      default:
        return undefined
    }
  }
}
