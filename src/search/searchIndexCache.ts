// Persist the parsed library-search index so re-opening the search window is INSTANT instead of
// re-reading and re-parsing every plasmid (user 2026-07-23: the chosen folders rarely change).
//
// Two tiers:
//   • an in-memory cache  -> open/close/open within a session is free (no IndexedDB round-trip)
//   • IndexedDB           -> survives an app restart, so the first open of a new session is instant
//
// Freshness is the user's call: the "Rescan" button rebuilds and overwrites the cache. The cache
// key includes a SCHEMA version, so any change to the record shape invalidates old caches
// automatically rather than deserialising a stale structure.
import type { SearchRecord } from './librarySearch'
import { createIdbStore } from '../util/idbStore'

/**
 * Bump when what a SearchRecord HOLDS changes, in shape or in content, so stored caches from an older
 * build are ignored. It stood at 1 from 23.07.2026 while the content changed three times (whole-app
 * review 22.11.2026): features gained `arrowheadType` (25.10.), names are restored from /dnas_title and
 * /standard_name, and every file that is not .sbd is read as circular (13.11., v2.16.71). An index
 * stored before that was served as it was: a motif across the origin of a file whose LOCUS says linear
 * was found in the editor and not in the library.
 * 2: those three, and the key now follows the folder order (see folderSetKey).
 * 3: saved alignments and designs are no longer records, and a file without bases is unreadable rather than a 0 bp record (whole-app
 *    review, packet 3); an index stored before still held them.
 * 4: a joined feature (`join(...)`, the exons of a CDS) keeps its segments (`locations`); an index stored before held every one as a single range from
 *    its first base to its last, so a Golden Gate product built from it wrote the intron as coding.
 */
const INDEX_SCHEMA = 4

export interface CachedIndex {
  records: SearchRecord[]
  failed: string[]
  /** epoch ms when this index was built (for the "indexed X ago" hint). */
  savedAt: number
}

/** Identity of a chosen folder: native path (Electron) or display name (web handle). */
function folderIdentity(f: unknown): string {
  const o = f as { __nativePath?: string; name?: string }
  return o.__nativePath ?? o.name ?? ''
}

/**
 * A stable key for the folders IN THEIR ORDER, plus schema version. A newline can't occur in a
 * folder path, so it is a safe separator between ids.
 *
 * In order, because a record holds its folder's INDEX (whole-app review 22.11.2026). The key used
 * to sort the ids: folders [A,B] indexed, A removed and added again gives [B,A], which was served
 * the index built for [A,B], and a hit in a file of A was opened from B (the wrong construct where
 * B has a file of that name, an error where it has not). Same rule as the Quick-open file list
 * (io/quickOpenFileCache.ts).
 */
export function folderSetKey(folders: readonly unknown[]): string {
  return `v${INDEX_SCHEMA} ${folders.map(folderIdentity).join('\n')}`
}

// --- in-memory tier ---
let mem: { key: string; index: CachedIndex } | null = null

// --- IndexedDB tier (own DB, so it never collides with quickOpen's handle store / versioning) ---
const DB_NAME = 'seqeditor-search'
const STORE = 'index'

const store = createIdbStore(DB_NAME, STORE)
const idbGet = (key: string) => store.get<CachedIndex>(key)
const idbSet = (key: string, value: CachedIndex) => store.set(key, value)

/** Read a cached index for this folder set: in-memory first, then IndexedDB. null if none. */
export async function loadCachedIndex(key: string): Promise<CachedIndex | null> {
  if (mem && mem.key === key) return mem.index
  try {
    const stored = await idbGet(key)
    if (stored && Array.isArray(stored.records)) {
      mem = { key, index: stored }
      return stored
    }
  } catch {
    /* IndexedDB unavailable (private mode etc.) -> just rebuild */
  }
  return null
}

/** Store a freshly built index (both tiers). `now` is passed in so the caller controls the clock. */
export async function saveCachedIndex(key: string, data: { records: SearchRecord[]; failed: string[] }, now: number): Promise<void> {
  const index: CachedIndex = { records: data.records, failed: data.failed, savedAt: now }
  mem = { key, index }
  try {
    await idbSet(key, index)
  } catch {
    /* not persisted across sessions -> in-memory cache still serves this session */
  }
}
