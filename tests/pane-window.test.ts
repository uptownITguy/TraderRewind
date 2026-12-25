// ============================================================
// TraderRewind — 恒定窗口核心逻辑单元测试
//
// 覆盖十五轮终审 §2.4 建议的 5 类核心场景，防止历轮 P0 回归：
//  1. 前置补载改变 bars[0].time 后 override 正确右移、不弹回最新
//  2. loadOlder 返回空数组时保留原窗口、仅置 hasOlder=false
//  3. loadOlder 拼接后严格升序、保留重叠段、长度 ≤ maxBars、meta.to 一致
//  4. loadNewer 左界不倒退、追上末端后解除跟随锁
//  5. setIndicators 变更后触发最新 slice 回包（configVersion）
// ============================================================

import { describe, expect, it } from 'vitest'
import {
  PANE_BASE_SPAN,
  PANE_MAX_SPAN,
  PANE_PAGE_STEP,
  PANE_VISIBLE_BARS,
  PANE_WARMUP_BARS,
  buildSliceRequestKey,
  followWindow,
  isSliceForCurrentWindow,
  mergeOlderWindow,
  newerWindow,
  olderWindow,
  popupNewerWindow,
  prependShift,
  shiftRangeOnPrepend
} from '../src/shared/utils/pane-window-math'
import type { Bar } from '../src/shared/utils/timeframe'

function makeBars(startTime: number, count: number, stepSec = 1): Bar[] {
  return Array.from({ length: count }, (_, i) => ({
    time: startTime + i * stepSec,
    open: 100 + i,
    high: 101 + i,
    low: 99 + i,
    close: 100 + i,
    volume: 1
  }))
}

function indexAtTime(bars: Bar[], target: number): number {
  let lo = 0
  let hi = bars.length - 1
  let ans = -1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (bars[mid].time <= target) {
      ans = mid
      lo = mid + 1
    } else {
      hi = mid - 1
    }
  }
  return ans
}

describe('窗口常量与跟随模式', () => {
  it('常量与已验收口径一致', () => {
    expect(PANE_VISIBLE_BARS).toBe(2000)
    expect(PANE_WARMUP_BARS).toBe(300)
    expect(PANE_PAGE_STEP).toBe(1000)
    expect(PANE_BASE_SPAN).toBe(2300)
    expect(PANE_MAX_SPAN).toBe(3300)
  })

  it('followWindow 恒定有界，推进超上限时右滑一页', () => {
    expect(followWindow(800)).toEqual({ from: 0, to: 800 })
    expect(followWindow(3000)).toEqual({ from: 700, to: 3000 })
    const r = followWindow(30000)
    expect(r.to - r.from).toBe(PANE_BASE_SPAN)
    expect(r.to).toBe(30000)
  })
})

describe('场景 1：前置补载改变 bars[0].time 后窗口正确平移', () => {
  it('旧首根时间在新数组中的下标即平移量，窗口时间严格不变', () => {
    const oldBars = makeBars(1000 + 3000, 3000)
    const prepended = makeBars(1000, 500)
    const newBars = prepended.concat(oldBars)
    const prevFirstTime = oldBars[0].time
    const override = { from: 200, to: 500 }

    const shift = prependShift(newBars, prevFirstTime)
    const next = shiftRangeOnPrepend(override, shift)

    expect(shift).toBe(500)
    expect(next.from).toBe(700)
    expect(next.to).toBe(1000)
    expect(newBars[next.from].time).toBe(oldBars[override.from].time)
    expect(newBars[next.to - 1].time).toBe(oldBars[override.to - 1].time)
  })

  it('空数组或无效旧首根时间不平移', () => {
    expect(prependShift([], 1000)).toBe(0)
    expect(prependShift(makeBars(1000, 10), 0)).toBe(0)
  })
})

describe('场景 2 & 3：浮窗 loadOlder 拼接、重叠段与触底不白屏', () => {
  it('older 与旧窗口拼接后严格升序、保留重叠段、长度 ≤ maxBars、to 与实际末根一致', () => {
    const prevBars = makeBars(1000 + 2300, 2300)
    const older = makeBars(1000 + 2300 - PANE_PAGE_STEP, PANE_PAGE_STEP)
    const result = mergeOlderWindow(older, prevBars, 3300)

    expect(result.bars.length).toBe(3300)
    expect(result.bars.length).toBeLessThanOrEqual(3300)
    expect(result.bars.every((b, i) => i === 0 || result.bars[i - 1].time < b.time)).toBe(true)
    expect(result.from).toBe(result.bars[0].time)
    expect(result.to).toBe(result.bars[result.bars.length - 1].time)
    expect(result.to).toBe(prevBars[prevBars.length - 1].time)

    // 触发 loadOlder 时视野贴左界 20%，原视野中心必在保留的重叠段内
    for (const oldIdx of [50, 300, 460]) {
      const anchorTime = prevBars[oldIdx].time
      const newIdx = indexAtTime(result.bars, anchorTime)
      expect(result.bars[newIdx]?.time).toBe(anchorTime)
      expect(newIdx - oldIdx).toBe(PANE_PAGE_STEP)
    }
  })

  it('older 为空时保留原数组（触底只置 hasOlder=false，不清空画面）', () => {
    const prevBars = makeBars(1000, 2300)
    // 生产代码在 older.length === 0 时直接返回、不调用 applyWindow，
    // 这里验证等价的 merge 语义：传入空 older 不会缩短/清空原窗口
    const result = mergeOlderWindow([], prevBars, 3300)
    expect(result.bars).toEqual(prevBars)
    expect(result.bars.length).toBe(2300)
    expect(result.from).toBe(prevBars[0].time)
    expect(result.to).toBe(prevBars[prevBars.length - 1].time)
  })

  it('跨超长断档时 older 仍全部早于 cur.from 且拼接无重复', () => {
    const prevBars = makeBars(1000 + 500000, 2300)
    const older = makeBars(1000 + 500000 - PANE_PAGE_STEP, PANE_PAGE_STEP)
    const result = mergeOlderWindow(older, prevBars, 3300)
    expect(result.bars[result.bars.length - 1].time).toBe(prevBars[prevBars.length - 1].time)
    expect(result.bars.length).toBe(3300)
    expect(result.bars[0].time).toBe(older[0].time)
    expect(result.bars.every((b, i) => i === 0 || result.bars[i - 1].time < b.time)).toBe(true)
  })
})

describe('场景 4：左右补删对称、左界不倒退、追上末端解除跟随锁', () => {
  it('主窗/分屏 loadOlder 左补右删、跨度恒定', () => {
    const cur = { from: 27700, to: 30000 }
    let r = cur
    for (let i = 0; i < 10; i++) r = olderWindow(r, 30000)
    expect(r).toEqual({ from: 17700, to: 21000 })
    expect(r.to - r.from).toBeLessThanOrEqual(PANE_MAX_SPAN)
  })

  it('主窗/分屏 loadNewer 右补左删，追上末端返回 null 解除跟随锁', () => {
    const cur = { from: 17700, to: 21000 }
    const next = newerWindow(cur, 30000)
    expect(next).toEqual({ from: 18700, to: 22000 })
    expect(next!.from).toBeGreaterThan(cur.from)
    expect(newerWindow({ from: 27700, to: 30000 }, 30000)).toBeNull()
  })

  it('浮窗 popupNewerWindow 左界只右移不倒退，且步长与 loadOlder 对称', () => {
    const stepSec = 60
    const targetRight = 3500 * stepSec
    const maxSpanSec = 3300 * stepSec
    const cur = { from: 1000 * stepSec, to: 2800 * stepSec }
    const next = popupNewerWindow(cur, targetRight, PANE_PAGE_STEP * stepSec, maxSpanSec)
    expect(next).not.toBeNull()
    expect(next!.from).toBeGreaterThanOrEqual(cur.from)
    expect(next!.to - cur.to).toBeLessThanOrEqual(PANE_PAGE_STEP * stepSec)
    expect(next!.to - next!.from).toBeLessThanOrEqual(maxSpanSec)
    expect(popupNewerWindow({ from: 2000 * stepSec, to: targetRight }, targetRight, PANE_PAGE_STEP * stepSec, maxSpanSec)).toBeNull()
  })
})

describe('场景 5：setIndicators 变更后触发最新 slice 回包', () => {
  it('configVersion 变更产生新 reqKey，窗口变化保持可匹配', () => {
    const base = '1000:3300:3300:'
    const k1 = buildSliceRequestKey(1000, 3300, 3300, '', 1)
    const k2 = buildSliceRequestKey(1000, 3300, 3300, '', 2)
    expect(k1).not.toBe(k2)
    expect(isSliceForCurrentWindow(k2, base)).toBe(true)
    expect(isSliceForCurrentWindow(buildSliceRequestKey(2000, 4300, 3300, '', 2), base)).toBe(false)
  })
})
