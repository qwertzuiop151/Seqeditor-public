// BL-21 — both custom maps need a NON-passive native 'wheel' listener: React's onWheel is
// passive, so preventDefault() is ignored and Ctrl+wheel would zoom the browser instead of
// the map. Each map had the identical attach/detach scaffold + a ref latch (the map's root
// <div> is re-created when seqLen crosses 0, so the listener must re-attach; the handler is
// held in a ref so it always sees current zoom/rotation state without re-attaching per frame).
//
// Returns the handler ref: the caller assigns `ref.current = onWheel` during render, AFTER
// the map's own early return / geometry is computed. `deps` control re-attachment (pass the
// values that change the root element — seqLen, and for the linear map its width).
import { useEffect, useRef, type DependencyList, type MutableRefObject, type RefObject } from 'react'

export function useNonPassiveWheel(
  ref: RefObject<HTMLElement | null>,
  deps: DependencyList,
): MutableRefObject<(e: WheelEvent) => void> {
  const handlerRef = useRef<(e: WheelEvent) => void>(() => {})
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const handler = (e: WheelEvent) => handlerRef.current(e)
    el.addEventListener('wheel', handler, { passive: false })
    // The dep list is the CALLER's, passed through on purpose — this hook cannot know when the
    // element needs re-binding. `ref` is stable and the handler is read through handlerRef, so
    // nothing else belongs here.
    return () => el.removeEventListener('wheel', handler)
  }, deps)
  return handlerRef
}
