// Which constructs were opened last, so Quick-open can lead with them instead of with whatever
// happens to sort first alphabetically (issue #95).
//
// The alphabetical list is a property of the FOLDER, not of the work: on a shared plasmid folder the
// first twelve names are the same every day and are almost never the ones being worked on. What a
// user reaches for is what they had open recently.
//
// Identity is FOLDER KEY + relative path, not the file name: two folders can hold a `pDC128.gb`, and
// `folderIdx` cannot be stored because it shifts as soon as a folder is removed from the set.
//
// Pure functions here; the React hook is the thin part at the bottom.
import { useCallback, useState } from 'react'

const RECENT_KEY = 'seqeditor.quickopen.recent.v1'

/** How many opens are remembered (issue #224: 50, was 20). Beyond this the list stops being "recent" and becomes history. */
export const RECENT_LIMIT = 50

/** How many rows the field of Quick-open lists for a typed text. */
export const TYPED_ROWS = 12

/**
 * How many rows the field lists. A typed text gets `TYPED_ROWS`; with nothing typed the field leads with the recently opened
 * constructs and lists ALL of those that are still in the folders (`recentCount`), so that the list shows as many as the start
 * screen does, and never fewer than `TYPED_ROWS`.
 */
export function rowsToList(query: string, recentCount: number): number {
  return query.trim() === '' ? Math.max(TYPED_ROWS, recentCount) : TYPED_ROWS
}

/** The stored identity of one construct: its folder plus the path within that folder. */
export function recentKey(folderKey: string, rel: string): string {
  // NUL joins the two parts: it cannot occur in a path, so no folder/path pair can collide with
  // another one (same escape trick as pinnedBarItems' knownKey).
  return `${folderKey}\u0000${rel}`
}

/**
 * Put `key` at the front, drop any earlier occurrence, cap the length.
 * Re-opening a construct moves it up rather than adding a second entry.
 */
export function withRecent(recent: string[], key: string): string[] {
  return [key, ...recent.filter((k) => k !== key)].slice(0, RECENT_LIMIT)
}

/**
 * Rank of a key for sorting: 0 = opened most recently, `Infinity` = never opened.
 * Infinity rather than -1 so a plain ascending sort puts unopened constructs last without the
 * caller having to special-case them.
 */
export function recentRank(recent: string[], key: string): number {
  const i = recent.indexOf(key)
  return i < 0 ? Infinity : i
}

/**
 * The items that were opened recently, most recent first, at most `limit` (UI prototype F3: the start screen shows them without a
 * click). A remembered key whose file is not in the list any more (moved, folder removed) is skipped, never shown as a dead row.
 */
export function recentItems<T>(items: readonly T[], recent: readonly string[], keyOf: (item: T) => string, limit: number): T[] {
  if (recent.length === 0 || limit <= 0) return []
  const wanted = new Set(recent)
  const byKey = new Map<string, T>()
  for (const it of items) {
    const k = keyOf(it)
    if (wanted.has(k) && !byKey.has(k)) byKey.set(k, it)
  }
  const out: T[] = []
  for (const k of recent) {
    const it = byKey.get(k)
    if (it !== undefined) out.push(it)
    if (out.length >= limit) break
  }
  return out
}

export function readStoredRecent(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_KEY)
    if (raw == null) return []
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string').slice(0, RECENT_LIMIT) : []
  } catch {
    return [] // unreadable store behaves like "nothing opened yet" rather than breaking the top bar
  }
}

function writeStoredRecent(keys: string[]): void {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(keys))
  } catch {
    /* quota/private mode — the session still works, it just won't be remembered */
  }
}

export interface RecentApi {
  recent: string[]
  /** Record an open. Called only after the file was actually read, never on a failed open. */
  record: (key: string) => void
}

/** The recently-opened list, persisted across sessions. */
export function useRecentConstructs(): RecentApi {
  const [recent, setRecent] = useState<string[]>(() => readStoredRecent())
  const record = useCallback((key: string) => {
    setRecent((prev) => {
      const next = withRecent(prev, key)
      writeStoredRecent(next)
      return next
    })
  }, [])
  return { recent, record }
}
