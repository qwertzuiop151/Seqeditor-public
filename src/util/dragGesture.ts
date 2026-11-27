// Mouse-drag gestures, in ONE place. Seven components had their own copy of "remember where the
// press started, listen on `document` for move/up, remove the listeners on up" — the maps'
// select-drag, the designer's move/resize, the enzyme builder's cut arrows, the doc window's
// move/resize, the search table's column resize.
//
// Every copy also shared the same small leak: the `document` listeners were removed only on
// mouseup, so a component unmounted MID-DRAG (a window closed from a keyboard shortcut, a tool
// re-rendered away) left them attached for the life of the page. `endAllDragGestures` is the
// missing half — callers hold the returned handle and release it on unmount.
//
// The gesture reports ABSOLUTE deltas from the press point, never per-move increments: an
// increment dropped or doubled by a re-render silently offsets the whole drag.

/** Active gestures, so an unmounting component can end its own (and only its own). */
export interface DragGesture {
  /** Detach immediately — safe to call twice, and after the drag already finished. */
  cancel: () => void
}

export interface DragGestureOptions {
  /** Absolute movement since the press, in px. */
  onMove: (dx: number, dy: number, ev: MouseEvent) => void
  /** Fires once, on mouseup OR on cancel — so cleanup cannot be skipped. */
  onEnd?: () => void
  /** Left button only by default; the maps rely on this to leave right-click to the context menu. */
  button?: number
}

/**
 * Begin a drag from a mousedown. Returns a handle whose `cancel()` detaches the listeners —
 * call it from the component's unmount effect, or a drag interrupted by an unmount keeps
 * listening on `document` forever.
 */
export function beginDragGesture(e: { clientX: number; clientY: number; button?: number; preventDefault?: () => void }, opts: DragGestureOptions): DragGesture | null {
  const wanted = opts.button ?? 0
  if (e.button !== undefined && e.button !== wanted) return null
  e.preventDefault?.()
  const startX = e.clientX
  const startY = e.clientY
  let done = false

  const move = (ev: MouseEvent) => opts.onMove(ev.clientX - startX, ev.clientY - startY, ev)
  const finish = () => {
    if (done) return
    done = true
    document.removeEventListener('mousemove', move)
    document.removeEventListener('mouseup', finish)
    opts.onEnd?.()
  }

  document.addEventListener('mousemove', move)
  document.addEventListener('mouseup', finish)
  return { cancel: finish }
}
