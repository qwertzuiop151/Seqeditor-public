// Shared modal overlay (audit Section D) — the ONE backdrop + dismiss behaviour behind every
// app dialog (ConfirmDialog, FeedbackDialog, NewEnzymeDialog, EnzymePanel). Before this each
// hand-rolled its own fixed dimmed backdrop with drifting constants and inconsistent behaviour
// (some closed on Escape, some didn't; some on click vs mousedown; NewEnzymeDialog even sat at
// z-index 60). This gives them one look + behaviour; each dialog keeps its own inner card.
//
// Behaviour:
//  - Backdrop click (mousedown DIRECTLY on the backdrop, not bubbled from the card) → onDismiss.
//  - Escape → onDismiss, but ONLY for the TOPMOST overlay (a module stack), so closing a nested
//    dialog (New-enzyme inside the Enzyme panel) doesn't also close the panel underneath.
import { useEffect, useId, useRef, type ReactNode } from 'react'

// LIFO stack of mounted overlay ids; only the last responds to Escape.
const overlayStack: string[] = []

export default function Overlay({
  onDismiss,
  variant = 'center',
  children,
}: {
  onDismiss: () => void
  /** 'center' = vertically centered dialog; 'top' = anchored near the top (large panels). */
  variant?: 'center' | 'top'
  children: ReactNode
}) {
  const id = useId()
  // The place on the stack is taken ONCE, when the overlay mounts, and given up when it unmounts; the dismiss function is read through a
  // ref. With `onDismiss` among the effect's dependencies every re-render of an owner that passes an inline arrow (the Workspace does, and
  // it re-renders by itself every 1.5 s while an alignment or design window is open) took this overlay off the stack and pushed it again,
  // BEHIND a dialog that had opened on top of it: Escape in "New enzyme" then closed the whole Enzymes panel (whole-app review 22.11.2026).
  const dismissRef = useRef(onDismiss)
  dismissRef.current = onDismiss
  useEffect(() => {
    overlayStack.push(id)
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && overlayStack[overlayStack.length - 1] === id) {
        e.stopPropagation()
        dismissRef.current()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      const i = overlayStack.indexOf(id)
      if (i >= 0) overlayStack.splice(i, 1)
    }
  }, [id])

  return (
    <div
      className={variant === 'top' ? 'app-overlay app-overlay--top' : 'app-overlay'}
      role="presentation"
      // Dismiss only when the mousedown lands on the backdrop itself (not bubbled from the card),
      // so a drag/selection that ends outside doesn't close it and inner clicks never do.
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onDismiss()
      }}
    >
      {children}
    </div>
  )
}
