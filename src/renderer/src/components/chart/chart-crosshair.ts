// ============================================================
// TraderRewind — 十字线跨图联动（bug15③）
//
// 同一渲染进程内的格子窗：模块级 pub-sub（同窗直连，无 IPC 延迟）；
// 浮窗（独立 BrowserWindow）：经主进程广播（CROSSHAIR_TIME_REPORT / _BROADCAST）。
// source 是各图表实例的随机 id，广播回声按它过滤。
//
// 语义：十字线模式下鼠标悬停 → 广播「悬停时刻 + 发起方周期宽度」；其余图表把
// [时刻, 时刻+周期宽度) 区间内的所有 K 线用「半透明竖带」标出（大周期悬停时
// 小周期自动覆盖整段多根，小周期悬停时大周期只覆盖一根）。
// ============================================================

import type { IChartApi, UTCTimestamp } from 'lightweight-charts'

export type CrosshairListener = (time: number | null, source: string, spanSeconds: number) => void

const listeners = new Set<CrosshairListener>()
let ipcInstalled = false
let seq = 0
/**
 * 二轮复核后实测修复：主窗与浮窗是两个独立 renderer 进程，各自 seq 从 0 开始，
 * 会出现主窗格子1和浮窗格子1都是 'x1' 的冲突——接收方把它误判成自己的回声而过滤，
 * 导致该显示的竖带不显示、不该显示的却留下。用进程级随机前缀隔离。
 */
const PROCESS_ID = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`

/** 每个图表实例一个全局唯一 source id（防回声、跨进程不冲突） */
export function nextCrosshairSource(): string {
  seq += 1
  return `${PROCESS_ID}-x${seq}`
}

function installIpcBridge(): void {
  if (ipcInstalled) return
  ipcInstalled = true
  // 旧 preload（未重启 dev）可能没有这两个方法：存在才装桥，绝不抛错
  if (window.api.onCrosshairTimeBroadcast) {
    window.api.onCrosshairTimeBroadcast((time: number | null, source: string, span: number) => {
      listeners.forEach((fn) => fn(time, source, span))
    })
  }
}

/** 二轮复核 D：同一 (time, span, source) 的重复广播去重（同一根K线内垂直移动鼠标） */
let lastPublishKey: string | null = null

export function publishCrosshair(
  time: number | null,
  source: string,
  spanSeconds: number
): void {
  // 复核建议 key 只用 time|span，但 source 是图表实例 id：两个不同图表悬停在同一根
  // K 线时，第二个会被误去重吞掉。带上 source 既能去重"同图同根垂直移动"，又不误吞跨图广播。
  const key = `${time ?? ''}|${spanSeconds}|${source}`
  if (key === lastPublishKey) return
  lastPublishKey = key
  listeners.forEach((fn) => fn(time, source, spanSeconds))
  // 同窗听众已直接收到；这里再走 IPC 给别的窗（主进程转发给除发起窗外的所有窗）
  window.api.reportCrosshairTime?.(time, source, spanSeconds)
}

export function subscribeCrosshair(fn: CrosshairListener): () => void {
  installIpcBridge()
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}

/**
 * 在 overlay canvas 上画「另一窗悬停时间段」的高亮竖带：
 * [time, time + spanSeconds) 区间内的所有 K 线整体覆盖一条半透明 accent
 * 竖带（拍板样式），高度由调用方给（K 线 pane 全高）。
 * spanSeconds ≤ 本窗单根周期时自然退化为单根竖带。
 */
export function drawCrosshairBand(
  ctx: CanvasRenderingContext2D,
  times: { time: number }[],
  time: number,
  spanSeconds: number,
  chart: IChartApi,
  top: number,
  height: number,
  color: string
): void {
  const n = times.length
  if (n === 0 || spanSeconds <= 0) return
  const hi = time + spanSeconds
  if (time < times[0].time || time > times[n - 1].time) return
  // 区间起点：第一个 time ≥ 悬停时刻的 bar
  let start = 0
  let end = n - 1
  while (start < end) {
    const mid = (start + end) >> 1
    if (times[mid].time >= time) end = mid
    else start = mid + 1
  }
  const firstIdx = times[start].time >= time ? start : -1
  if (firstIdx < 0) return
  // 区间终点：最后一个 time < 悬停时刻+周期的 bar
  let lo2 = firstIdx
  let hi2 = n - 1
  while (lo2 < hi2) {
    const mid = (lo2 + hi2 + 1) >> 1
    if (times[mid].time < hi) lo2 = mid
    else hi2 = mid - 1
  }
  const lastIdx = times[lo2].time < hi ? lo2 : firstIdx
  const x1 = chart.timeScale().timeToCoordinate(times[firstIdx].time as UTCTimestamp)
  const x2 = chart.timeScale().timeToCoordinate(times[lastIdx].time as UTCTimestamp)
  if (x1 == null || !Number.isFinite(x1 as number)) return
  const w = Math.max(2, chart.timeScale().options().barSpacing)
  const left = (x1 as number) - w / 2
  const width =
    x2 != null && Number.isFinite(x2 as number)
      ? (x2 as number) - (x1 as number) + w
      : w
  ctx.save()
  ctx.globalAlpha = 0.18
  ctx.fillStyle = color
  ctx.fillRect(left, top, Math.max(w, width), height)
  ctx.restore()
}

/** 主题 accent 色（canvas 不能直接用 CSS 变量，画的时候现场取） */
export function accentColorOf(el: HTMLElement | null): string {
  try {
    const v = el ? getComputedStyle(el).getPropertyValue('--c-accent').trim() : ''
    return v || '#7c5cff'
  } catch {
    return '#7c5cff'
  }
}
