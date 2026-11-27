// Where the Workspace finds the bases selected in an open alignment window, so the modules that only need
// a stretch of bases (BLAST) act on it like on a selection in a sequence window (16.11.2026: an alignment
// selection goes straight to the BLAST module). Keyed by the window's PAYLOAD object, like
// alignSessionRegistry: the one object both sides hold. Listeners let the top bar re-render when a
// selection appears or goes (a selection is React state in the panel, not in the editor store).

export interface AlignBasesSelection {
  /** What a module receives: one row's bases, or one FASTA record per selected row (alignSelection.ts). */
  query: string
  /** Bases in it, headers aside. */
  bases: number
  /** How the selection is named on a results page: construct name and positions. */
  title: string
}

const current = new WeakMap<object, AlignBasesSelection>()
const listeners = new Set<() => void>()

export function setAlignSelection(payload: object, sel: AlignBasesSelection | null): void {
  const had = current.get(payload)
  if (!sel && !had) return
  if (sel) current.set(payload, sel)
  else current.delete(payload)
  for (const fn of listeners) fn()
}

export function alignSelectionOf(payload: unknown): AlignBasesSelection | null {
  if (!payload || typeof payload !== 'object') return null
  return current.get(payload) ?? null
}

export function subscribeAlignSelection(fn: () => void): () => void {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}
