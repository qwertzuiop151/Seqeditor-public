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
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useEditorName } from '../editor/editorNameContext'
import { useEditorSlice } from '../seqview/useEditorSlice'
import { dragTooltipExtent, selKey } from './selectionDragTooltipModel'
import { CursorTooltip } from './FeatureTooltip'
import { startDragRecording, type DragEnd, type DragMap, type DragRecording } from './dragWatch'

/** Pointer travel (px) below which a press is a click, not a drag. */
const DRAG_THRESHOLD_PX = 3

/** Which of the three maps a press started on (for the drag record, issue #234). */
function mapOf(target: Element): DragMap {
  if (target.closest('[data-map="circular"]')) return 'circular'
  if (target.closest('[data-map="linear"]')) return 'linear'
  if (target.closest('.veRowView')) return 'sequence'
  return 'other'
}

export default function SelectionDragTooltip() {
  const editorName = useEditorName()
  const { sequenceData, selectionLayer } = useEditorSlice()
  const [pointer, setPointer] = useState<{ x: number; y: number } | null>(null)
  // The selection as it was when the button went down; read through a ref so the listeners need not
  // be re-attached on every selection change.
  const selNow = useRef<string>('')
  selNow.current = selKey(selectionLayer)
  const selAtPress = useRef<string>('')
  // Whether the selection has differed from `selAtPress` since this press (issue #234: the badge must not vanish where the selection
  // comes back to the one held at the press, e.g. a range dragged a second time or a drag that returns to where it began).
  const changedSincePress = useRef(false)
  // What this drag is recording for the next issue report (src/map/dragWatch.ts); null between drags.
  const recording = useRef<DragRecording | null>(null)
  const seqLenNow = useRef(0)
  seqLenNow.current = sequenceData?.sequence?.length ?? 0

  useEffect(() => {
    const ownRoot = `.veEditor.${typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(editorName) : editorName}`
    let press: { x: number; y: number; dragging: boolean; map: DragMap } | null = null
    const onDown = (e: PointerEvent) => {
      if (e.button !== 0) return
      const t = e.target as Element | null
      if (typeof t?.closest !== 'function' || !t.closest(ownRoot)) return
      press = { x: e.clientX, y: e.clientY, dragging: false, map: mapOf(t) }
      selAtPress.current = selNow.current
      changedSincePress.current = false
    }
    const onMove = (e: PointerEvent) => {
      if (!press) return
      if (!press.dragging && Math.hypot(e.clientX - press.x, e.clientY - press.y) < DRAG_THRESHOLD_PX) return
      press.dragging = true
      if (!recording.current) recording.current = startDragRecording({ map: press.map, seqLen: seqLenNow.current })
      recording.current.move(e)
      setPointer({ x: e.clientX, y: e.clientY })
    }
    const finish = (reason: DragEnd) => {
      press = null
      setPointer(null)
      recording.current?.end(reason, changedSincePress.current)
      recording.current = null
    }
    const onUp = () => finish('pointerup')
    const onCancel = () => finish('pointercancel')
    const onBlur = () => finish('blur')
    document.addEventListener('pointerdown', onDown, true)
    window.addEventListener('pointermove', onMove, true)
    window.addEventListener('pointerup', onUp, true)
    window.addEventListener('pointercancel', onCancel, true)
    window.addEventListener('blur', onBlur)
    return () => {
      document.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('pointermove', onMove, true)
      window.removeEventListener('pointerup', onUp, true)
      window.removeEventListener('pointercancel', onCancel, true)
      window.removeEventListener('blur', onBlur)
      recording.current?.end('unmounted', changedSincePress.current)
      recording.current = null
    }
  }, [editorName])

  const keyNow = selKey(selectionLayer)
  if (pointer && keyNow && keyNow !== selAtPress.current) changedSincePress.current = true
  const extent = dragTooltipExtent(!!pointer, selAtPress.current, selectionLayer, sequenceData?.sequence?.length ?? 0, changedSincePress.current)
  // after every commit of a drag: was the badge there? (the record of the drag, not a behaviour)
  useLayoutEffect(() => {
    if (!pointer) return
    recording.current?.commit(extent ? 'shown' : changedSincePress.current ? 'missing' : 'none')
  })
  if (!pointer || !extent) return null
  return (
    <CursorTooltip clientX={pointer.x} clientY={pointer.y}>
      <span style={{ fontSize: 15, fontWeight: 700 }}>{extent.length} bp</span> ({extent.bounds})
    </CursorTooltip>
  )
}
