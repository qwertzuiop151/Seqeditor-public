// The selection's length beside the pointer WHILE a selection is being dragged (issue #223, 28.11.2026).
//
// Shown only during the drag and gone on release: the length is needed while the end is still being
// chosen; afterwards the status bar holds it. One component for ALL THREE views: it
// listens to the pointer on its own window's editor (the Sequence Map is OVE's, the Circular and
// Linear maps are ours, and all three set the selection live while dragging) and prints the selection
// the editor holds, so what it says cannot differ between the views or from the status bar
// (`selectionExtent`, the one wording of "<length> bp (<bounds>)").
//
// It appears only when the drag CHANGED the selection: a press that pans the circular map, drags a
// scrollbar or a window, or just clicks, leaves the selection as it was and shows nothing.
import { useEffect, useRef, useState } from 'react'
import { useEditorName } from '../editor/editorNameContext'
import { useEditorSlice } from '../seqview/useEditorSlice'
import { dragTooltipExtent, selKey } from './selectionDragTooltipModel'
import { CursorTooltip } from './FeatureTooltip'

/** Pointer travel (px) below which a press is a click, not a drag. */
const DRAG_THRESHOLD_PX = 3

export default function SelectionDragTooltip() {
  const editorName = useEditorName()
  const { sequenceData, selectionLayer } = useEditorSlice()
  const [pointer, setPointer] = useState<{ x: number; y: number } | null>(null)
  // The selection as it was when the button went down; read through a ref so the listeners need not
  // be re-attached on every selection change.
  const selNow = useRef<string>('')
  selNow.current = selKey(selectionLayer)
  const selAtPress = useRef<string>('')

  useEffect(() => {
    const ownRoot = `.veEditor.${typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(editorName) : editorName}`
    let press: { x: number; y: number; dragging: boolean } | null = null
    const onDown = (e: PointerEvent) => {
      if (e.button !== 0) return
      const t = e.target as Element | null
      if (typeof t?.closest !== 'function' || !t.closest(ownRoot)) return
      press = { x: e.clientX, y: e.clientY, dragging: false }
      selAtPress.current = selNow.current
    }
    const onMove = (e: PointerEvent) => {
      if (!press) return
      if (!press.dragging && Math.hypot(e.clientX - press.x, e.clientY - press.y) < DRAG_THRESHOLD_PX) return
      press.dragging = true
      setPointer({ x: e.clientX, y: e.clientY })
    }
    const onEnd = () => {
      press = null
      setPointer(null)
    }
    document.addEventListener('pointerdown', onDown, true)
    window.addEventListener('pointermove', onMove, true)
    window.addEventListener('pointerup', onEnd, true)
    window.addEventListener('pointercancel', onEnd, true)
    window.addEventListener('blur', onEnd)
    return () => {
      document.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('pointermove', onMove, true)
      window.removeEventListener('pointerup', onEnd, true)
      window.removeEventListener('pointercancel', onEnd, true)
      window.removeEventListener('blur', onEnd)
    }
  }, [editorName])

  const extent = dragTooltipExtent(!!pointer, selAtPress.current, selectionLayer, sequenceData?.sequence?.length ?? 0)
  if (!pointer || !extent) return null
  return (
    <CursorTooltip clientX={pointer.x} clientY={pointer.y}>
      <span style={{ fontSize: 15, fontWeight: 700 }}>{extent.length} bp</span> ({extent.bounds})
    </CursorTooltip>
  )
}
