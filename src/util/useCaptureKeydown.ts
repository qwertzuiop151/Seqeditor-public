// Attach a CAPTURE-phase window keydown listener that runs BEFORE OVE's own hotkey handlers
// (blueprint useHotkeys on the React root / Combokeys on the editor node), so a handler can
// preventDefault + stopImmediatePropagation to preempt them. DocPane uses this twice (FB-17
// keyboard-delete confirm, FB-29 Ctrl+F find); both had the identical add/remove scaffold.
//
// The scaffold is shared — NOT the gate: each handler keeps its own guards (focused window,
// in-pane target, editable-field skip, selection checks) and decides whether to preventDefault.
// The latest handler is held in a ref, so the listener attaches once and always sees fresh
// closure state without re-binding.
import { useEffect, useRef } from 'react'

export function useCaptureKeydown(handler: (e: KeyboardEvent) => void): void {
  const latest = useRef(handler)
  latest.current = handler
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => latest.current(e)
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])
}
