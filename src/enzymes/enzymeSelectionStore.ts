// Which cut-site enzymes a CONSTRUCT is displayed with, remembered per construct (issue #68:
// the enzymes chosen for display were not saved).
//
// Two things had to be true at once, and the app only managed one of them:
//
//   * A NEW window must not inherit another window's enzymes (FB-32). seedFilterForEditor
//     therefore gives a fresh editor nothing at all — correct, and deliberately so.
//   * Re-opening the SAME construct must bring ITS enzymes back. That half was never built;
//     seedFilterForEditor's own comment said "per-file restore will seed a saved selection here
//     later". Meanwhile the persistence subscription in enzymeFilterController watched only the
//     'main' editor, and every real document window is 'doc-N' — so a selection made in an actual
//     construct was never written anywhere to begin with.
//
// Keying per construct satisfies both: window 2 still starts empty, and the plasmid you set up
// last week comes back the way you left it.
//
// NOT stored in the file. A .gb has nowhere to put it, and .sbd's enzyme block is still unknown
// (oracle worklist E08–E10). This is app-side memory about a construct, which is also the right
// place for it: it is a display preference, not part of the sequence record.

import { readJSON, writeJSON } from '../util/localStore'
import type { FilterEntry } from './enzymeTypes'

const KEY = 'seqeditor.enzymeSelection.byConstruct.v1'

/**
 * How many constructs to remember. Beyond this the least recently used entries are dropped: the
 * store lives in localStorage, which is small and shared, and a library scan can put hundreds of
 * constructs through the app in one session.
 */
export const MAX_REMEMBERED_CONSTRUCTS = 300

interface Entry {
  entries: FilterEntry[]
  /** Last time this construct's selection was written, for the LRU eviction. */
  at: number
}

type Store = Record<string, Entry>

/**
 * Titles that name no particular construct. A window with one of these is not something to
 * remember against — every blank sequence carries the same placeholder.
 */
const PLACEHOLDER_TITLES = new Set(['untitled', 'untitled sequence', 'untitled design'])

/**
 * Identity of a construct for this purpose: its absolute source path when we have one, otherwise
 * its title. A path is stable across renames of the WINDOW and unique across folders; a title is
 * the best available fallback for a file-backed construct opened without a path (a web-build
 * handle). Lower-cased so Windows' case-insensitive paths do not create two entries for one file.
 *
 * Returns '' — i.e. "do not remember" — for a placeholder title. MEASURED, and the reason this
 * check exists: with the title used blindly, two blank windows are both "Untitled sequence", so
 * they share one entry and the SECOND one comes up wearing the first one's enzymes. That is
 * precisely the inheritance FB-32 forbids, reintroduced by the fix for #68. A construct with no
 * identity gets no memory; the moment it is saved to a file it has a path, and gains one.
 */
export function constructKey(sourcePath: string | undefined, title: string): string {
  const path = (sourcePath || '').trim()
  if (path) return path.toLowerCase()
  const name = (title || '').trim().toLowerCase()
  return name && !PLACEHOLDER_TITLES.has(name) ? name : ''
}

function read(): Store {
  return readJSON<Store>(KEY, {})
}

/** The remembered selection for a construct, or null when we have none. */
export function loadConstructSelection(key: string): FilterEntry[] | null {
  if (!key) return null
  const hit = read()[key]
  return hit && Array.isArray(hit.entries) ? hit.entries : null
}

/**
 * Remember this construct's selection. `now` is a parameter so the eviction order is testable
 * without touching the clock.
 */
export function saveConstructSelection(key: string, entries: FilterEntry[], now = Date.now()): void {
  if (!key) return
  const store = read()
  store[key] = { entries, at: now }
  const keys = Object.keys(store)
  if (keys.length > MAX_REMEMBERED_CONSTRUCTS) {
    // Oldest first, drop until we are back at the cap.
    const byAge = keys.sort((a, b) => (store[a].at ?? 0) - (store[b].at ?? 0))
    for (const k of byAge.slice(0, keys.length - MAX_REMEMBERED_CONSTRUCTS)) delete store[k]
  }
  writeJSON(KEY, store)
}

/** Forget one construct (used by the tests; no UI drops a single entry today). */
export function forgetConstructSelection(key: string): void {
  const store = read()
  if (!(key in store)) return
  delete store[key]
  writeJSON(KEY, store)
}

/** How many constructs are currently remembered. */
export function rememberedConstructCount(): number {
  return Object.keys(read()).length
}

/**
 * The enzyme set chosen LAST for any construct, or null when none was ever chosen (UI prototype D1, 28.11.2026). The choice is per
 * construct and starts empty for every newly opened one (FB-32: a new window does not inherit another window's enzymes; 2026-07-14: a
 * clean map by default). So it is never applied by itself: a window without enzymes OFFERS it as one click ("Apply last set").
 */
export function lastChosenSelection(): FilterEntry[] | null {
  let best: Entry | null = null
  for (const e of Object.values(read())) {
    if (!e || !Array.isArray(e.entries) || e.entries.length === 0) continue
    if (!best || (e.at ?? 0) > (best.at ?? 0)) best = e
  }
  return best ? best.entries : null
}
