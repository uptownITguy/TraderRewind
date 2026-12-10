// ============================================================
// TraderRewind — 按屏幕/窗口分辨率的统一直观缩放系数
//
// 原实现住在 GroupedDrawingToolbar 里。浮窗标题栏也要按同一口径缩放，
// 抽到 hook 供两端共用，避免两处各算一份导致尺寸对不齐。
//
// 基准：1080p 满屏 = 1.0（按钮 32px）；下限 0.8 防小窗挤爆，上限 1.6
// 防大屏失真。跨屏 / 改分辨率时 renderer 的 resize 不一定触发，由主进程
// 推 DisplayMetrics（见 main/ipc/display-handlers.ts）覆盖 window.screen。
// ============================================================

import { useEffect, useRef, useState } from 'react'
import type { DisplayMetrics } from '@shared/types/multi-window'

const DESIGN_BASE_HEIGHT = 1080
const SCALE_MIN = 0.8
const SCALE_MAX = 1.6

export function computeScale(metrics?: DisplayMetrics | null): number {
  if (typeof window === 'undefined') return 1
  // DIP 工作区高度：主进程按本窗所在显示器给出，没拿到才回退 DOM screen
  const screenH = metrics?.workHeight || window.screen?.height || DESIGN_BASE_HEIGHT
  const windowH = window.innerHeight || DESIGN_BASE_HEIGHT
  const h = Math.min(screenH, windowH)
  return Math.max(SCALE_MIN, Math.min(SCALE_MAX, h / DESIGN_BASE_HEIGHT))
}

/** 订阅窗口 resize + 主进程的显示器度量变化，返回当前 scale */
export function useDisplayScale(): number {
  const [scale, setScale] = useState(() => computeScale())
  const metricsRef = useRef<DisplayMetrics | null>(null)

  useEffect(() => {
    const onResize = (): void => setScale(computeScale(metricsRef.current))
    window.addEventListener('resize', onResize)
    const off = window.api.onDisplayMetricsChanged((metrics: DisplayMetrics) => {
      metricsRef.current = metrics
      setScale(computeScale(metrics))
    })
    void window.api.getDisplayMetrics().then((metrics: DisplayMetrics | null) => {
      if (!metrics) return
      metricsRef.current = metrics
      setScale(computeScale(metrics))
    })
    return () => {
      window.removeEventListener('resize', onResize)
      off()
    }
  }, [])

  return scale
}
