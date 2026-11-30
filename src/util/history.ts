// Generic past/present/future undo stack (audit B10). Pure + immutable (no React/DOM), so it
// is unit-testable and reusable by any OVE-free document type — the Designer today, and future
// work-suite modules (CodonOptimizer, SeqAligner, …) that won't have OVE's history to lean on.
// The React glue (when to coalesce, force re-render, notify onChange) stays in the component;
// only the state transitions live here.

export interface HistoryState<T> {
  past: T[]
  present: T
  future: T[]
}

/** A fresh history with `present` and empty past/future. */
export function initHistory<T>(present: T): HistoryState<T> {
  return { past: [], present, future: [] }
}

/**
 * Set a new present. When `coalesce` is true AND there is history, the new value REPLACES the
 * current present without pushing a new undo step (e.g. every pixel of one drag = one step);
 * otherwise the old present is pushed onto `past`. Either way the redo `future` is cleared.
 */
export function pushHistory<T>(h: HistoryState<T>, next: T, coalesce = false): HistoryState<T> {
  if (coalesce && h.past.length > 0) return { past: h.past, present: next, future: [] }
  return { past: [...h.past, h.present], present: next, future: [] }
}

/** Step back one entry (no-op if there is no past). */
export function undoHistory<T>(h: HistoryState<T>): HistoryState<T> {
  if (h.past.length === 0) return h
  const present = h.past[h.past.length - 1]
  return { past: h.past.slice(0, -1), present, future: [h.present, ...h.future] }
}

/** Step forward one entry (no-op if there is no future). */
export function redoHistory<T>(h: HistoryState<T>): HistoryState<T> {
  if (h.future.length === 0) return h
  const [present, ...rest] = h.future
  return { past: [...h.past, h.present], present, future: rest }
}

/**
 * Take back the newest entry WITHOUT keeping it for redo: a cancelled edit (Escape in a field that wrote while it was typed in) never
 * happened, so it is neither an undo step nor a redo step. No-op if there is no past.
 */
export function discardPresent<T>(h: HistoryState<T>): HistoryState<T> {
  if (h.past.length === 0) return h
  return { past: h.past.slice(0, -1), present: h.past[h.past.length - 1], future: h.future }
}

export const canUndo = <T>(h: HistoryState<T>): boolean => h.past.length > 0
export const canRedo = <T>(h: HistoryState<T>): boolean => h.future.length > 0
