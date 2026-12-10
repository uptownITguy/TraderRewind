// ============================================================
// TraderRewind — 画线属性词条双语入口
//
// 词条本体已迁到 src/renderer/src/i18n/modules/drawing-properties.ts，
// 并并入 messages.ts 的 MessageKey，跟随 useLocaleStore 统一切换。
// 这里只保留按「英文原文 / 中文原文」查 id 的薄封装。
//
// 中文来源：deepentropy/opentrader zh-Hans.json（MIT）
//           commit efbe9d46f2e66e155a93a67877f6b7f396a17fae
// 工具名复用 drawing-toolbar-groups.ts 的 zh / en，不重复建表。
// ============================================================

import type { Locale } from '@shared/types/locale'
import { translate, type MessageKey } from '../../../i18n'
import {
  TERM_ID_BY_TEXT, TERM_EN_BY_ZH
} from '../../../i18n/modules/drawing-properties'
import { findToolItem } from '../drawing-toolbar-groups'

/**
 * 按当前语言翻译一个属性文本。
 * 入参既可以是英文词条键（如 `Border` / `solid`），也可以是中文原文（如 `边框`）。
 * 查不到就原样返回 —— 宁可露出原文，也不要露出键名或空白。
 */
export function propText(locale: Locale, text: string): string {
  const id = TERM_ID_BY_TEXT[text]
  if (!id) return text
  return translate(locale, `dp.term.${id}` as MessageKey)
}

/** 兼容旧调用：默认仍按中文界面解释 */
export function propLabel(title: string, locale: Locale = 'zh'): string {
  return propText(locale, title)
}

/** 供需要「中文原文 → 英文原文」的调用方使用（例如构造选项表） */
export function propEnZh(text: string): string {
  return TERM_EN_BY_ZH[text] ?? text
}

/** 工具中文名：按语言取工具栏表里的 zh / en，回退到词条表，再回退 kind 原文 */
export function toolLabel(kind: string, locale: Locale): string {
  const item = findToolItem(kind as Parameters<typeof findToolItem>[0])
  if (locale === 'en') return item?.en ?? item?.zh ?? propText(locale, kind)
  return item?.zh ?? propText(locale, kind)
}
