// React binding for beginDragGesture: starts a drag AND guarantees it is torn down if the
// component unmounts while the button is still held. That second half is what every hand-rolled
// copy was missing — they detached only on mouseup, so a window closed mid-drag left `mousemove`
// listeners on `document` for the life of the page.
import { useCallback, useEffect, useRef } from 'react'
import { beginDragGesture, type DragGesture, type DragGestureOptions } from './dragGesture'

/**
 * Returns a `start(event, options)` you call from onMouseDown. Only one gesture is active at a
 * time per component (a second press cancels the first), which is what a mouse can actually do.
 */
export function useDragGesture() {
  const active = useRef<DragGesture | null>(null)

  useEffect(
    () => () => {
      active.current?.cancel()
      active.current = null
    },
    [],
  )

  return useCallback((e: { clientX: number; clientY: number; button?: number; preventDefault?: () => void }, opts: DragGestureOptions) => {
    active.current?.cancel()
    active.current = beginDragGesture(e, {
      ...opts,
      onEnd: () => {
        active.current = null
        opts.onEnd?.()
      },
    })
  }, [])
}
