// ============================================================
// TraderRewind — 图表外观状态（全局，改动即时生效并持久化）
// ============================================================

import { create } from 'zustand'
import {
  DEFAULT_CHART_THEME,
  normalizeTheme,
  type ChartTheme
} from '@shared/types/chart-theme'

interface ChartThemeState {
  theme: ChartTheme
  loaded: boolean
  load: () => Promise<void>
  /** 修改任意字段：立刻生效并即时写盘（主进程写盘成功后立即广播给浮窗） */
  patch: (p: Partial<ChartTheme>) => void
  reset: () => void
}

/**
 * 判断背景色是否为浅色：支持 #rgb / #rrggbb / rgb(a)，
 * 取 0.299R+0.587G+0.114B 亮度，阈值 140；解析失败回退 false（dark）。
 * 用于把现有「浅色背景」K 线预设推导为 UI 配色方案，零类型 / 零持久化变更。
 */
/**
 * 图表坐标轴分隔线色：时间轴上沿 + 价格轴左沿。
 * 与 UI 外壳的 --border-subtle 两值对齐（深 #2a2a2a / 浅 #dfe4ed），
 * 但用背景亮度直接推导，不读 CSS 变量——与 applyUiScheme 同源、零时序依赖。
 * 用于替换 lightweight-charts 里写死的 borderColor，让切深浅主题时分隔线跟随。
 */
export function axisBorderColor(theme: ChartTheme): string {
  return isLightColor(theme.background) ? '#dfe4ed' : '#2a2a2a'
}

export function isLightColor(color: string): boolean {
  if (typeof color !== 'string') return false
  let r = 0
  let g = 0
  let b = 0
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color)
  if (hex) {
    const h = hex[1]
    if (h.length === 3) {
      r = parseInt(h[0] + h[0], 16)
      g = parseInt(h[1] + h[1], 16)
      b = parseInt(h[2] + h[2], 16)
    } else {
      r = parseInt(h.slice(0, 2), 16)
      g = parseInt(h.slice(2, 4), 16)
      b = parseInt(h.slice(4, 6), 16)
    }
  } else {
    const rgba = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(color)
    if (!rgba) return false
    r = Number(rgba[1])
    g = Number(rgba[2])
    b = Number(rgba[3])
  }
  return 0.299 * r + 0.587 * g + 0.114 * b >= 140
}

/**
 * T3/T4：按 K 线背景亮度切 UI 配色（只切 data-ui 属性 + CSS 变量，不碰布局/涨跌语义）。
 * 主窗由 patch/load/reset 调用；浮窗收到广播后调用自己的这份，两边各自切自己的 documentElement。
 */
export function applyUiScheme(theme: ChartTheme): void {
  if (typeof document === 'undefined') return
  document.documentElement.dataset.ui = isLightColor(theme.background) ? 'light' : 'dark'
}

/**
 * C1：把 UI 外壳的实际 CSS 变量值同步给主进程，让原生标题栏/弹窗底色跟随。
 * 不写死色：直接读 :root 上的变量——浅色外壳覆盖变量后自动跟随。
 * 必须在 applyUiScheme() 之后调用，才能读到切好方案的实时值。
 */
export function syncNativeTheme(): void {
  if (typeof window === 'undefined') return
  const css = getComputedStyle(document.documentElement)
  const read = (name: string, fallback: string): string =>
    css.getPropertyValue(name).trim() || fallback
  window.api.updateNativeTheme({
    backgroundColor: read('--surface-0', '#0b0b0b'),
    titleBarColor: read('--surface-1', '#111111'),
    popupTitleBarColor: read('--popup-titlebar-bg', '#1a1527'),
    symbolColor: read('--text-secondary', '#a3a3a3')
  })
}

export const useChartThemeStore = create<ChartThemeState>((set, get) => ({
  theme: { ...DEFAULT_CHART_THEME },
  loaded: false,

  load: async () => {
    try {
      const remote = await window.api.getChartTheme()
      const next = normalizeTheme(remote)
      set({ theme: next, loaded: true })
      applyUiScheme(next)
    } catch {
      set({ loaded: true })
    }
    syncNativeTheme()
  },

  patch: (p) => {
    const next = normalizeTheme({ ...get().theme, ...p })
    set({ theme: next })
    applyUiScheme(next)
    // 即时写盘：主进程写盘成功后立即广播给所有浮窗，不等防抖
    void window.api.setChartTheme(next)
    syncNativeTheme()
  },

  reset: () => {
    const next = { ...DEFAULT_CHART_THEME }
    set({ theme: next })
    applyUiScheme(next)
    void window.api.setChartTheme(next)
    syncNativeTheme()
  }
}))
