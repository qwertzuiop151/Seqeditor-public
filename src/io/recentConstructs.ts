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
// What was opened or saved last is not only a construct: a saved assembly (Custom cloning), Modular cloning window, alignment or design is opened by name from the same field (issues #248 and #249, 10.12.2026), so
// the list holds DOCUMENTS too, by their path (`documentKey`), told apart by the extension of the file.
//
// Pure functions here; the React hook is the thin part at the bottom, over one store that every part of the app writes to (the Workspace when it opens or saves a document, the field when it opens a construct).
import { useSyncExternalStore } from 'react'
import { ALIGNMENT_EXT, CLONING_EXT, GOLDEN_GATE_EXT } from './fileTypes'

const RECENT_KEY = 'seqeditor.quickopen.recent.v1'

/** How many opens are remembered (issue #224: 50, was 20; 10.12.2026: 200, constructs and documents together, "make it longer"). Beyond this the list stops being "recent" and becomes history. */
export const RECENT_LIMIT = 200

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

const DESIGN_EXT = '.seqdesign'
/** The documents that are listed beside the constructs: the extension of the file, and what the row calls it. */
const DOCUMENT_KINDS: readonly { ext: string; label: string }[] = [
  { ext: CLONING_EXT, label: 'Assembly' },
  { ext: GOLDEN_GATE_EXT, label: 'Modular cloning' },
  { ext: ALIGNMENT_EXT, label: 'Alignment' },
  { ext: DESIGN_EXT, label: 'Design' },
]

/** What the row of a document calls its kind ("Assembly", "Alignment", "Design", "Modular cloning"), or null where the file is none of these. */
export function documentKindLabel(path: string): string | null {
  const p = path.toLowerCase()
  return DOCUMENT_KINDS.find((k) => p.endsWith(k.ext))?.label ?? null
}

/** The stored identity of a document: its absolute path, behind a control character no folder key starts with. */
export function documentKey(path: string): string {
  return `\u0001doc\u0000${path}`
}
export const isDocumentKey = (key: string): boolean => key.startsWith('\u0001doc\u0000')
/** The path a document key stands for, or null for the key of a construct. */
export const pathOfDocumentKey = (key: string): string | null => (isDocumentKey(key) ? key.slice('\u0001doc\u0000'.length) : null)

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
  /** Take a key out (a document that is no longer there). */
  forget: (key: string) => void
}

// ONE store for the whole app: the field of Quick-open reads it and the Workspace writes to it where a document is opened or saved, which are not the same component. The array is replaced, never
// changed, so that what is cached by its identity (the ranking of Quick-open) sees a change.
let current: string[] | null = null
const listeners = new Set<() => void>()
const read = (): string[] => (current ??= readStoredRecent())
function set(next: string[]): void {
  current = next
  writeStoredRecent(next)
  for (const fn of Array.from(listeners)) fn()
}
export function recordRecentKey(key: string): void {
  set(withRecent(read(), key))
}
export function forgetRecentKey(key: string): void {
  if (read().includes(key)) set(read().filter((k) => k !== key))
}
/** A file at `path` was opened or saved: remembered where it is a document (assembly, Modular cloning, alignment, design), ignored where it is anything else (a construct is remembered by its folder). */
export function noteDocumentFile(path: string | undefined | null): void {
  if (path && documentKindLabel(path)) recordRecentKey(documentKey(path))
}
/** For tests: forget what the store holds in memory and read the storage again. */
export function resetRecentStoreForTests(): void {
  current = null
}
const subscribe = (fn: () => void): (() => void) => {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

/** The recently-opened list, persisted across sessions. */
export function useRecentConstructs(): RecentApi {
  const recent = useSyncExternalStore(subscribe, read, read)
  return { recent, record: recordRecentKey, forget: forgetRecentKey }
}
