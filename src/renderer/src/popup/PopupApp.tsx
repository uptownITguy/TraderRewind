// ============================================================
// TraderRewind — 图表弹窗（独立 OS 窗口，可拖到副屏）
//
// 弹窗是纯客户端（意图中继拓扑）：
//   行情：订阅主窗口推来的回放快照；K 线本体按 datasetId 自己从库取。
//   下单：所有交易动作封装成 OrderIntent 经主进程中继，主窗口执行。
//   格子状态（周期/指标/画线）：本地编辑，回写主窗口持久化。
// ============================================================

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { SecondaryChart } from '../components/chart/SecondaryChart'
import type { PendingOrderView } from '../components/chart/ReplayChart'
import type { Position, ClosedTrade } from '../stores/training-store'
import type { IndicatorInstance } from '@shared/utils/indicators'
import { bufferToBars, type Bar } from '@shared/utils/timeframe'
import type { ReplaySnapshot, OrderIntent } from '@shared/types/multi-window'
import { useTimezoneStore } from '../stores/timezone-store'
import { useLocaleStore } from '../i18n'
import { useChartThemeStore } from '../stores/chart-theme-store'

const params = new URLSearchParams(window.location.search)
const PANE_ID = params.get('pane') || `popup-${Date.now()}`

/** 从主窗口格子状态里读字段（字段结构见 TrainingPane 的 SubChartState） */
function readPaneState(raw: unknown): {
  tf?: string
  follow?: boolean
  overlays?: IndicatorInstance[]
  subPanes?: IndicatorInstance[]
} {
  return (raw ?? {}) as ReturnType<typeof readPaneState>
}

export function PopupApp(): React.JSX.Element {
  const [snapshot, setSnapshot] = useState<ReplaySnapshot | null>(null)
  const [rawBars, setRawBars] = useState<Bar[]>([])
  const [tf, setTf] = useState<string>(params.get('tf') || 'M5')
  const [follow] = useState<boolean>(false)
  const [overlays, setOverlays] = useState<IndicatorInstance[]>([])
  const [subPanes, setSubPanes] = useState<IndicatorInstance[]>([])
  const [toast, setToast] = useState<string | null>(null)

  const initializedRef = useRef(false)
  const snapshotRef = useRef<ReplaySnapshot | null>(null)
  snapshotRef.current = snapshot
  const paneStateRef = useRef({ tf, overlays, subPanes })
  paneStateRef.current = { tf, overlays, subPanes }

  // 主题/时区/语言：与主窗口同一套（设置经 IPC 读，会话时区随快照）
  useEffect(() => {
    void useChartThemeStore.getState().load()
    void useTimezoneStore.getState().load()
    void useLocaleStore.getState().load()
  }, [])

  // 订阅回放快照
  useEffect(() => {
    return window.api.onSyncState((s: ReplaySnapshot) => {
      setSnapshot(s)
      if (s.timezone) useTimezoneStore.getState().useSessionTimezone(s.timezone)
      // 第一次拿到快照：用主窗口保存的格子状态初始化本窗
      if (!initializedRef.current && s.paneStates) {
        initializedRef.current = true
        const init = readPaneState(s.paneStates[PANE_ID])
        if (init.tf) setTf(init.tf)
        if (Array.isArray(init.overlays)) setOverlays(init.overlays)
        if (Array.isArray(init.subPanes)) setSubPanes(init.subPanes)
      }
    })
  }, [])

  // K 线：按会话区间一次性取全量（回放只揭示、不新增数据）
  const dataKey = snapshot?.datasetId ? `${snapshot.datasetId}:${snapshot.fetchStart}:${snapshot.sessionEnd}` : null
  useEffect(() => {
    if (!dataKey || !snapshot?.datasetId) return
    let cancelled = false
    ;(async () => {
      const range: any = await window.api.getCandlesRange(
        snapshot.datasetId!,
        snapshot.fetchStart,
        snapshot.sessionEnd
      )
      if (cancelled) return
      setRawBars(range?.buffer ? bufferToBars(range.buffer as ArrayBuffer, Number(range.count) || 0) : [])
    })().catch(() => {
      if (!cancelled) setRawBars([])
    })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dataKey])

  /** 下单意图：弹窗唯一的交易通道 */
  const submit = useCallback(async (intent: OrderIntent): Promise<boolean> => {
    const result = await window.api.submitOrderIntent(intent)
    if (!result?.ok) {
      setToast(result?.error || '下单失败')
      setTimeout(() => setToast(null), 2500)
      return false
    }
    return true
  }, [])

  /** 格子状态回写主窗口（关闭弹窗后主窗按这个恢复格子） */
  const pushPaneState = useCallback(() => {
    const s = paneStateRef.current
    window.api.pushPaneState(PANE_ID, { tf: s.tf, follow: false, overlays: s.overlays, subPanes: s.subPanes })
  }, [])

  // B/S/Enter/Esc 快捷键（票面流：arm → 拖线 → confirm）
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const target = e.target as HTMLElement | null
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return
      const s = snapshotRef.current
      if (!s?.sessionActive) return
      const key = e.key.toLowerCase()
      if ((key === 'b' || key === 's') && !s.pendingView) {
        if (!s.canTrade) {
          setToast(s.tradeBlockReason || '当前时段不可交易')
          setTimeout(() => setToast(null), 2500)
          return
        }
        void submit({ type: 'pendingArm', side: key === 'b' ? 'buy' : 'sell' })
      } else if (key === 'enter' && s.pendingView) {
        void submit({ type: 'pendingConfirm' })
      } else if (key === 'escape' && s.pendingView) {
        void submit({ type: 'pendingCancel' })
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [submit])

  const pendingView = (snapshot?.pendingView ?? null) as PendingOrderView | null
  const positions = (snapshot?.positions ?? []) as Position[]
  const closedTrades = (snapshot?.closedTrades ?? []) as ClosedTrade[]
  const focusedTrade = (snapshot?.focusedTrade ?? null) as ClosedTrade | null

  const riskPnlLabel = useCallback((p: Position, kind: 'sl' | 'tp'): string => {
    return snapshotRef.current?.positionLabels?.[p.id]?.[kind] ?? ''
  }, [])

  const view = useMemo(() => {
    if (!snapshot) {
      return (
        <div className="flex h-full items-center justify-center text-[12px] text-neutral-500">
          等待主窗口推回放状态…
        </div>
      )
    }
    if (!snapshot.sessionActive) {
      return (
        <div className="flex h-full items-center justify-center text-[12px] text-neutral-500">
          主窗口尚未打开回测会话
        </div>
      )
    }
    if (rawBars.length === 0) {
      return (
        <div className="flex h-full items-center justify-center text-[12px] text-neutral-500">K 线加载中…</div>
      )
    }
    return (
      <SecondaryChart
        rawBars={rawBars}
        revealTime={snapshot.revealTime}
        timeframe={tf}
        digits={snapshot.digits}
        symbol={snapshot.symbol}
        // 弹窗不与主图互相同步视野（各自独立缩放平移）
        mainChart={null}
        mainSeries={null}
        active={true}
        playing={false}
        follow={follow}
        overlays={overlays}
        subPanes={subPanes}
        onIndicatorParams={(_kind, _uid, _key, _value) => {
          /* 指标参数编辑在弹窗 v1 沿用主窗口回写：见 pushPaneState */
        }}
        label={`TraderRewind · ${snapshot.symbol}`}
        trades={closedTrades}
        positions={positions}
        activePositionId={snapshot.activePositionId}
        onSelectPosition={(positionId) => void submit({ type: 'selectPosition', positionId })}
        onSlChange={(positionId, price) => void submit({ type: 'setSl', positionId, price })}
        onTpChange={(positionId, price) => void submit({ type: 'setTp', positionId, price })}
        riskPnlLabel={riskPnlLabel}
        pendingOrder={pendingView}
        onPendingSlChange={(price) => {
          void submit({ type: 'pendingAdjust', sl: price, tp: pendingView?.tp ?? null })
        }}
        onPendingTpChange={(price) => {
          void submit({ type: 'pendingAdjust', sl: pendingView?.sl ?? null, tp: price })
        }}
        onPendingConfirm={() => void submit({ type: 'pendingConfirm' })}
        onPendingCancel={() => void submit({ type: 'pendingCancel' })}
        focusedTrade={focusedTrade}
        focusSeq={snapshot.focusSeq}
        recenterSeq={snapshot.recenterSeq}
        onTimeframeChange={(next) => {
          setTf(next)
          setTimeout(pushPaneState, 0)
        }}
        onToggleFollow={() => {
          /* 弹窗的跟随开关无意义（没有主图实例），保持独立 */
        }}
        onClose={() => void window.api.popupClose(PANE_ID)}
      />
    )
  }, [snapshot, rawBars, tf, follow, overlays, subPanes, pendingView, positions, closedTrades, focusedTrade, riskPnlLabel, submit, pushPaneState])

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-[#0b0b0b] text-neutral-200">
      {view}
      {toast && (
        <div className="pointer-events-none absolute left-1/2 top-3 z-30 -translate-x-1/2">
          <div className="rounded-full border border-red-500/40 bg-black/80 px-3 py-1.5 text-[11.5px] text-neutral-200 shadow-xl">
            {toast}
          </div>
        </div>
      )}
    </div>
  )
}
