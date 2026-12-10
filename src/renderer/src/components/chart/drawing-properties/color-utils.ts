// ============================================================
// TraderRewind — 画线颜色 / 不透明度换算
//
// UI 口径：不透明度 0-100，数值越大越不透明。
// 底层口径：
//   · 线条类字段写 rgba(r,g,b,α)，α = 不透明度 / 100
//   · 背景类字段写 transparency = 100 − 不透明度（库原生口径，越大越透明）
// 画线库 xt()/Pt() 支持 rgba 字符串，故不需要改库。
// ============================================================

export interface ParsedColor {
  hex: string
  alpha: number
}

const clamp = (v: number, min: number, max: number): number => Math.min(max, Math.max(min, v))

const roundAlpha = (v: number): number => Math.round(clamp(v, 0, 1) * 100) / 100

/** 解析 #rgb / #rrggbb / rgb() / rgba()，统一返回小写 hex 与 0..1 的 alpha */
export function parseColor(value: string): ParsedColor {
  const raw = (value ?? '').trim()
  if (!raw) return { hex: '#2962ff', alpha: 1 }

  const rgba = raw.match(/^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*(?:,\s*([\d.]+)\s*)?\)$/i)
  if (rgba) {
    const toHex = (s: string): string => clamp(Number(s), 0, 255).toString(16).padStart(2, '0')
    const alpha = rgba[4] === undefined ? 1 : Number(rgba[4])
    return {
      hex: `#${toHex(rgba[1])}${toHex(rgba[2])}${toHex(rgba[3])}`,
      alpha: Number.isFinite(alpha) ? roundAlpha(alpha) : 1
    }
  }

  const hex = raw.replace('#', '')
  if (/^[0-9a-f]{3}$/i.test(hex)) {
    return {
      hex: `#${hex[0]}${hex[0]}${hex[1]}${hex[1]}${hex[2]}${hex[2]}`.toLowerCase(),
      alpha: 1
    }
  }
  if (/^[0-9a-f]{6}$/i.test(hex)) return { hex: `#${hex.toLowerCase()}`, alpha: 1 }
  return { hex: '#2962ff', alpha: 1 }
}

/** hex + alpha → 库可识别的颜色字符串；完全不透明时写回纯 hex，避免格式漂移 */
export function toRgba(hex: string, alpha: number): string {
  const safeHex = parseColor(hex).hex
  const a = roundAlpha(alpha)
  if (a >= 1) return safeHex
  return `rgba(${parseInt(safeHex.slice(1, 3), 16)},${parseInt(safeHex.slice(3, 5), 16)},${parseInt(safeHex.slice(5, 7), 16)},${a})`
}

/** 当前颜色 + UI 不透明度 → 最终写回颜色 */
export function withOpacity(color: string, opacity: number): string {
  const { hex } = parseColor(color)
  return toRgba(hex, clamp(opacity, 0, 100) / 100)
}

/** UI 不透明度 → 库 transparency */
export function opacityToTransparency(opacity: number): number {
  return clamp(Math.round(100 - clamp(opacity, 0, 100)), 0, 100)
}

/** 库 transparency → UI 不透明度 */
export function transparencyToOpacity(transparency: number): number {
  return clamp(Math.round(100 - clamp(transparency, 0, 100)), 0, 100)
}

/** 从任意颜色串取 UI 不透明度（用于取色窗回填） */
export function colorOpacity(color: string): number {
  return Math.round(parseColor(color).alpha * 100)
}
