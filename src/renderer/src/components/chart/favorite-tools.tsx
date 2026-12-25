// ============================================================
// TraderRewind — 收藏绘图工具条（bug17②，无开关版）
//
// 收藏条始终显示（用户拍板：不做显示/隐藏开关）：
//   · 主窗浮动条横排 / 浮窗顶栏吸附横排（浮窗可拖出浮动、拖回吸附）
//   · 收藏列表空时回退显示默认集（星标态如实反映真实收藏）
//   · 图标渲染与 13 组条同源（Glyph + 官方 SVG id）
// 持久化：localStorage（主窗/浮窗同源共享）；跨窗同步走 storage 事件 +
// 模块级 listeners（与 chart-crosshair 同款轻量 pub-sub）。
// ============================================================

import { useEffect, useState } from 'react'
import type { DrawingKind } from 'lightweight-charts-drawing'
import { toolMetaOf } from './drawing-toolbar-groups'
import { Glyph } from './drawing-glyph'
import { KIND_TO_SVG } from './drawing-icon-map'
import { clsx } from 'clsx'

const FAV_KEY = 'tr:favoriteTools'

/** 默认收藏集（趋势线/水平线/矩形/文字/斐波那契回撤/多头/空头），用户可随时取消收藏 */
export const DEFAULT_FAVORITES: DrawingKind[] = [
  'trend-line',
  'horizontal-line',
  'rectangle',
  'text',
  'fib-retracement',
  'long-position',
  'short-position'
]

function readFavorites(): DrawingKind[] {
  try {
    const raw = localStorage.getItem(FAV_KEY)
    if (raw == null) return [...DEFAULT_FAVORITES]
    const parsed = JSON.parse(raw) as { v?: unknown; tools?: unknown }
    if (parsed.v !== 1 || !Array.isArray(parsed.tools)) return [...DEFAULT_FAVORITES]
    return parsed.tools.filter((x): x is DrawingKind => typeof x === 'string')
  } catch {
    return [...DEFAULT_FAVORITES]
  }
}

function writeFavorites(tools: DrawingKind[]): void {
  try {
    localStorage.setItem(FAV_KEY, JSON.stringify({ v: 1, tools }))
  } catch {
    /* localStorage 不可用时仅内存保留 */
  }
}

const favListeners = new Set<() => void>()

function notifyAll(): void {
  favListeners.forEach((fn) => fn())
}

/** 收藏一次点击完成切换（BR03：重复添加幂等）；写入后通知本窗 + 跨窗 storage */
export function toggleFavoriteTool(kind: DrawingKind): void {
  const cur = readFavorites()
  const next = cur.includes(kind) ? cur.filter((x) => x !== kind) : [...cur, kind]
  writeFavorites(next)
  notifyAll()
}

/** 真实收藏列表（flyout 星标态用；本窗 listeners + 跨窗 storage 事件双通道刷新） */
export function useFavoriteTools(): DrawingKind[] {
  const [list, setList] = useState<DrawingKind[]>(() => readFavorites())
  useEffect(() => {
    const notify = (): void => setList(readFavorites())
    favListeners.add(notify)
    window.addEventListener('storage', notify)
    return () => {
      favListeners.delete(notify)
      window.removeEventListener('storage', notify)
    }
  }, [])
  return list
}

/**
 * 收藏工具图标横排（无容器样式——浮窗顶栏吸附态与顶栏融为一体，不突兀）。
 * 点击图标直接武装对应工具（BR08 激活互斥由 tool 单源保证）；
 * 收藏列表空时回退显示默认集（收藏条永远有内容）；
 * flyout 星标按真实收藏列表反映，与本组件的回退显示互不干扰。
 */
export function FavoriteToolsBar({
  tool,
  onToolChange
}: {
  /** 当前武装工具（ToolKind 含 crosshair 等，比较时字符串相等即可） */
  tool: string | null
  onToolChange: (kind: DrawingKind) => void
}): React.JSX.Element {
  const favorites = useFavoriteTools()
  const shown = favorites.length > 0 ? favorites : DEFAULT_FAVORITES
  return (
    <>
      {shown.map((kind) => {
        const meta = toolMetaOf(kind)
        const iconId = KIND_TO_SVG[kind]
        const active = tool === kind
        return (
          <button
            key={kind}
            type="button"
            onClick={() => onToolChange(kind)}
            title={meta ? `${meta.zh}（收藏）` : kind}
            aria-pressed={active}
            className={clsx(
              'flex h-6 w-6 shrink-0 items-center justify-center rounded transition-colors',
              active
                ? 'bg-[var(--c-accent)] text-white'
                : 'text-[var(--text-secondary)] hover:bg-[var(--surface-3)] hover:text-[var(--text-primary)]'
            )}
          >
            {iconId ? (
              <Glyph icon={iconId} size={13} />
            ) : (
              <span className="text-[10px]">{meta?.zh?.slice(0, 1) ?? '?'}</span>
            )}
          </button>
        )
      })}
    </>
  )
}
