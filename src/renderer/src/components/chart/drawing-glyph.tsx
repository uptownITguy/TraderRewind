// ============================================================
// TraderRewind — 画线工具图标渲染（bug17②：从 GroupedDrawingToolbar 抽出）
//
// 解除 favorite-tools ↔ GroupedDrawingToolbar 的循环 import：
// 收藏条与 13 组条共用同一套图标渲染，规则只有这一份。
// icon 参数：v2 图标 id（见 drawing-icons-v2）或少数兼容 lucide 键。
// v2 图标包：24×24 / 1.5px stroke / round / currentColor（Personal / Non-Commercial）。
// ============================================================

import React from 'react'
import { MousePointer2, Eye, Link2, Ruler, Circle, PenLine } from 'lucide-react'
import { getDrawingIconById } from './drawing-icon-map'

const LUCIDE_STROKE = 1.5 // 与 v2 包 1.5px 描边统一

/** v2 描边图标：24 viewBox + 1.5px + currentColor；找不到该 id 时返回 fallback */
const v2Glyph = (id: string, size: number, fallback: React.JSX.Element): React.JSX.Element => {
  const raw = getDrawingIconById(id)
  if (!raw) return fallback
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="shrink-0"
      dangerouslySetInnerHTML={{ __html: raw }}
    />
  )
}

export function Glyph({ icon, size = 14 }: { icon: string; size?: number }): React.JSX.Element {
  switch (icon) {
    // ---- 工具栏控制：优先 v2 包图标，双态尽量用包内 ----
    case 'magnet':
    case 'magnet-on':
      return v2Glyph('magnet-strong', size, <MousePointer2 size={size} strokeWidth={LUCIDE_STROKE} />)
    case 'magnet-off':
      return v2Glyph('magnet-weak', size, <MousePointer2 size={size} strokeWidth={LUCIDE_STROKE} />)
    case 'hide':
      // 已隐藏：包内 hide-all
      return v2Glyph('hide-all', size, <Eye size={size} strokeWidth={LUCIDE_STROKE} />)
    case 'hide-off':
      // 未隐藏：包内无「显示所有/睁眼」图标，用 lucide Eye（统一 1.5px）
      return <Eye size={size} strokeWidth={LUCIDE_STROKE} />
    case 'lock':
      return v2Glyph('lock-all', size, <PenLine size={size} strokeWidth={LUCIDE_STROKE} />)
    case 'lock-off':
      return v2Glyph('unlock-all', size, <PenLine size={size} strokeWidth={LUCIDE_STROKE} />)
    case 'sync':
      // 包内无链环/同步图标，保留 lucide Link2（统一 1.5px）
      return <Link2 size={size} strokeWidth={LUCIDE_STROKE} />
    case 'trash':
      return v2Glyph('remove-all', size, <PenLine size={size} strokeWidth={LUCIDE_STROKE} />)
    // ---- 辅助项：包内无精确对应，lucide 兜底（统一 1.5px） ----
    case 'cursor':
      return <MousePointer2 size={size} strokeWidth={LUCIDE_STROKE} />
    case 'wave':
      return <Ruler size={size} strokeWidth={LUCIDE_STROKE} />
    case 'dot':
      return <Circle size={size} strokeWidth={LUCIDE_STROKE} />
    // ---- 十字线：包内 cursor-cross（描边风格，与全套统一） ----
    case 'erase':
    case 'cursor-eraser':
      // 橡皮擦：v2 包 cursor-eraser.svg
      return v2Glyph('cursor-eraser', size, <PenLine size={size} strokeWidth={LUCIDE_STROKE} />)
    case 'crosshair':
    case 'cross-line':
      return v2Glyph('cursor-cross', size, <PenLine size={size} strokeWidth={LUCIDE_STROKE} />)
    // ---- 画线工具：全部走 v2 包（kind → id 见 drawing-icon-map） ----
    default:
      return v2Glyph(icon, size, <PenLine size={size} strokeWidth={LUCIDE_STROKE} />)
  }
}
