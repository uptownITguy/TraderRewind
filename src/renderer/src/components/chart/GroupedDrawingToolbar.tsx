// ============================================================
// TraderRewind — 13 分组竖排画线工具栏（TradingView / Vela 式交互）
//
// 与主窗主图、浮窗使用；主窗内分屏格子继续用旧的 DrawingToolbar(compact)。
//
// 交互模型（见 docs: 13组工具栏交互重构方案 V2）：
//   - 点组按钮本体   → 直接武装该组「上次使用过的工具」（无记忆则组内首个可用工具）
//   - hover 组按钮   → 按钮右缘出现「右箭头」，再点箭头展开该组 flyout
//   - 点箭头再次     → 关闭 flyout（箭头在 flyout 打开期间常驻高亮）
//   - flyout 用 portal 渲染到 body，fixed 定位，绕开祖先 overflow 裁剪
//   - 条目超出可用高度 → 顶部/底部出现上/下箭头 + 原生滚动条；点箭头平滑滚动
//   - 组内工具被选中后记住该组上次工具（localStorage tr:drawGroupLast，主窗/浮窗共享）
//
// 库无对应 DrawingKind 的项标「缺」且不可选。
// ============================================================

import React, { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { DrawingKind } from 'lightweight-charts-drawing'
import {
  ChevronDown,
  ChevronRight,
  ChevronUp,
  MousePointer2,
  PenLine,
  Trash2,
  Link2,
  Link2Off,
  Magnet,
  EyeOff,
  Lock,
  Ruler,
  Circle
} from 'lucide-react'
import clsx from 'clsx'
import { useT } from '../../i18n'
import { getDrawingIconById } from './drawing-icon-map'
import { GROUPS, groupsOfTool, type GroupId, type GroupItem, type ToolGroup, type ToolKind } from './drawing-toolbar-groups'
import { useDisplayScale } from '../../hooks/useDisplayScale'

/** 图标渲染：官方 SVG id（LineToolXxx）优先，其次 lucide 功能图标 */
function Glyph({ icon, size = 14 }: { icon: string; size?: number }): React.JSX.Element {
  switch (icon) {
    case 'cursor':
      return <MousePointer2 size={size} />
    case 'magnet':
    case 'magnet-on':
      return <Magnet size={size} />
    case 'hide':
      return <EyeOff size={size} />
    case 'lock':
      return <Lock size={size} />
    case 'sync':
      return <Link2 size={size} />
    case 'trash':
      return <Trash2 size={size} />
    case 'wave':
      return <Ruler size={size} />
    case 'dot':
      return <Circle size={size} />
    case 'crosshair': {
      // bug15③验：十字线 icon 与其它图标同一官方 SVG 通道（LineToolCrossLine）
      const raw = getDrawingIconById('cross-line')
      if (raw) {
        return (
          <svg
            viewBox="0 0 28 28"
            width={size}
            height={size}
            fill="currentColor"
            aria-hidden="true"
            className="shrink-0"
            dangerouslySetInnerHTML={{ __html: raw }}
          />
        )
      }
      return <PenLine size={size} />
    }
    default: {
      const raw = getDrawingIconById(icon)
      if (raw) {
        return (
          <svg
            viewBox="0 0 28 28"
            width={size}
            height={size}
            fill="currentColor"
            aria-hidden="true"
            className="shrink-0"
            dangerouslySetInnerHTML={{ __html: raw }}
          />
        )
      }
      return <PenLine size={size} />
    }
  }
}

const LS_KEY = 'tr:drawGroupLast'
type GroupLast = Partial<Record<GroupId, string>>

// 响应式尺寸基准已抽到 hooks/useDisplayScale，浮窗标题栏与工具栏共用同一口径。

function readGroupLast(): GroupLast {
  try {
    const raw = localStorage.getItem(LS_KEY)
    return raw ? (JSON.parse(raw) as GroupLast) : {}
  } catch {
    return {}
  }
}

interface Props {
  tool: ToolKind
  onToolChange: (kind: ToolKind) => void
  /**
   * bug16：锁定绘图。传入即可切换（主窗本地切 / 浮窗经 IPC 上报）；不传时只读。
   * 锁定 = 库 view-only：所有图表所有绘图不可选中/拖拽/编辑，也不可画新线。
   */
  drawingsLocked?: boolean
  onLockToggle?: () => void
  onClearAll: () => void
  /** 同步开关状态；传入后显示第 12 组链环按钮 */
  drawingSync?: boolean
  /** 传入即可切换（主窗本地切 / 浮窗经三段式请求）；不传时链环只读 */
  onToggleSync?: () => void
  syncWindowCount?: number
}

export function GroupedDrawingToolbar({
  tool,
  onToolChange,
  onClearAll,
  drawingSync,
  onToggleSync,
  syncWindowCount,
  drawingsLocked,
  onLockToggle
}: Props): React.JSX.Element {
  const { t, locale } = useT()
  const zh = locale !== 'en'
  const [hoverGroup, setHoverGroup] = useState<GroupId | null>(null)
  const [openGroup, setOpenGroup] = useState<GroupId | null>(null)
  const [menuAnchor, setMenuAnchor] = useState<DOMRect | null>(null)
  const [canScrollUp, setCanScrollUp] = useState(false)
  const [canScrollDown, setCanScrollDown] = useState(false)
  const [lastTool, setLastTool] = useState<GroupLast>(readGroupLast)
  const wrapRef = useRef<HTMLDivElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)

  // 响应式：窗口尺寸变化（renderer resize）或跨屏/分辨率变化（主进程推 metrics）
  const scale = useDisplayScale()
  // 设计稿（1080p）基准值，全部按 scale 缩放。
  // T1：行宽由「按钮 + 左右对称槽 + 两段间距」推导，按钮本体精确居中、左右留白相等；
  //     图标 16→20、行间距 2→1（纯数值，不碰定位模型 / flyout 锚点 / 溢出检测）。
  const btn = Math.round(32 * scale)
  const slot = Math.round(10 * scale)
  const gap = Math.max(1, Math.round(1 * scale))
  const m = {
    btn,
    icon: Math.max(12, Math.round(20 * scale)),
    slot,
    arrow: Math.round(8 * scale),
    chevron: Math.max(5, Math.round(6 * scale)),
    gap,
    row: btn + 2 * slot + 2 * gap,
    sep: Math.round(32 * scale),
    scrollStep: Math.round(84 * scale),
    flyoutItemH: Math.round(28 * scale),
    flyoutIcon: Math.max(11, Math.round(13 * scale))
  }

  // 工具被选中时记住「该组上次用的工具」；一次性工具画完 tool 归 null，记忆保留。
  // bug15③验：十字线也算光标组的一次使用——组按钮 icon 跟随切换（与其它组同一逻辑）。
  useEffect(() => {
    if (!tool) return
    if (tool === 'crosshair') {
      setLastTool((prev) => (prev.cursor === 'crosshair' ? prev : { ...prev, cursor: 'crosshair' }))
      return
    }
    const ids = groupsOfTool(tool as DrawingKind)
    if (!ids.length) return
    setLastTool((prev) => {
      let changed = false
      const next: GroupLast = { ...prev }
      for (const id of ids) {
        if (next[id] !== tool) {
          next[id] = tool
          changed = true
        }
      }
      if (changed) {
        try {
          localStorage.setItem(LS_KEY, JSON.stringify(next))
        } catch {
          /* localStorage 不可用时仅内存记忆 */
        }
      }
      return changed ? next : prev
    })
  }, [tool])

  /** 依据实测 scrollTop / clientHeight / scrollHeight 重算上下箭头显示（2px 容差防亚像素误判） */
  const updateArrows = useCallback((): void => {
    const el = scrollRef.current
    if (!el) return
    setCanScrollUp(el.scrollTop > 2)
    setCanScrollDown(el.scrollTop + el.clientHeight < el.scrollHeight - 2)
  }, [])

  /**
   * flyout 打开期间持续重测溢出：
   * 首帧只测一次会因 DOM/字体/SVG 未稳定而误判「内容溢出」，箭头出现后又不消失。
   * ResizeObserver 观察滚动容器与内容区，MutationObserver 兜底节点变化，
   * rAF 仅作首帧兜底。箭头按钮在滚动区之外、shrink-0，不参与高度计算。
   */
  useEffect(() => {
    if (!openGroup) return
    const el = scrollRef.current
    if (!el) return
    const ro = new ResizeObserver(() => updateArrows())
    ro.observe(el)
    const items = el.firstElementChild
    if (items) ro.observe(items)
    const mo = new MutationObserver(() => updateArrows())
    mo.observe(el, { childList: true, subtree: true })
    const raf = requestAnimationFrame(() => updateArrows())
    return () => {
      ro.disconnect()
      mo.disconnect()
      cancelAnimationFrame(raf)
    }
  }, [openGroup, updateArrows])

  // 点 flyout 外关闭（含按钮区外的任何位置；按钮区与 flyout 内部不关）
  useEffect(() => {
    if (!openGroup) return
    const onDown = (e: MouseEvent): void => {
      const node = e.target as HTMLElement | null
      if (!node) return
      if (wrapRef.current?.contains(node)) return
      if (menuRef.current?.contains(node)) return
      setOpenGroup(null)
      setMenuAnchor(null)
    }
    window.addEventListener('mousedown', onDown, true)
    return () => window.removeEventListener('mousedown', onDown, true)
  }, [openGroup])

  // 图表滚动 / 窗口 resize：锚点会漂移，直接关闭
  useEffect(() => {
    if (!openGroup) return
    const close = (): void => {
      setOpenGroup(null)
      setMenuAnchor(null)
    }
    window.addEventListener('resize', close)
    window.addEventListener('scroll', close, true)
    return () => {
      window.removeEventListener('resize', close)
      window.removeEventListener('scroll', close, true)
    }
  }, [openGroup])

  // Esc 关闭 flyout（drawing-bridge 的 Esc 仍按既有规则处理画线取消）
  useEffect(() => {
    if (!openGroup) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        setOpenGroup(null)
        setMenuAnchor(null)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [openGroup])

  const label = (it: GroupItem): string => (zh ? it.zh : it.en ?? it.zh)

  /** 组按钮图标：记忆里的工具 > 组内第一个工具；十字线走官方 cross-line SVG（bug15③验） */
  const groupIcon = (g: ToolGroup): string => {
    const remembered = lastTool[g.id]
    if (remembered) {
      if (g.id === 'cursor' && remembered === 'crosshair') return 'cross-line'
      const it = g.items?.find((x) => x.tool === remembered)
      if (it) return it.icon
    }
    return g.icon
  }

  /** 组按钮 tooltip：Vela 规则——显示点它会武装的工具名（即上次工具） */
  const groupTitle = (g: ToolGroup): string => {
    if (g.action === 'sync') {
      return (
        (drawingSync ? t('training.drawingSyncOn') : t('training.drawingSyncOff')) +
        (drawingSync && syncWindowCount && syncWindowCount > 1
          ? ` · ${t('training.syncToWindows', { n: syncWindowCount })}`
          : '') +
        (onToggleSync ? '' : '（在主图表切换）')
      )
    }
    if (g.action === 'lock') {
      // bug16：锁定绘图真身——切换全局锁定
      if (!onLockToggle) return `${zh ? g.zh : g.en}`
      return `${zh ? g.zh : g.en}（${drawingsLocked ? '已锁定：绘图不可选中/编辑' : '未锁定'}）`
    }
    if (g.action === 'hide') {
      return `${zh ? g.zh : g.en}（当前版本未提供）`
    }
    const remembered = lastTool[g.id]
    const it = g.items?.find((x) => x.tool === remembered) ?? g.items?.find((x) => x.tool && !x.missing)
    return it ? label(it) : zh ? g.zh : g.en
  }

  const isGroupActive = (g: ToolGroup): boolean => {
    if (g.id === 'sync') return !!drawingSync
    // bug16：锁定绘图点亮「锁定」组
    if (g.id === 'lock') return !!drawingsLocked
    // bug15③：十字线模式点亮「光标」组
    if (g.id === 'cursor') return tool === 'crosshair'
    if (!tool) return false
    return groupsOfTool(tool as DrawingKind).includes(g.id)
  }

  /** 点按钮本体：直接武装该组上次工具；已是该工具则解除 */
  const armGroupTool = (g: ToolGroup): void => {
    if (g.action === 'sync') {
      onToggleSync?.()
      return
    }
    // bug16：锁定绘图可用——点本体切换全局锁定
    if (g.action === 'lock') {
      onLockToggle?.()
      return
    }
    if (g.action === 'hide') return
    if (!g.items?.length) return
    const remembered = lastTool[g.id]
    // bug15③验：光标组上次用的是十字线 → 点组按钮切十字线模式
    if (g.id === 'cursor' && remembered === 'crosshair') {
      onToolChange(tool === 'crosshair' ? null : 'crosshair')
      setOpenGroup(null)
      setMenuAnchor(null)
      return
    }
    const item =
      (remembered ? g.items.find((x) => x.tool === remembered && !x.missing) : undefined) ??
      g.items.find((x) => x.tool && !x.missing)
    if (!item?.tool) return
    onToolChange(tool === item.tool ? null : item.tool)
    setOpenGroup(null)
    setMenuAnchor(null)
  }

  /** 点箭头：开 / 关该组 flyout */
  const toggleFlyout = (g: ToolGroup, rect: DOMRect): void => {
    if (openGroup === g.id) {
      setOpenGroup(null)
      setMenuAnchor(null)
      return
    }
    setMenuAnchor(rect)
    setOpenGroup(g.id)
  }

  const onItemClick = (it: GroupItem): void => {
    if (it.missing) return
    if (it.tool) {
      onToolChange(tool === it.tool ? null : it.tool)
    } else if (it.action === 'cursor') {
      onToolChange(null)
    } else if (it.action === 'crosshair') {
      // bug15③：十字线模式（默认光标），与画线工具走同一个 tool 通道
      onToolChange(tool === 'crosshair' ? null : 'crosshair')
    } else if (it.action === 'clear') {
      onClearAll()
    }
    setOpenGroup(null)
    setMenuAnchor(null)
  }

  /** flyout：portal 到 body + fixed 定位，上下箭头按需显示 */
  const renderFlyout = (g: ToolGroup | undefined): React.JSX.Element | null => {
    if (!g?.items || openGroup !== g.id || !menuAnchor) return null
    const maxH = Math.max(
      120,
      Math.min(Math.floor(window.innerHeight * 0.7), window.innerHeight - Math.max(0, menuAnchor.top) - 8)
    )
    const top = Math.max(8, Math.min(menuAnchor.top, window.innerHeight - maxH - 8))
    const left = menuAnchor.right + 4

    return createPortal(
      <div
        ref={menuRef}
        style={{ position: 'fixed', top, left, width: 220, maxHeight: maxH, zIndex: 9999 }}
        className="flex flex-col overflow-hidden rounded-lg border border-[var(--border-strong)] bg-[var(--surface-1)] shadow-2xl"
        onContextMenu={(e) => e.preventDefault()}
      >
        <div className="shrink-0 px-2 pb-1 pt-1 text-[9.5px] font-medium uppercase tracking-wide text-[var(--text-faint)]">
          {zh ? g.zh : g.en}
        </div>
        {canScrollUp && (
          <button
            type="button"
            aria-label="向上查看更多工具"
            onClick={() => scrollRef.current?.scrollBy({ top: -m.scrollStep, behavior: 'smooth' })}
            className="flex h-5 shrink-0 items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--surface-3)] hover:text-[var(--text-primary)]"
          >
            <ChevronUp size={12} />
          </button>
        )}
        <div ref={scrollRef} onScroll={updateArrows} className="min-h-0 flex-1 overflow-y-auto py-1">
          {g.items.map((it) => (
            <button
              key={it.key}
              type="button"
              disabled={it.missing}
              onClick={() => onItemClick(it)}
              title={it.missing ? `${label(it)}（当前版本未提供）` : label(it)}
              style={{ height: m.flyoutItemH }}
              className={clsx(
                'mx-1 flex w-[calc(100%-8px)] items-center gap-1.5 rounded px-1.5 text-left text-[10.5px] transition-colors',
                it.missing
                  ? 'cursor-not-allowed text-[var(--text-faint)]'
                  : (it.tool && tool === it.tool) || (it.action === 'crosshair' && tool === 'crosshair')
                    ? 'bg-[var(--c-accent)] text-white'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--surface-3)] hover:text-[var(--text-primary)]'
              )}
            >
              <Glyph icon={it.icon} size={m.flyoutIcon} />
              <span className="min-w-0 flex-1 truncate">{label(it)}</span>
              {it.missing && (
                <span className="shrink-0 rounded border border-[var(--border-strong)] px-1 text-[9px] leading-[13px] text-[var(--text-faint)]">
                  缺
                </span>
              )}
            </button>
          ))}
        </div>
        {canScrollDown && (
          <button
            type="button"
            aria-label="向下查看更多工具"
            onClick={() => scrollRef.current?.scrollBy({ top: m.scrollStep, behavior: 'smooth' })}
            className="flex h-5 shrink-0 items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--surface-3)] hover:text-[var(--text-primary)]"
          >
            <ChevronDown size={12} />
          </button>
        )}
      </div>,
      document.body
    )
  }

  return (
    <div
      ref={wrapRef}
      style={{ gap: m.gap, paddingTop: Math.max(8, m.gap), paddingBottom: m.gap }}
      className="flex max-h-full shrink-0 flex-col items-start overflow-y-auto"
      onContextMenu={(e) => e.preventDefault()}
    >
      {GROUPS.map((g) => {
        const hasItems = !!g.items?.length
        const showArrow = hasItems && (hoverGroup === g.id || openGroup === g.id)
        return (
          <React.Fragment key={g.id}>
            {g.sepBefore && (
              <div
                style={{ width: m.sep, marginTop: m.gap, marginBottom: m.gap }}
                className="h-px shrink-0 bg-[var(--border-strong)]"
              />
            )}
            {/* 每行定宽 + 左右对称槽：按钮本体左右留白相等、精确居中；有无箭头的行图标仍落在同一条垂直线 */}
            <div
              style={{ width: m.row, gap: m.gap }}
              className="flex shrink-0 items-center"
              onMouseEnter={() => setHoverGroup(g.id)}
              onMouseLeave={() => setHoverGroup((cur) => (cur === g.id ? null : cur))}
            >
              {/* 左对称空槽：常驻纯占位，与右箭头槽等宽；不承载任何交互（T1 加性改动） */}
              <span aria-hidden="true" style={{ width: m.slot, height: m.btn }} className="shrink-0" />
              <button
                type="button"
                onClick={() => armGroupTool(g)}
                aria-pressed={isGroupActive(g)}
                aria-disabled={g.action === 'hide' || (g.action === 'sync' && !onToggleSync) || (g.action === 'lock' && !onLockToggle)}
                title={groupTitle(g)}
                style={{ width: m.btn, height: m.btn }}
                className={clsx(
                  'flex shrink-0 items-center justify-center rounded transition-colors',
                  isGroupActive(g)
                    ? g.id === 'sync'
                      ? 'bg-[var(--c-accent-tint)] text-[var(--c-accent)]'
                      : 'bg-[var(--c-accent)] text-white'
                    : g.action === 'hide' || (g.action === 'lock' && !onLockToggle)
                      ? 'text-[var(--text-faint)] hover:bg-[var(--surface-3)]'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--surface-3)] hover:text-[var(--text-primary)]'
                )}
              >
                {g.action === 'sync' && !drawingSync ? (
                  <Link2Off size={m.icon} />
                ) : (
                  <Glyph icon={groupIcon(g)} size={m.icon} />
                )}
              </button>
              {/* 右箭头槽常驻占位：所有行都渲染（无子菜单行仅空槽），工具图标位置永不变化、不盖图标 */}
              <span
                aria-hidden={!hasItems}
                style={{ width: m.slot, height: m.btn }}
                className="flex shrink-0 items-center justify-center"
              >
                {showArrow && (
                  <button
                    type="button"
                    aria-label={`展开${zh ? g.zh : g.en}工具组`}
                    aria-expanded={openGroup === g.id}
                    title={openGroup === g.id ? '收起' : `显示${zh ? g.zh : g.en}工具组`}
                    onClick={(e) => {
                      e.stopPropagation()
                      toggleFlyout(g, e.currentTarget.getBoundingClientRect())
                    }}
                    // 箭头按钮与工具按钮等高（槽几何不变，只改按钮视觉高度）
                    style={{ width: m.arrow, height: m.btn }}
                    className={clsx(
                      'flex shrink-0 items-center justify-center rounded-sm transition-colors',
                      openGroup === g.id
                        ? 'bg-[var(--c-accent)] text-white'
                        : 'bg-[var(--surface-2)] text-[var(--text-secondary)] hover:bg-[var(--surface-3)] hover:text-[var(--text-primary)]'
                    )}
                  >
                    <ChevronRight size={m.chevron} />
                  </button>
                )}
              </span>
            </div>
          </React.Fragment>
        )
      })}
      {renderFlyout(GROUPS.find((g) => g.id === openGroup))}
    </div>
  )
}
