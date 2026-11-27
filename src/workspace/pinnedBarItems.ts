// Which MODULES the user keeps pinned in the bar (spec: docs/plans/SeqEditor_TopBar-Redesign_Spec.md).
//
// The bar used to grow a button per module on its own, which moved the canvas under it whenever the
// focus changed. The fix is structural: the user decides what sits in the bar, and everything else
// stays reachable in the Tools menu. Since 2026-11-19 every bar item is a module (the display options
// of the sequence view are behind a gear, Enzymes is a module like any other), and pinned modules
// that do not fit one row continue in a second one instead of being left out.
//
// Default when nothing is stored: a curated set (moduleCatalog.ts DEFAULT_PINNED_IDS). It was
// "everything pinned" until 2026-10-09, which could not fit any screen and hid the modules silently.
//
// Pure functions here; the React hook is the thin part at the bottom.
import { useCallback, useEffect, useState } from 'react'
import { DEFAULT_PINNED_IDS } from './moduleCatalog'

const PINNED_KEY = 'seqeditor.topbar.pinned.v1'

/** Modules that went into another module: a stored pin of the old one is a pin of the new one.
 *  The three digest modules became `tool:digest` (issue #206) and the two PCR modules `tool:pcr`, both on 2026-11-19. */
const MERGED_INTO: Record<string, string> = {
  'tool:optimal-digest': 'tool:digest',
  'tool:manual-digest': 'tool:digest',
  'tool:compare-digests': 'tool:digest',
  'tool:pcr-specificity': 'tool:pcr',
  'tool:pcr-region-primers': 'tool:pcr',
}

/**
 * The effective pin list: stored order, minus ids that no longer exist (a module was removed or
 * renamed — mirrors how oligoTableStore filters stale entries). No stored value at all means "all
 * known items", which is NOT the same as an empty list: an empty list is a user who unpinned
 * everything, and that must survive a reload.
 */
export function resolvePinned(stored: string[] | null, known: string[]): string[] {
  // Nothing stored = a new installation: the curated default, in ITS order (the order given
  // on 2026-11-19; until then the registry's order). It was "everything" until 2026-10-09, see
  // DEFAULT_PINNED_IDS for why that changed.
  if (stored == null) return DEFAULT_PINNED_IDS.filter((id) => known.includes(id))
  const knownSet = new Set(known)
  const out: string[] = []
  for (const raw of stored) {
    const id = MERGED_INTO[raw] ?? raw
    if (knownSet.has(id) && !out.includes(id)) out.push(id)
  }
  return out
}

function readStoredPinned(): string[] | null {
  try {
    const raw = localStorage.getItem(PINNED_KEY)
    if (raw == null) return null
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : null
  } catch {
    return null // unreadable store behaves like "never set" rather than crashing the whole chrome
  }
}

function writeStoredPinned(ids: string[]): void {
  try {
    localStorage.setItem(PINNED_KEY, JSON.stringify(ids))
  } catch {
    /* quota/private mode — the session still works, it just won't be remembered */
  }
}

/**
 * Toggle one id. A newly pinned module goes to the END of the bar and the others keep their places.
 *
 * Until 2026-11-19 the whole list was re-sorted into the registry's order on every pin. That was
 * harmless while the default was in that order too; with a default in its own order (and a
 * bar that is the user's) one new pin would have rearranged every button already there.
 */
export function togglePinned(pinned: string[], id: string): string[] {
  if (pinned.includes(id)) return pinned.filter((p) => p !== id)
  return [...pinned, id]
}

export interface PinApi {
  pinned: string[]
  isPinned: (id: string) => boolean
  toggle: (id: string) => void
}

/** Pin state for the given item ids, persisted across sessions. */
export function usePinnedBarItems(known: string[]): PinApi {
  // NUL joins the ids into one comparable key — it cannot occur in an id, so two different id lists
  // can never produce the same key. Escape, not a raw byte (that would make the file binary to git).
  const knownKey =known.join('\u0000')
  const [pinned, setPinned] = useState<string[]>(() => resolvePinned(readStoredPinned(), known))

  // Re-resolve when the set of known items changes (a tool added/removed): newly appeared items
  // should show up for a user who never customised anything.
  useEffect(() => {
    setPinned(resolvePinned(readStoredPinned(), known))
    // Keyed on the JOINED string, not the `known` array: a new array identity every render would
    // re-run this constantly, while the joined key changes exactly when the item set does.
  }, [knownKey])

  const toggle = useCallback(
    (id: string) =>
      setPinned((prev) => {
        const next = togglePinned(prev, id)
        writeStoredPinned(next)
        return next
      }),
    [],
  )

  const isPinned = useCallback((id: string) => pinned.includes(id), [pinned])
  return { pinned, isPinned, toggle }
}
