// The selection's length beside the pointer WHILE a selection is being dragged (issue #223, 28.11.2026).
//
// Shown only during the drag and gone on release: the length is needed while the end is still being
// chosen; afterwards the status bar holds it. One component for ALL THREE views: it
// listens to the pointer on its own window's editor (the Sequence Map is OVE's, the Circular and
// Linear maps are ours, and all three set the selection live while dragging) and prints the selection
// the editor holds, so what it says cannot differ between the views or from the status bar
// (`selectionExtent`, the one wording of "<length> bp (<bounds>)").
//
// Performance (issue #234):
//   - Pointer movement updates `style.transform = translate3d(...)` directly on the badge DOM node
//     with ZERO React setState and ZERO getBoundingClientRect() calls during pointermove.
//   - Previously, calling setPointer() on every pointermove plus CursorTooltip's un-dep'd
//     useLayoutEffect(getBoundingClientRect + setPos) triggered 2-4 forced synchronous full-page
//     reflows per pointermove while OVE was mutating Sequence Map DOM rows (causing 130-255 ms
//     long tasks and dropping pointer rates to 17-24 Hz in issue #259's institute-PC trace).
//   - Box size is tracked asynchronously via ResizeObserver so viewport edge-flipping stays exact
//     without ever forcing synchronous layout.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useEditorName } from '../editor/editorNameContext'
import { useOveSelector } from '../ove/useOveSelector'
import type { RootState } from '../ove/selectors'
import { dragTooltipExtent, selKey } from './selectionDragTooltipModel'
import { CURSOR_TOOLTIP_STYLE, computeCursorTooltipPosition } from './FeatureTooltip'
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
  // Narrow subscription: only re-render when selection bounds or sequence length actually change,
  // never on unrelated slice updates (caret, hover, annotations, history).
  const selStart = useOveSelector((r: RootState) => r.VectorEditor?.[editorName]?.selectionLayer?.start ?? -1)
  const selEnd = useOveSelector((r: RootState) => r.VectorEditor?.[editorName]?.selectionLayer?.end ?? -1)
  const seqLen = useOveSelector((r: RootState) => r.VectorEditor?.[editorName]?.sequenceData?.sequence?.length ?? 0)
  const selectionLayer = selStart >= 0 && selEnd >= 0 ? { start: selStart, end: selEnd } : undefined

  const [dragging, setDragging] = useState(false)
  const pointerRef = useRef<{ x: number; y: number } | null>(null)
  const badgeRef = useRef<HTMLDivElement>(null)
  const badgeSizeRef = useRef<{ width: number; height: number }>({ width: 170, height: 34 })

  const selNow = useRef<string>('')
  selNow.current = selKey(selectionLayer)
  const selAtPress = useRef<string>('')
  const changedSincePress = useRef(false)
  const recording = useRef<DragRecording | null>(null)
  const seqLenNow = useRef(0)
  seqLenNow.current = seqLen
  const hasExtentRef = useRef(false)

  const applyTransform = (x: number, y: number) => {
    const el = badgeRef.current
    if (!el) return
    const { left, top } = computeCursorTooltipPosition(
      x,
      y,
      badgeSizeRef.current.width,
      badgeSizeRef.current.height,
      window.innerWidth,
      window.innerHeight,
    )
    el.style.transform = `translate3d(${left}px, ${top}px, 0)`
  }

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
      const justStarted = !press.dragging
      press.dragging = true
      pointerRef.current = { x: e.clientX, y: e.clientY }
      if (!recording.current) recording.current = startDragRecording({ map: press.map, seqLen: seqLenNow.current })
      recording.current.move(e)
      if (justStarted) {
        setDragging(true)
      } else if (badgeRef.current && hasExtentRef.current) {
        // Direct GPU-composited move: zero React re-render and zero synchronous layout reflow!
        applyTransform(e.clientX, e.clientY)
        recording.current.commit('shown')
      }
    }
    const finish = (reason: DragEnd) => {
      press = null
      pointerRef.current = null
      setDragging(false)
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
  if (dragging && keyNow && keyNow !== selAtPress.current) changedSincePress.current = true
  const extent = dragTooltipExtent(dragging, selAtPress.current, selectionLayer, seqLen, changedSincePress.current)
  hasExtentRef.current = !!extent

  // Track exact rendered box dimensions asynchronously via ResizeObserver (zero forced reflow).
  useEffect(() => {
    const el = badgeRef.current
    if (!dragging || !extent || !el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver((entries) => {
      const box = entries[0]?.borderBoxSize?.[0]
      if (box) {
        badgeSizeRef.current = { width: box.inlineSize, height: box.blockSize }
      } else {
        const cr = entries[0]?.contentRect
        if (cr) badgeSizeRef.current = { width: cr.width + 22, height: cr.height + 16 }
      }
      if (pointerRef.current) applyTransform(pointerRef.current.x, pointerRef.current.y)
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [dragging, !!extent])

  // Record React commits (selection text updates) and ensure initial mount is positioned cleanly.
  useLayoutEffect(() => {
    if (!dragging) return
    if (extent && pointerRef.current) applyTransform(pointerRef.current.x, pointerRef.current.y)
    recording.current?.commit(extent ? 'shown' : changedSincePress.current ? 'missing' : 'none')
  }, [dragging, extent?.length, extent?.bounds])

  if (!dragging || !extent || !pointerRef.current) return null
  const { left, top } = computeCursorTooltipPosition(
    pointerRef.current.x,
    pointerRef.current.y,
    badgeSizeRef.current.width,
    badgeSizeRef.current.height,
    typeof window !== 'undefined' ? window.innerWidth : 1920,
    typeof window !== 'undefined' ? window.innerHeight : 1080,
  )
  return (
    <div
      ref={badgeRef}
      style={{
        ...CURSOR_TOOLTIP_STYLE,
        transform: `translate3d(${left}px, ${top}px, 0)`,
      }}
    >
      <span style={{ fontSize: 15, fontWeight: 700 }}>{extent.length} bp</span> ({extent.bounds})
    </div>
  )
}
