// ============================================================
// TraderRewind — 图表弹窗（独立 OS 窗口，可拖到副屏）
//
// 弹窗是纯客户端（意图中继拓扑）：
//   行情：订阅主窗口推来的回放快照；K 线本体按 datasetId 自己从库取。
//   下单：所有交易动作封装成 OrderIntent 经主进程中继，主窗口执行。
//   格子状态（周期/指标/画线）：本地编辑，回写主窗口持久化。
// ============================================================

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { GripHorizontal, Play, Pause, SkipBack, SkipForward } from 'lucide-react'
import { SecondaryChart } from '../components/chart/SecondaryChart'
import { usePopupDataWindow } from './use-popup-data-window'
import { FavoriteToolsBar } from '../components/chart/favorite-tools'
import type { PendingOrderView } from '../components/chart/ReplayChart'
import type { Position, ClosedTrade } from '../stores/training-store'
import {
  applyIndicatorOp,
  type IndicatorId,
  type IndicatorInstance,
  type IndicatorKind,
  type IndicatorOp
} from '@shared/utils/indicators'
import {
  BASE_TIMEFRAMES,
  timeframeSeconds,
  type Bar
} from '@shared/utils/timeframe'
import { CLOSE_ALL_PRESS_MS } from '@shared/constants/trading'
import { MAX_TRADE_TAGS } from '../stores/training-store'
import { NoteModal, type NoteModalHandle, type NoteModalPayload } from '../components/common/NoteModal'
import type {
  ReplaySnapshot,
  OrderIntent,
  ReplayCommand,
  OrderResult,
  DrawingPatch,
  PaneState
} from '@shared/types/multi-window'
import {
  clearPaneDrawings,
  mergeSharedDisplay,
  ownersFromPatch,
  reconcileDrawingChange,
  seedPrivateMeta,
  splitByScope,
  type DrawingMetaMap,
  type DrawingOwners
} from '@shared/utils/drawing-scope'
import type { DrawingKind } from 'lightweight-charts-drawing'
import type { ToolKind } from '../components/chart/drawing-toolbar-groups'
import type { SavedDrawing } from '../stores/training-store'
import { useTimezoneStore } from '../stores/timezone-store'
import { useLocaleStore, useT } from '../i18n'
import { applyUiScheme, syncNativeTheme, useChartThemeStore } from '../stores/chart-theme-store'
import { normalizeTheme } from '@shared/types/chart-theme'
import { GroupedDrawingToolbar } from '../components/chart/GroupedDrawingToolbar'
import { IndicatorMenuButton } from '../components/chart/IndicatorMenuButton'
import { useDisplayScale } from '../hooks/useDisplayScale'
import clsx from 'clsx'

const params = new URLSearchParams(window.location.search)
const PANE_ID = params.get('pane') || `popup-${Date.now()}`

/** 从主窗口格子状态里读字段（字段结构见 TrainingPane 的 SubChartState） */
function readPaneState(raw: unknown): {
  tf?: string
  follow?: boolean
  overlays?: IndicatorInstance[]
  subPanes?: IndicatorInstance[]
  /** 本窗显示列表（共享 + 私有）；历史线默认私有 */
  drawings?: SavedDrawing[]
  drawingMeta?: PaneState['drawingMeta']
} {
  return (raw ?? {}) as ReturnType<typeof readPaneState>
}

export function PopupApp(): React.JSX.Element {
  const { t } = useT()
  const [snapshot, setSnapshot] = useState<ReplaySnapshot | null>(null)
  const [tf, setTf] = useState<string>(params.get('tf') || 'M5')
  // A 方案：K 线数据窗口化——浮窗只加载末端恒定窗口，回看靠 loadOlder 翻页补数据
  // showToastRef 转发提示函数（showToast 定义在组件中部，hook 需提前调用）
  const showToastRef = useRef<(msg: string) => void>(() => undefined)
  /** R5：视野是否贴最新端；false=用户回看中，hook 暂停窗口跟随右滑 */
  const [atLiveEdge, setAtLiveEdge] = useState(true)
  const {
    windowRawBars: rawBars,
    meta: dataWindowMeta,
    loadOlder,
    loadNewer,
    jumpToTime,
    jumpToLatest
  } = usePopupDataWindow({
    sessionId: snapshot?.sessionId ?? null,
    datasetId: snapshot?.datasetId ?? null,
    timeframe: tf,
    revealTime: snapshot?.revealTime ?? 0,
    barsLast: snapshot?.barsLast ?? 0,
    // 数据集起点：跨周末/节假日缺口时用它判"到头"，不靠 bars[0].time > from+2 推测（会误报）
    firstTime: snapshot?.barsFirst ?? 0,
    atLiveEdge,
    onDataStart: () => showToastRef.current(t('popup.dataStartReached'))
  })
  // 跟随状态与分屏一致：默认跟随（分屏格子默认就是 true），弹出后从格子状态继承。
  // 浮窗没有主图实例可跟，这个开关在浮窗里落地为「跟随最新 K 线」。
  const [follow, setFollow] = useState<boolean>(true)
  const [overlays, setOverlays] = useState<IndicatorInstance[]>([])
  const [subPanes, setSubPanes] = useState<IndicatorInstance[]>([])
  const [toast, setToast] = useState<string | null>(null)
  // F8：弹窗画线本地副本 + 版本号 + 同步开关 + 当前工具
  const [drawings, setDrawings] = useState<SavedDrawing[]>([])
  const [drawingsVersion, setDrawingsVersion] = useState(0)
  const [drawingSync, setDrawingSync] = useState(false)
  const [tool, setTool] = useState<ToolKind>('crosshair')
  // bug16：锁定绘图（快照下发；浮窗点击经 IPC 上报主窗，真源在主窗 store）
  const [locked, setLocked] = useState(false)
  // 全部隐藏绘图（快照下发；浮窗点击经 IPC 上报主窗，真源在主窗 store）
  const [hidden, setHidden] = useState(false)
  // bug17：浮窗收藏条形态——null = 吸附在顶栏（横排）；{x,y} = 浮动在图表区（可拖动/拖回）
  // bug17②：detached 位置不再持久化——每次弹出浮窗收藏条默认吸附顶栏，
  // 拖出仅本会话有效（旧持久化会让顶栏收藏条「消失」在残留坐标上）
  const [favDetached, setFavDetached] = useState<{ x: number; y: number } | null>(null)
  const rootRef = useRef<HTMLDivElement | null>(null)
  const favAttachedRef = useRef<HTMLDivElement | null>(null)
  const favDetachedRef = useRef<{ x: number; y: number } | null>(favDetached)
  favDetachedRef.current = favDetached
  const favDragRef = useRef<{ offX: number; offY: number } | null>(null)
  /** 溢出自动浮动只提醒一次；用户拖回顶栏后不再自动弹出，直到收藏项变化 */
  const favAutoSuppressRef = useRef(false)

  /** 从顶栏拖出：pointerdown 即转 detached（面板顶=把手位置），后续 pointermove 跟手 */
  const startFavDrag = useCallback(
    (e: React.PointerEvent): void => {
      e.preventDefault()
      e.stopPropagation()
      const host = rootRef.current
      if (!host) return
      const handle = e.currentTarget as HTMLElement
      const panel = handle.closest('[data-fav-panel]') as HTMLElement | null
      const hr = host.getBoundingClientRect()
      const pr = (panel ?? handle).getBoundingClientRect()
      favDragRef.current = { offX: e.clientX - pr.left, offY: e.clientY - pr.top }
      setFavDetached({ x: pr.left - hr.left, y: pr.top - hr.top })
      const onMove = (ev: PointerEvent): void => {
        const drag = favDragRef.current
        const h2 = rootRef.current
        if (!drag || !h2) return
        const h = h2.getBoundingClientRect()
        const y = ev.clientY - h.top - drag.offY
        if (y < 26) {
          // 拖回顶栏：吸附（并抑制溢出自动弹出，直到收藏项变化）
          favAutoSuppressRef.current = true
          setFavDetached(null)
          return
        }
        const x = ev.clientX - h.left - drag.offX
        const nx = Math.max(0, Math.min(x, h.width - 220))
        const ny = Math.max(26, Math.min(y, h.height - 40))
        setFavDetached({ x: nx, y: ny })
      }
      const onUp = (): void => {
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
        // bug17②：不持久化——拖出仅本会话有效，重开浮窗回顶栏
      }
      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
    },
    []
  )

  // 溢出检测：吸附态下收藏条放不下 → 自动浮到图表区右上（用户拖回后不再自动，直到收藏项变化）
  useEffect(() => {
    if (favDetached) return
    const el = favAttachedRef.current
    if (!el) return
    const check = (): void => {
      if (favAutoSuppressRef.current) return
      if (el.scrollWidth > el.clientWidth + 2) {
        const hr = rootRef.current?.getBoundingClientRect()
        setFavDetached({ x: Math.max(0, (hr?.width ?? 420) - 250), y: 44 })
      }
    }
    check()
    const ro = new ResizeObserver(check)
    ro.observe(el)
    return () => ro.disconnect()
  }, [favDetached])
  // 焦点窗高亮 + 参与同步的窗口数（来自主进程广播）
  const [isFocusedPane, setIsFocusedPane] = useState(false)
  const [syncWindowCount, setSyncWindowCount] = useState(1)
  /** 同步提示要避开左侧工具栏；宽度与工具栏同公式按 scale 推导 */
  const scale = useDisplayScale()
  const toolbarW =
    Math.round(32 * scale) + 2 * Math.round(10 * scale) + 2 * Math.max(1, Math.round(scale))

  const initializedRef = useRef(false)
  const snapshotRef = useRef<ReplaySnapshot | null>(null)
  snapshotRef.current = snapshot
  /** bug7 B3：浮窗显示列表的即时值 + 旁挂归属表（与主窗/副窗同构） */
  const drawingsRef = useRef<SavedDrawing[]>(drawings)
  drawingsRef.current = drawings
  const drawingMetaRef = useRef<DrawingMetaMap>(new Map())
  const paneStateRef = useRef({ tf, follow, overlays, subPanes, drawings, drawingSync })
  paneStateRef.current = { tf, follow, overlays, subPanes, drawings, drawingSync }
  /** 跟随状态即时值：快照首帧继承与按钮切换都会写它，供 toggle 读最新态 */
  const followRef = useRef(follow)
  followRef.current = follow
  /** 上一帧的同步开关：false→true 时无论版本是否变化都要拉一次共享池 */
  const prevSyncRef = useRef(false)
  /** 工具武装态：主窗快照是权威，浮窗点工具时先乐观更新并上报 */
  const toolRef = useRef<ToolKind>(tool)
  toolRef.current = tool
  /** 已上报但还没在主窗快照里回显的工具，回显前不被旧快照覆盖 */
  const toolIntentRef = useRef<{ value: ToolKind; at: number } | null>(null)

  /** V25：浮窗本地归位序号（不读主窗快照，Space 只动本窗） */
  const [popupRecenterSeq, setPopupRecenterSeq] = useState(0)
  /** V25：备注框草稿的本地镜像；真源在主窗，seq 用来压住 150ms 回声 */
  const noteDraftRef = useRef<{
    side: 'buy' | 'sell'
    note: string
    tags: string[]
    seq: number
  } | null>(null)
  const [noteDraft, setNoteDraft] = useState<{
    side: 'buy' | 'sell'
    note: string
    tags: string[]
    seq: number
  } | null>(null)
  const noteModalRef = useRef<NoteModalHandle>(null)
  const lastCPressRef = useRef(0)

  /** 浮窗点工具 / 落笔结束：本地先更新，同时上报主窗，由快照同步到其它窗 */
  const setToolGlobal = useCallback((next: ToolKind): void => {
    toolRef.current = next
    setTool(next)
    toolIntentRef.current = { value: next, at: performance.now() }
    window.api.reportDrawingTool(next)
  }, [])
  /**
   * 画线版本的权威副本。
   * 订阅回调和首帧拉全量都读它，避免把 drawingsVersion 放进 effect 依赖：
   * 版本一推进就退订重订，重订之间的补丁会丢。
   */
  const drawingsVersionRef = useRef(0)

  /** bug16：浮窗点锁定按钮——本地乐观切换 + 上报主窗（快照回显对齐） */
  const toggleDrawingsLock = useCallback((): void => {
    const next = !locked
    setLocked(next)
    window.api.reportDrawingsLocked(next)
    if (next) setToolGlobal('crosshair')
  }, [locked, setToolGlobal])

  /** 浮窗点「全部隐藏」按钮——本地乐观切换 + 上报主窗（快照回显对齐） */
  const toggleDrawingsHidden = useCallback((): void => {
    const next = !hidden
    setHidden(next)
    window.api.reportDrawingsHidden(next)
  }, [hidden])


  // 主题/时区/语言：与主窗口同一套（设置经 IPC 读，会话时区随快照）
  useEffect(() => {
    void useChartThemeStore.getState().load()
    void useTimezoneStore.getState().load()
    void useLocaleStore.getState().load()

    // T3/T4：订阅主窗写盘成功后的即时广播——K 线色 + 本窗 UI 配色 + 原生标题栏一起切。
    // 首帧 load() 保留（覆盖订阅建立前就切了主题的情况）；浮窗只应用不广播，避免回环。
    const off = window.api.onChartThemeBroadcast((raw: unknown) => {
      const next = normalizeTheme(raw)
      useChartThemeStore.setState({ theme: next })
      applyUiScheme(next)
      syncNativeTheme()
    })
    return off
  }, [])

  /**
   * 焦点上报：浮窗 mount 即上报一次（首笔画线前必须让主进程认得广播源），
   * window focus 再兜底。同时订阅主进程广播，做焦点高亮 + 同步窗数提示。
   */
  useEffect(() => {
    window.api.reportFocus(PANE_ID)
    const onFocus = (): void => window.api.reportFocus(PANE_ID)
    window.addEventListener('focus', onFocus)
    const off = window.api.onFocusPane((state: { focusedPaneId: string | null; windowCount: number }) => {
      setIsFocusedPane(state.focusedPaneId === PANE_ID)
      setSyncWindowCount(state.windowCount)
    })
    return () => {
      window.removeEventListener('focus', onFocus)
      off()
    }
  }, [])

  /**
   * F5：首帧唯一可靠路径 = renderer mount 后「先订阅、再主动拉取」。
   * did-finish-load 时 React 未 mount，主进程直发同样丢消息（B4），故不依赖推送。
   */
  useEffect(() => {
    const applySnapshot = (s: ReplaySnapshot | null): void => {
      if (!s) return
      setSnapshot(s)
      // V25：备注草稿以主窗为真源；本地 seq 更大说明是刚敲的内容，不被回声顶掉
      const incoming = s.noteModalOpen ? s.noteDraft : null
      if (!incoming) {
        if (noteDraftRef.current) {
          noteDraftRef.current = null
          setNoteDraft(null)
        }
      } else if (!noteDraftRef.current || incoming.seq > noteDraftRef.current.seq) {
        const copy = { ...incoming, tags: [...incoming.tags] }
        noteDraftRef.current = copy
        setNoteDraft(copy)
      }
      if (s.timezone) useTimezoneStore.getState().useSessionTimezone(s.timezone)
      // 第一次拿到快照：用主窗口保存的格子状态初始化本窗
      if (!initializedRef.current && s.paneStates) {
        initializedRef.current = true
        const init = readPaneState(s.paneStates[PANE_ID])
        if (init.tf) setTf(init.tf)
        // 与分屏保持一致：格子存了跟随状态就继承，没存过沿用默认 true（跟随）
        if (typeof init.follow === 'boolean') {
          followRef.current = init.follow
          setFollow(init.follow)
        }
        if (Array.isArray(init.overlays)) setOverlays(init.overlays)
        if (Array.isArray(init.subPanes)) setSubPanes(init.subPanes)
        // bug7 B3：恢复本窗显示列表。归属随回写一起恢复；没有归属记录的历史线一律 private。
        // 即使此刻同步开着也要恢复私有线——共享池随后由 getDrawings 合并进来，不再全量覆盖。
        if (Array.isArray(init.drawings)) {
          const list = init.drawings as SavedDrawing[]
          if (init.drawingMeta && typeof init.drawingMeta === 'object') {
            const meta: DrawingMetaMap = new Map()
            for (const [id, m] of Object.entries(init.drawingMeta)) {
              if (m && (m.scope === 'shared' || m.scope === 'private') && typeof m.ownerPaneId === 'string') {
                meta.set(id, { scope: m.scope, ownerPaneId: m.ownerPaneId })
              }
            }
            drawingMetaRef.current = meta
          } else {
            drawingMetaRef.current = seedPrivateMeta(list, PANE_ID)
          }
          drawingsRef.current = list
          setDrawings(list)
        }
      }
      // F8：同步开关来自快照；开启且本地版本落后时拉全量画线
      const syncJustOn = !!s.drawingSync && !prevSyncRef.current
      prevSyncRef.current = !!s.drawingSync
      setDrawingSync(!!s.drawingSync)
      // 画线工具：主窗快照是权威；自己刚上报还没回显的那一笔先不覆盖
      const snapTool = (s.drawingTool ?? null) as ToolKind | null
      // bug16：锁定绘图快照回显（真源在主窗 store）
      setLocked(!!s.drawingsLocked)
      // 全部隐藏绘图快照回显（真源在主窗 store）
      setHidden(!!s.drawingsHidden)
      const pending = toolIntentRef.current
      // 主窗没响应（例如正在关闭）时也不能一直挡着后续快照
      if (pending && performance.now() - pending.at > 1000) toolIntentRef.current = null
      if (!toolIntentRef.current) {
        if (toolRef.current !== snapTool) {
          toolRef.current = snapTool
          setTool(snapTool)
        }
      } else if (snapTool === toolIntentRef.current.value) {
        toolIntentRef.current = null
      }
      if (s.drawingSync && (syncJustOn || s.drawingsVersion > drawingsVersionRef.current)) {
        void window.api
          .getDrawings()
          .then((p: { drawings?: unknown[]; version?: number; owners?: Record<string, string> }) => {
            if (!p || !Array.isArray(p.drawings)) return
            // 拉取期间可能又有新补丁进来：正常只接受更新的版本；
            // 开关刚打开时版本可能相同，仍放行这一次以对齐共享池。
            if (
              typeof p.version !== 'number' ||
              p.version < drawingsVersionRef.current ||
              (p.version === drawingsVersionRef.current && !syncJustOn)
            ) return
            // B3：只替换 shared 部分，本窗私有线原样保留（bug5 D4 全量覆盖已废弃）
            const priv = splitByScope(drawingsRef.current, drawingMetaRef.current).private
            const display = mergeSharedDisplay(
              p.drawings as SavedDrawing[],
              priv,
              drawingMetaRef.current,
              ownersFromPatch(p.owners)
            )
            drawingsRef.current = display
            setDrawings(display)
            drawingsVersionRef.current = p.version
            setDrawingsVersion(p.version)
          })
      }
    }

    // 先注册订阅，再拉取，避免拉取回调与广播回调交错导致重复初始化
    const off = window.api.onSyncState((s: ReplaySnapshot) => applySnapshot(s))
    void window.api.getSyncState().then((s: ReplaySnapshot | null) => applySnapshot(s))
    return off
  }, [])

  /**
   * F8：订阅画线补丁（事件式增量，不进 150ms 高频快照）。
   * 来源是自己发出的补丁忽略，防 A→主→B→A 回环；双轨模型下共享池始终存在，
   * 同步关时也接收共享池重组（例如按焦点窗清空），只替换 shared 部分。
   *
   * 版本比较读 ref、effect 保持 []：每收到一笔就退订重订会丢窗口期的补丁。
   */
  useEffect(() => {
    return window.api.onDrawingsPatch((patch: DrawingPatch) => {
      if (!patch || patch.sourcePaneId === PANE_ID) return
      if (patch.version <= drawingsVersionRef.current) return
      const owners = ownersFromPatch(patch.op === 'replace' ? patch.owners : undefined)
      let shared: SavedDrawing[]
      if (patch.op === 'replace') shared = patch.drawings as SavedDrawing[]
      else if (patch.op === 'clear') shared = []
      else {
        const prevShared = splitByScope(drawingsRef.current, drawingMetaRef.current).shared
        if (patch.op === 'add' || patch.op === 'update') {
          const d = patch.drawing as SavedDrawing
          const idx = prevShared.findIndex((x) => x.id === d.id)
          shared = idx >= 0 ? [...prevShared.slice(0, idx), d, ...prevShared.slice(idx + 1)] : [...prevShared, d]
        } else if (patch.op === 'remove') {
          shared = prevShared.filter((x) => x.id !== patch.id)
        } else return
      }
      const priv = splitByScope(drawingsRef.current, drawingMetaRef.current).private
      const display = mergeSharedDisplay(shared, priv, drawingMetaRef.current, owners)
      drawingsRef.current = display
      setDrawings(display)
      drawingsVersionRef.current = patch.version
      setDrawingsVersion(patch.version)
    })
  }, [])

  /** 本窗画线变化 → 只发布 shared 子集；版本交主进程分配，用回执追平本地 */
  const publishDrawings = useCallback((nextShared: SavedDrawing[], owners?: DrawingOwners): void => {
    const payloadOwners: DrawingOwners =
      owners ?? Object.fromEntries(nextShared.map((d) => [String(d.id), PANE_ID]))
    void window.api
      .publishDrawingsPatch({
        op: 'replace',
        drawings: nextShared,
        version: 0,
        sourcePaneId: PANE_ID,
        owners: payloadOwners
      })
      .then((r: { ok?: boolean; version?: number }) => {
        if (r?.ok && typeof r.version === 'number') {
          if (r.version > drawingsVersionRef.current) {
            drawingsVersionRef.current = r.version
            setDrawingsVersion(r.version)
          }
          return
        }
        // 发布失败：回拉权威缓存的共享部分，与本窗私有线重新合并
        void window.api
          .getDrawings()
          .then((p: { drawings?: unknown[]; version?: number; owners?: Record<string, string> }) => {
            if (!p || !Array.isArray(p.drawings)) return
            if (typeof p.version === 'number' && p.version < drawingsVersionRef.current) return
            const display = mergeSharedDisplay(
              p.drawings as SavedDrawing[],
              splitByScope(drawingsRef.current, drawingMetaRef.current).private,
              drawingMetaRef.current,
              ownersFromPatch(p.owners)
            )
            drawingsRef.current = display
            setDrawings(display)
            if (typeof p.version === 'number' && p.version > drawingsVersionRef.current) {
              drawingsVersionRef.current = p.version
              setDrawingsVersion(p.version)
            }
          })
      })
  }, [])

  // K 线取数已迁到 usePopupDataWindow（见组件顶部）：只加载数据末端恒定窗口，
  // 回看接近左界时 loadOlder 翻页补数据，避免全量灌入导致 LWC 缩放重绘卡顿。

  /**
   * 浮窗点链环：请求主窗切换同步（开关真源仍在主窗）。
   * bug7 B3 废弃 bug5 D4：不再随请求带画线快照——开关不回溯改变已有线归属。
   * 不做乐观更新——150ms 快照会把主窗结果带回来，图标状态以快照为准。
   */
  const requestSyncToggle = useCallback((): void => {
    void window.api
      .requestSyncToggle({ paneId: PANE_ID })
      .then((r: { ok?: boolean }) => {
        if (!r?.ok) {
          setToast('切换画线同步失败')
          setTimeout(() => setToast(null), 2500)
        }
      })
  }, [])

  /** 下单意图：弹窗唯一的交易通道 */
  const showToast = useCallback((msg: string): void => {
    setToast(msg)
    setTimeout(() => setToast(null), 2500)
  }, [])
  // 供窗口化 hook 在数据到头时弹提示（hook 在组件顶部调用，晚定义的 showToast 用 ref 转发）
  showToastRef.current = showToast

  const submit = useCallback(
    async (intent: OrderIntent): Promise<boolean> => {
      const result = (await window.api.submitOrderIntent(intent)) as OrderResult
      if (!result?.ok) {
        showToast(result?.error || '下单失败')
        return false
      }
      return true
    },
    [showToast]
  )

  /** V25：回放指令统一通道；执行端在主窗，浮窗不直接改 store */
  const sendReplay = useCallback(
    async (cmd: ReplayCommand): Promise<void> => {
      const result = (await window.api.submitReplayCommand(cmd)) as OrderResult
      if (!result?.ok) showToast(result?.error || '操作失败')
    },
    [showToast]
  )

  /** V25：本地草稿 + 回写主窗；回执的 noteSeq 追平本地序号 */
  const changeNote = useCallback(
    (payload: NoteModalPayload): void => {
      const prev = noteDraftRef.current
      if (!prev) return
      const seq = prev.seq + 1
      const next = { ...prev, note: payload.note, tags: [...payload.tags], seq }
      noteDraftRef.current = next
      setNoteDraft(next)
      void window.api
        .submitOrderIntent({ type: 'noteDraftChange', note: payload.note, tags: payload.tags })
        .then((result: OrderResult) => {
          if (typeof result?.noteSeq === 'number' && result.noteSeq > seq) {
            const cur = noteDraftRef.current
            if (cur) {
              const fixed = { ...cur, seq: result.noteSeq }
              noteDraftRef.current = fixed
              setNoteDraft(fixed)
            }
          }
        })
    },
    []
  )

  const closeNote = useCallback((): void => {
    noteDraftRef.current = null
    setNoteDraft(null)
    void submit({ type: 'closeNoteModal' })
  }, [submit])

  const submitNote = useCallback(
    (withNote: boolean, payload: NoteModalPayload): void => {
      void submit({
        type: 'noteSubmit',
        note: payload.note,
        tags: payload.tags,
        withNote
      }).then((ok) => {
        if (ok) {
          noteDraftRef.current = null
          setNoteDraft(null)
        }
      })
    },
    [submit]
  )

  /**
   * 格子状态回写主窗口（关闭弹窗后主窗按这个恢复格子）。
   * drawingsOverride 供画线变化时用：setDrawings 后 ref 还是上一帧，不能靠 ref 读新值。
   * B3：显示列表与旁挂归属一起回写；归属只在同会话内有效，跨会话恢复一律 private。
   */
  const pushPaneState = useCallback((drawingsOverride?: SavedDrawing[]) => {
    const s = paneStateRef.current
    const display = drawingsOverride ?? drawingsRef.current
    window.api.pushPaneState(PANE_ID, {
      tf: s.tf,
      // 回写真实跟随状态（与分屏格子同源），关掉浮窗后主窗按这个恢复
      follow: s.follow,
      overlays: s.overlays,
      subPanes: s.subPanes,
      drawings: display,
      drawingMeta: Object.fromEntries(drawingMetaRef.current)
    })
  }, [])

  /**
   * 本窗指标增删改：与主图/分屏副窗共用 applyIndicatorOp，只传本窗自己的 list。
   * 上限校验在同函数里（ok:false 时不改动）；同步返回 ok 供主窗回执。
   * 用 paneStateRef 读最新 list（它在每次渲染时同步更新），不依赖 setState
   * updater 的执行时机——否则回执可能在 updater 跑之前就发出、永远拿到 true。
   */
  const runIndicatorOp = useCallback(
    (kind: 'overlay' | 'sub', cmd: IndicatorOp): boolean => {
      const s = paneStateRef.current
      const r = applyIndicatorOp(kind === 'overlay' ? s.overlays : s.subPanes, cmd, kind)
      if (!r.ok) return false
      if (kind === 'overlay') setOverlays(r.list)
      else setSubPanes(r.list)
      // 等本次 state 提交、paneStateRef 更新后再回写主窗
      setTimeout(pushPaneState, 0)
      return true
    },
    [pushPaneState]
  )

  /** 浮窗本地指标菜单的添加入口：把 (kind,id) 包成 applyIndicatorOp 的 add 命令 */
  const onAddLocalIndicator = useCallback(
    (kind: IndicatorKind, id: IndicatorId): boolean => runIndicatorOp(kind, { op: 'add', id }),
    [runIndicatorOp]
  )

  /** 接收主窗口转来的指标操作：按 paneId 单投，只改本窗，不广播到其他窗 */
  useEffect(() => {
    return window.api.onIndicatorCommand(
      (id: number, payload: { kind: 'overlay' | 'sub'; cmd: IndicatorOp }) => {
        if (!payload || (payload.kind !== 'overlay' && payload.kind !== 'sub')) {
          window.api.replyIndicatorCommand(id, { ok: false })
          return
        }
        const ok = runIndicatorOp(payload.kind, payload.cmd)
        window.api.replyIndicatorCommand(id, { ok })
      }
    )
  }, [runIndicatorOp])

  /** 浮窗图例的 5 个操作：本地执行同一算法 + 回写，与主窗/副窗语义一致 */
  const onIndicatorParams = useCallback(
    (kind: 'overlay' | 'sub', uid: string, key: string, value: number) =>
      runIndicatorOp(kind, { op: 'params', uid, key, value }),
    [runIndicatorOp]
  )
  const onIndicatorColor = useCallback(
    (kind: 'overlay' | 'sub', uid: string, slot: string, color: string) =>
      runIndicatorOp(kind, { op: 'color', uid, slot, color }),
    [runIndicatorOp]
  )
  const onIndicatorReset = useCallback(
    (kind: 'overlay' | 'sub', uid: string) => runIndicatorOp(kind, { op: 'reset', uid }),
    [runIndicatorOp]
  )
  const onIndicatorRemove = useCallback(
    (kind: 'overlay' | 'sub', uid: string) => runIndicatorOp(kind, { op: 'remove', uid }),
    [runIndicatorOp]
  )
  const onIndicatorHidden = useCallback(
    (kind: 'overlay' | 'sub', uid: string, hidden: boolean) =>
      runIndicatorOp(kind, { op: 'hidden', uid, hidden }),
    [runIndicatorOp]
  )

  /**
   * B4：浮窗清空——只删本窗私有线 + 本窗画出的共享线，
   * 其他窗画的共享线保留并通过 replace 广播重组（清空是主动操作，不受同步开关限制）。
   */
  const clearFocusedDrawings = useCallback((): void => {
    const kept = clearPaneDrawings(drawingsRef.current, drawingMetaRef.current, PANE_ID)
    drawingsRef.current = kept
    setDrawings(kept)
    pushPaneState(kept)
    const { shared, owners } = splitByScope(kept, drawingMetaRef.current)
    publishDrawings(shared, owners)
  }, [publishDrawings, pushPaneState])

  /** 接收主窗转来的清空请求（焦点在本浮窗时，主窗工具栏点删除会转发到这里） */
  useEffect(() => {
    return window.api.onPopupClear(() => clearFocusedDrawings())
  }, [clearFocusedDrawings])

  /** 浮窗抬头「跟随 / 独立」：切本窗状态并回写主窗格子，与分屏同一套语义 */
  const toggleFollow = useCallback((): void => {
    const next = !followRef.current
    followRef.current = next
    setFollow(next)
    window.api.pushPaneState(PANE_ID, {
      tf: paneStateRef.current.tf,
      follow: next,
      overlays: paneStateRef.current.overlays,
      subPanes: paneStateRef.current.subPanes,
      drawings: drawingsRef.current,
      drawingMeta: Object.fromEntries(drawingMetaRef.current)
    })
  }, [])

  /**
   * V25：浮窗键位逐键向主窗看齐。
   * 优先级：输入框 → 备注框 → 待确认票面 → 全局回放/交易/视图键。
   */
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const target = e.target as HTMLElement | null
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) return
      if (e.defaultPrevented) return
      const s = snapshotRef.current
      if (!s?.sessionActive) return
      const key = e.key.toLowerCase()
      const plain = !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey
      const side = key === 'b' ? 'buy' : key === 's' ? 'sell' : null
      const note = noteDraftRef.current
      const stepTf = paneStateRef.current.tf
      const stepSeconds = timeframeSeconds(stepTf)

      // ① 备注框打开：同方向提交、反方向换单、Esc 关备注；回放键一律不响应
      if (note) {
        if (side && plain) {
          e.preventDefault()
          if (note.side === side) {
            noteModalRef.current?.submit(note.note.trim() === '' ? false : true)
          } else {
            closeNote()
            void submit({ type: 'pendingArm', side })
          }
        } else if (key === 'escape' && plain) {
          e.preventDefault()
          closeNote()
        }
        return
      }

      // ② 待确认票面：只认 B/S/Esc，与主窗「备注框未开」时同义
      if (s.pendingView) {
        if (side && plain) {
          e.preventDefault()
          if (!s.canTrade) {
            showToast(s.tradeBlockReason || '当前时段不可交易')
            return
          }
          // 同方向 = 确认进备注；反方向 = 换单（与主窗 beginOrder 替换票面同义）
          if (s.pendingView && (s.pendingView as PendingOrderView).side !== side) {
            void submit({ type: 'pendingArm', side })
          } else {
            void submit({ type: 'pendingConfirm' })
          }
        } else if (key === 'escape' && plain) {
          e.preventDefault()
          void submit({ type: 'pendingCancel' })
        }
        return
      }

      // ③ 全局键：回放 / 手数 / 平仓 / 归位 / 周期
      if (side && plain) {
        e.preventDefault()
        if (!s.canTrade) {
          showToast(s.tradeBlockReason || '当前时段不可交易')
          return
        }
        void submit({ type: 'pendingArm', side })
        return
      }
      if (key === 'enter' && plain) {
        e.preventDefault()
        void sendReplay({ type: 'togglePlay', stepSeconds, tf: stepTf })
        return
      }
      if (key === 'escape' && plain) {
        e.preventDefault()
        void sendReplay({ type: 'clearFocus' })
        return
      }
      if (key === 'arrowright' && e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault()
        void sendReplay({ type: 'nextBar', stepSeconds, tf: stepTf })
        return
      }
      if (key === 'arrowleft' && e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault()
        void sendReplay({ type: 'prevBar', stepSeconds, tf: stepTf })
        return
      }
      if (key === 't' && plain) {
        e.preventDefault()
        void sendReplay({ type: 'nextWindow' })
        return
      }
      if (key === 'c' && plain) {
        e.preventDefault()
        if ((s.positions as unknown[]).length === 0) return
        const now = Date.now()
        const doubled = now - lastCPressRef.current <= CLOSE_ALL_PRESS_MS
        lastCPressRef.current = now
        void submit({ type: doubled ? 'closeAll' : 'closeOldest', reason: 'manual' })
        return
      }
      if (key === 'arrowup' || key === 'arrowdown') {
        if (!e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
          e.preventDefault()
          void sendReplay({ type: 'lotStep', dir: key === 'arrowup' ? 1 : -1, big: false })
        } else if (e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
          e.preventDefault()
          void sendReplay({ type: 'lotStep', dir: key === 'arrowup' ? 1 : -1, big: true })
        }
        return
      }
      if (key === ' ' && plain) {
        e.preventDefault()
        setPopupRecenterSeq((n) => n + 1)
        return
      }
      if ((key === 'arrowleft' || key === 'arrowright') && plain) {
        e.preventDefault()
        const i = BASE_TIMEFRAMES.findIndex((o) => o.id === paneStateRef.current.tf)
        const step = key === 'arrowright' ? 1 : -1
        const next = BASE_TIMEFRAMES[(i + step + BASE_TIMEFRAMES.length) % BASE_TIMEFRAMES.length]
        if (next) {
          setTf(next.id)
          setTimeout(pushPaneState, 0)
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [submit, sendReplay, closeNote, showToast, pushPaneState])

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
        <div className="flex h-full items-center justify-center bg-[var(--surface-0)] text-[12px] text-[var(--text-muted)]">
          正在连接主窗口…
        </div>
      )
    }
    if (!snapshot.sessionActive) {
      return (
        <div className="flex h-full items-center justify-center text-[12px] text-[var(--text-secondary)]">
          主窗口尚未打开回测会话
        </div>
      )
    }
    if (rawBars.length === 0) {
      return (
        <div className="flex h-full items-center justify-center text-[12px] text-[var(--text-secondary)]">K 线加载中…</div>
      )
    }
    return (
      <div className="flex h-full min-h-0 flex-col">
      <div className="flex min-h-0 flex-1">
      {/* 全宽抬头（V3 A3）：工具栏顶部让出 36px 给横跨整窗的标题栏。
          只下移工具栏本身，滚动起点跟着降，13 组按钮不丢、仍可滚动。 */}
      <div className="shrink-0" style={{ paddingTop: 'var(--titlebar-h)' }}>
      {/* 浮窗也用 TradingView 式 13 分组工具栏；链环可切，经三段式交给主窗执行 */}
      <GroupedDrawingToolbar
        tool={tool}
        onToolChange={setToolGlobal}
        onClearAll={clearFocusedDrawings}
        paneId={PANE_ID}
        onEraseAllDrawings={() => void sendReplay({ type: 'eraseAllDrawings' })}
        onEraseAllIndicators={() => void sendReplay({ type: 'eraseAllIndicators' })}
        drawingSync={drawingSync}
        onToggleSync={requestSyncToggle}
        syncWindowCount={syncWindowCount}
        drawingsLocked={locked}
        onLockToggle={toggleDrawingsLock}
        drawingsHidden={hidden}
        onHideToggle={toggleDrawingsHidden}
      />
      </div>
      <div className="min-w-0 flex-1">
      <SecondaryChart
        paneId={PANE_ID}
        rawBars={rawBars}
        windowMeta={dataWindowMeta}
        onWindowNearLeft={dataWindowMeta ? loadOlder : undefined}
        onWindowNearRight={dataWindowMeta ? loadNewer : undefined}
        onWindowLiveEdge={setAtLiveEdge}
        onFocusOutOfWindow={dataWindowMeta ? jumpToTime : undefined}
        revealTime={snapshot.revealTime}
        timeframe={tf}
        stepTf={snapshot.stepTf}
        digits={snapshot.digits}
        symbol={snapshot.symbol}
        // 弹窗不与主图互相同步视野（各自独立缩放平移）
        mainChart={null}
        mainSeries={null}
        active={true}
        playing={false}
        follow={follow}
        // 浮窗没有主图实例：跟随开关落地为「跟随最新 K 线」
        autoAnchorLatest={follow}
        overlays={overlays}
        subPanes={subPanes}
        // bug7 B3：本窗显示列表 = 共享 + 私有；只有新画的 shared 线广播
        drawings={drawings}
        onDrawingsChange={(list) => {
          const syncOn = !!snapshotRef.current?.drawingSync
          const r = reconcileDrawingChange(
            drawingsRef.current,
            list,
            drawingMetaRef.current,
            syncOn,
            PANE_ID
          )
          drawingsRef.current = r.display
          setDrawings(r.display)
          // 同步关时删共享线也要广播（归属不随开关变）——否则其它窗副本残留
          if (r.changed && (syncOn || r.removedShared)) {
            const { shared, owners } = splitByScope(r.display, drawingMetaRef.current)
            publishDrawings(shared, owners)
          } else {
            // 私有线回写主窗格子，关窗/开同步后都能恢复
            pushPaneState(r.display)
          }
        }}
        activeTool={tool}
        // bug15③验：浮窗同样以十字线模式参与跨图联动
        crosshairMode={tool === 'crosshair'}
        drawingsLocked={locked}
        drawingsHidden={hidden}
        onToolChange={setToolGlobal}
        onIndicatorParams={onIndicatorParams}
        onIndicatorColor={onIndicatorColor}
        onIndicatorReset={onIndicatorReset}
        onIndicatorRemove={onIndicatorRemove}
        onIndicatorHidden={onIndicatorHidden}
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
        orderSubmitSeq={snapshot.orderSubmitSeq}
        // 浮窗用自己的本地归位序号：主窗 Space 不动浮窗，浮窗 Space 不动主窗
        recenterSeq={popupRecenterSeq}
        onRecenterLatest={jumpToLatest}
        onTimeframeChange={(next) => {
          setTf(next)
          setTimeout(pushPaneState, 0)
        }}
        onToggleFollow={toggleFollow}
        chromeMode="popup"
        headerInsetLeft={toolbarW}
        headerExtra={
          <div className="flex items-center gap-1.5">
            {/* 定版调整：「指标」按钮挪到「播放」按钮之前，样式/功能/其他布局不变 */}
            <IndicatorMenuButton
              targetLabel={t('training.popupPane')}
              overlays={overlays}
              subPanes={subPanes}
              onAdd={onAddLocalIndicator}
              paneId={PANE_ID}
              windowId={PANE_ID}
            />
            {/* 回放控件（与主窗同款）：浮窗此前只有快捷键，这里补上按钮 */}
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() =>
                  void sendReplay({ type: 'togglePlay', stepSeconds: timeframeSeconds(tf), tf })
                }
                title={snapshot?.playing ? t('training.pauseHotkey') : t('training.playHotkey')}
                className="flex h-6 w-6 items-center justify-center rounded bg-[var(--c-accent)] text-white transition hover:brightness-110"
              >
                {snapshot?.playing ? <Pause size={12} /> : <Play size={12} />}
              </button>
              <button
                type="button"
                onClick={() =>
                  void sendReplay({ type: 'prevBar', stepSeconds: timeframeSeconds(tf), tf })
                }
                title={t('training.prevBar')}
                className="flex h-6 w-6 items-center justify-center rounded border border-[var(--border-subtle)] text-[var(--text-secondary)] transition hover:text-[var(--text-primary)]"
              >
                <SkipBack size={12} />
              </button>
              <button
                type="button"
                onClick={() =>
                  void sendReplay({ type: 'nextBar', stepSeconds: timeframeSeconds(tf), tf })
                }
                title={t('training.nextBar')}
                className="flex h-6 w-6 items-center justify-center rounded border border-[var(--border-subtle)] text-[var(--text-secondary)] transition hover:text-[var(--text-primary)]"
              >
                <SkipForward size={12} />
              </button>
            </div>
            {/* 倍速：全局真源在主窗，点选经 ReplayCommand.setSpeed 同步所有窗 */}
            <div className="flex shrink-0 items-center gap-0.5 rounded bg-[var(--surface-2)] p-0.5">
              {[1, 2, 5, 10, 20, 50].map((sp) => (
                <button
                  key={sp}
                  type="button"
                  onClick={() => void sendReplay({ type: 'setSpeed', speed: sp })}
                  className={clsx(
                    'rounded px-1 py-0.5 text-[10px] font-medium leading-none transition-colors',
                    (snapshot?.barsPerSec ?? 2) === sp
                      ? 'bg-[var(--surface-4)] text-[var(--text-primary)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
                  )}
                >
                  {sp}x
                </button>
              ))}
            </div>
          </div>
        }
        headerFavoriteBar={
          !favDetached ? (
            <div
              ref={favAttachedRef}
              data-fav-panel
              className="flex items-center gap-0.5"
            >
              <span
                onPointerDown={startFavDrag}
                title="拖动收藏条（拖到图表区浮动，拖回顶栏吸附）"
                className="flex h-6 w-4 shrink-0 cursor-grab items-center justify-center text-[var(--text-faint)] active:cursor-grabbing"
              >
                <GripHorizontal size={11} />
              </span>
              <FavoriteToolsBar tool={tool} onToolChange={setToolGlobal} />
            </div>
          ) : null
        }
      />
      </div>
      </div>
      {/* 同步状态提示：焦点窗 + 全局开关开时，显示同步到几个窗口 */}
      {drawingSync && isFocusedPane && syncWindowCount > 1 && (
        <div
          className="pointer-events-none absolute top-9 z-20 rounded bg-[var(--surface-1)]/90 px-1.5 py-0.5 text-[9.5px] text-[var(--c-accent)]"
          style={{ left: toolbarW + 4 }}
        >
          {t('training.syncToWindows', { n: syncWindowCount })}
        </div>
      )}
      </div>
    )
  }, [snapshot, rawBars, tf, follow, overlays, subPanes, drawings, drawingSync, tool, pendingView, positions, closedTrades, focusedTrade, riskPnlLabel, submit, pushPaneState, onAddLocalIndicator, toolbarW, toggleFollow, publishDrawings, clearFocusedDrawings, setToolGlobal, requestSyncToggle, isFocusedPane, syncWindowCount, t, onIndicatorParams, onIndicatorColor, onIndicatorReset, onIndicatorRemove, onIndicatorHidden, popupRecenterSeq, favDetached, startFavDrag])

  return (
    <div
      ref={rootRef}
      className={clsx(
        'relative flex h-screen flex-col overflow-hidden bg-[var(--surface-0)] text-[var(--text-primary)]',
        isFocusedPane && 'ring-1 ring-inset ring-[var(--c-accent)]'
      )}
    >
      {view}
      {/* bug17：浮窗收藏条浮动态（从顶栏拖出后；拖回顶栏吸附） */}
      {favDetached && (
        <div
          data-fav-panel
          className="absolute z-40 flex items-center gap-0.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-1)]/95 p-0.5 shadow-lg backdrop-blur"
          style={{ left: favDetached.x, top: favDetached.y }}
        >
          <span
            onPointerDown={startFavDrag}
            title="拖动收藏条（拖到顶栏可吸附）"
            className="flex h-6 w-4 shrink-0 cursor-grab items-center justify-center text-[var(--text-faint)] active:cursor-grabbing"
          >
            <GripHorizontal size={11} />
          </span>
          <FavoriteToolsBar tool={tool} onToolChange={setToolGlobal} />
        </div>
      )}
      {/* V25：与主窗同一份共享备注框；草稿真源在主窗，这里只做乐观镜像 */}
      <NoteModal
        ref={noteModalRef}
        open={!!noteDraft}
        side={noteDraft?.side ?? null}
        symbol={snapshot?.symbol ?? ''}
        lot={snapshot?.lot ?? 0}
        entryPrice={pendingView?.entry ?? null}
        priceDigits={snapshot?.digits ?? 5}
        tagLibrary={snapshot?.tagLibrary ?? []}
        maxTags={MAX_TRADE_TAGS}
        note={noteDraft?.note ?? ''}
        tags={noteDraft?.tags ?? []}
        onChange={changeNote}
        onSubmit={submitNote}
        onCancel={closeNote}
      />
      {toast && (
        <div className="pointer-events-none absolute left-1/2 top-3 z-30 -translate-x-1/2">
          <div className="rounded-full border border-red-500/40 bg-[var(--surface-2)] px-3 py-1.5 text-[11.5px] text-[var(--text-primary)] shadow-xl">
            {toast}
          </div>
        </div>
      )}
    </div>
  )
}
