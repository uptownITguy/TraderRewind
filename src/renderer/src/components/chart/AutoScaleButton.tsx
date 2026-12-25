// ============================================================
// TraderRewind — 价格轴 Auto/Manual 切换按钮（V28 / D1、D5）
//
// 借鉴 TradingView：价格轴靠下方、水平居中一个「A」方按钮（V28.2 从贴
// 时间轴上沿的扁条上移 22px 并居中，避免鼠标够不到底边；V28.3 边长 28→24）。
// 亮=Auto（价格轴跟随可视 K 线自动缩放）、灭=Manual（价格范围锁定在用户设定的位置）。不加 L。
// 每个图表实例各自持有状态，不跨窗同步 —— 同一时刻主窗与浮窗可以不同。
//
// 鼠标不在右侧价格轴带内时隐藏（D5）；价格轴宽度与时间轴高度从 LWC
// 公开 API 读取，避免硬编码 DIP / CSS content scale 差异。
// ============================================================

import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type RefObject } from 'react'
import type { IChartApi } from 'lightweight-charts'
import { useT } from '../../i18n'
import clsx from 'clsx'

interface Props {
  chartRef: RefObject<IChartApi | null>
  /** 图表宿主元素，用于判断鼠标是否落在右侧价格轴带内 */
  hostRef: RefObject<HTMLElement | null>
  /** 切换后通知宿主重绘覆盖层（风险线 / 成交连线） */
  onToggle?: () => void
}

/** 按钮边长（V28.3 从 28 调小到 24）；居中公式与样式共用这一处 */
const BTN_SIZE = 24

export function AutoScaleButton({ chartRef, hostRef, onToggle }: Props) {
  const { t } = useT()
  const [auto, setAuto] = useState(true)
  const [visible, setVisible] = useState(false)
  const [axisW, setAxisW] = useState(56)
  const [timeH, setTimeH] = useState(22)
  const autoRef = useRef(true)

  /** 低频读真实 autoScale：按钮状态要反映右轴滚轮等外部造成的模式变化 */
  useEffect(() => {
    const read = (): void => {
      const chart = chartRef.current
      if (!chart) return
      try {
        const scale = chart.priceScale('right')
        const next = scale.options().autoScale
        if (next !== autoRef.current) {
          autoRef.current = next
          setAuto(next)
        }
        const w = scale.width()
        if (w > 0) setAxisW(w)
        setTimeH(chart.timeScale().height())
      } catch {
        // 图表尚未就绪：保留上一帧数据
      }
    }
    read()
    const id = window.setInterval(read, 400)
    return () => window.clearInterval(id)
  }, [chartRef])

  /**
   * D5：鼠标落在右侧价格轴带内才显示，离开即隐藏。
   * V28.3：监听要挂在「按钮 + 图表」共同的父容器上，不能挂在 host 上 ——
   * 按钮是 host 的兄弟节点（绝对定位盖在上面），鼠标从图表移到按钮会触发
   * host 的 mouseleave → 按钮隐藏 → 鼠标又落回 host → 又显示，形成横跳，
   * 表现为「鼠标一移到按钮上按钮就消失」。父容器同时包含两者，进出按钮
   * 不会触发它的 mouseleave；显隐判定仍用 host 的 rect 按 X 坐标算。
   */
  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    const surface = host.parentElement
    if (!surface) return
    const onMove = (e: MouseEvent): void => {
      const rect = host.getBoundingClientRect()
      setVisible(e.clientX >= rect.right - axisW)
    }
    const onLeave = (): void => setVisible(false)
    surface.addEventListener('mousemove', onMove)
    surface.addEventListener('mouseleave', onLeave)
    return () => {
      surface.removeEventListener('mousemove', onMove)
      surface.removeEventListener('mouseleave', onLeave)
    }
  }, [hostRef, axisW])

  const handleClick = (e: ReactMouseEvent): void => {
    e.preventDefault()
    e.stopPropagation()
    const chart = chartRef.current
    if (!chart) return
    const scale = chart.priceScale('right')
    const next = !scale.options().autoScale
    scale.setAutoScale(next)
    autoRef.current = next
    setAuto(next)
    onToggle?.()
  }

  const label = auto ? t('chart.autoScaleOn') : t('chart.autoScaleOff')

  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={auto}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={handleClick}
      className={clsx(
        'absolute z-10 flex items-center justify-center rounded-[5px] bg-[#2a2e35] text-[11px] font-semibold leading-none transition-opacity',
        auto
          ? 'text-white ring-1 ring-[var(--c-accent)]'
          : 'text-[#8a93a3]',
        visible ? 'opacity-100' : 'pointer-events-none opacity-0'
      )}
      // V28.2：上移 22px、在价格轴带内水平居中。V28.3：边长 28→24（BTN_SIZE），字号 13→11；
      // 位置/居中/亮灭语义均未改。深色实心底 + 浅字贴近 TradingView。
      style={{ right: Math.max(0, (axisW - BTN_SIZE) / 2), bottom: timeH + 22, width: BTN_SIZE, height: BTN_SIZE }}
    >
      A
    </button>
  )
}
