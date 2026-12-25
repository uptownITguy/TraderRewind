// ============================================================
// TraderRewind — 画线属性编辑框接入 hook（三端共用）
//
// 主图 ReplayChart、副窗/浮窗 SecondaryChart 各调一次，拿到：
//  · onDblClickDrawing：传给 DrawingBridge 的双击回调
//  · dialog：渲染 PropertyDialog 所需的 props（或 null）
//
// 写回统一走 bridge.getDrawing / updateStyle / applyStyle / updatePoints，
// 触发库 change → 各窗既有 onChange 持久化链路（不改存储、不改同步模型）。
// A1 拍板：文字就地改字保留（库 textEdit），属性框文字页只作补充入口。
// A2 拍板：仅双击（不做选中按钮），多点工具双击限制已接受。
// ============================================================

import { useCallback, useState, type MutableRefObject } from 'react'
import type { Drawing as LwcDrawing, DrawingStyle } from 'lightweight-charts-drawing'
import type { DrawingBridge } from '../drawing-bridge'
import { PropertyDialog } from './PropertyDialog'
import { normalizeInterval, type IntervalVisibility } from './visibility-meta'
import { useEffect } from 'react'

interface UseDrawingPropertiesArgs {
  bridgeRef: MutableRefObject<DrawingBridge | null>
  timeframe: string
}

interface DialogState {
  drawing: LwcDrawing
  anchor: { x: number; y: number }
}

export function useDrawingProperties({ bridgeRef, timeframe }: UseDrawingPropertiesArgs) {
  const [dialog, setDialog] = useState<DialogState | null>(null)

  // 把本窗周期喂给库，库据此按每条线的 visibility 矩阵过滤渲染
  useEffect(() => {
    bridgeRef.current?.setInterval(normalizeInterval(timeframe))
  }, [bridgeRef, timeframe])

  const onDblClickDrawing = useCallback(
    (id: string, x: number, y: number): void => {
      const d = bridgeRef.current?.getDrawing(id)
      if (!d) return
      setDialog({ drawing: d, anchor: { x, y } })
    },
    [bridgeRef]
  )

  const close = useCallback(() => setDialog(null), [])

  const handleStyleChange = useCallback(
    (key: keyof DrawingStyle, value: unknown) => {
      if (!dialog) return
      const ok = bridgeRef.current?.updateStyle(dialog.drawing.id, { [key]: value } as Partial<DrawingStyle>)
      if (!ok) return
      // 重新取库内最新对象，让面板受控值跟着更新
      const next = bridgeRef.current?.getDrawing(dialog.drawing.id)
      if (next) setDialog((d) => (d ? { ...d, drawing: next } : d))
    },
    [dialog, bridgeRef]
  )

  const handleTextChange = useCallback(
    (text: string) => {
      if (!dialog) return
      const ok = bridgeRef.current?.setDrawingText(dialog.drawing.id, text)
      if (!ok) return
      const next = bridgeRef.current?.getDrawing(dialog.drawing.id)
      if (next) setDialog((d) => (d ? { ...d, drawing: next } : d))
    },
    [dialog, bridgeRef]
  )

  const handlePointChange = useCallback(
    (index: number, price: number) => {
      if (!dialog) return
      const points = dialog.drawing.points.map((p, i) => (i === index ? { ...p, price } : p))
      bridgeRef.current?.updatePoints(dialog.drawing.id, points)
      const next = bridgeRef.current?.getDrawing(dialog.drawing.id)
      if (next) setDialog((d) => (d ? { ...d, drawing: next } : d))
    },
    [dialog, bridgeRef]
  )

  const handleApplyStyle = useCallback(
    (style: DrawingStyle) => {
      if (!dialog) return
      bridgeRef.current?.applyStyle(dialog.drawing.id, style)
      const next = bridgeRef.current?.getDrawing(dialog.drawing.id)
      if (next) setDialog((d) => (d ? { ...d, drawing: next } : d))
    },
    [dialog, bridgeRef]
  )

  const handleVisibilityChange = useCallback(
    (visibility: IntervalVisibility) => {
      if (!dialog) return
      bridgeRef.current?.setVisibility(dialog.drawing.id, visibility)
      const next = bridgeRef.current?.getDrawing(dialog.drawing.id)
      if (next) setDialog((d) => (d ? { ...d, drawing: next } : d))
    },
    [dialog, bridgeRef]
  )

  const dialogNode = dialog ? (
    <PropertyDialog
      drawing={dialog.drawing}
      timeframe={timeframe}
      anchor={dialog.anchor}
      onStyleChange={handleStyleChange}
      onTextChange={handleTextChange}
      onPointChange={handlePointChange}
      onApplyStyle={handleApplyStyle}
      onVisibilityChange={handleVisibilityChange}
      onClose={close}
    />
  ) : null

  return { onDblClickDrawing, dialogNode }
}
