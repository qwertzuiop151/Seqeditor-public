// Close-on-outside-click, in ONE place. Promoted out of TopBar, which already had the correct
// version, after four other components (ViewMenu, TranslationControls, FolderPlasmidSearch,
// QuickOpen) had each hand-rolled the same effect — every one of them subtly free to drift on
// whether it listens while closed, and on mousedown vs click.
//
// NOT the same thing as `clickShiftProbe`, which deliberately listens in the CAPTURE phase to
// observe clicks nothing else can intercept. That one stays separate on purpose.
import { useEffect, useRef } from 'react'

/**
 * Call `close` when a mousedown lands outside `ref`. Only listens while `open` — a closed menu
 * has no business holding a document-level listener.
 *
 * `close` may be an inline arrow: it is held in a ref, so a new function identity each render
 * does not re-subscribe the listener.
 */
export function useOutsideClose(ref: React.RefObject<HTMLElement | null>, open: boolean, close: () => void) {
  const closeRef = useRef(close)
  closeRef.current = close
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) closeRef.current()
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [ref, open])
}
