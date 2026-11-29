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
//
// STORED IN CHUNKS (29.11.2026): a folder set of 20,000 files is an index of about 200 MB in memory. Stored as ONE value, IndexedDB copied it on the main
// thread in one piece, 396 ms when it was saved and 319 ms when the next session loaded it (packaged app, a whole drive as the folder set), both at a moment
// the user had not asked for anything. Now the index is a small head (when, what failed, how many chunks) and chunks of a few hundred records, written and
// read one after another in one transaction (idbStore setMany/getMany), so each chunk is copied in a task of its own.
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
 * 5: stored as a head and chunks (above); the one value of schema 4 is deleted when the same folder set is stored again.
 */
const INDEX_SCHEMA = 5

/** A chunk holds at most this many records, and is closed once it holds this many bases (a genome is one record of millions of bases). */
const CHUNK_RECORDS = 250
const CHUNK_BASES = 2_000_000

export interface CachedIndex {
  records: SearchRecord[]
  failed: string[]
  /** epoch ms when this index was built (for the "indexed X ago" hint). */
  savedAt: number
}

/** What is stored under the key of a folder set: the index without its records, which are in `chunks` chunks under `chunkKey(key, i)`. */
interface StoredHead {
  savedAt: number
  failed: string[]
  chunks: number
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

/** The key of chunk `i` of the index stored under `key`. A NUL is in no folder path or name, so no folder set has this as its own key. */
export const chunkKey = (key: string, i: number) => `${key}\u0000${i}`
/** The key the same folder set had in schema 4, whose one value is deleted when the set is stored in chunks. */
const schema4Key = (key: string) => key.replace(/^v\d+ /, 'v4 ')

/** The records cut into chunks (see CHUNK_RECORDS, CHUNK_BASES); an empty index is one empty chunk. */
function chunksOf(records: SearchRecord[]): SearchRecord[][] {
  const chunks: SearchRecord[][] = [[]]
  let bases = 0
  for (const r of records) {
    let last = chunks[chunks.length - 1]
    if (last.length && (last.length >= CHUNK_RECORDS || bases >= CHUNK_BASES)) {
      chunks.push((last = []))
      bases = 0
    }
    last.push(r)
    bases += r.sequence.length
  }
  return chunks
}

/** The entries that store `index` under `key`: the chunks, then the head (written last; the transaction makes them one write anyway). Also for tests that put a stored index in place. */
export function storedIndexEntries(key: string, index: CachedIndex): Array<[string, unknown]> {
  const chunks = chunksOf(index.records)
  const head: StoredHead = { savedAt: index.savedAt, failed: index.failed, chunks: chunks.length }
  return [...chunks.map((records, i): [string, unknown] => [chunkKey(key, i), records]), [key, head]]
}

// --- in-memory tier ---
let mem: { key: string; index: CachedIndex } | null = null

// --- IndexedDB tier (own DB, so it never collides with quickOpen's handle store / versioning) ---
const DB_NAME = 'seqeditor-search'
const STORE = 'index'

const store = createIdbStore(DB_NAME, STORE)

const isHead = (v: unknown): v is StoredHead => !!v && typeof v === 'object' && Number.isInteger((v as StoredHead).chunks) && Array.isArray((v as StoredHead).failed)

/** Read a cached index for this folder set: in-memory first, then IndexedDB. null if none, or if a chunk is missing. */
export async function loadCachedIndex(key: string): Promise<CachedIndex | null> {
  if (mem && mem.key === key) return mem.index
  try {
    const head = await store.get<StoredHead>(key)
    if (!isHead(head)) return null
    const chunks = await store.getMany<SearchRecord[]>(Array.from({ length: head.chunks }, (_, i) => chunkKey(key, i)))
    const records: SearchRecord[] = []
    for (const chunk of chunks) {
      if (!Array.isArray(chunk)) return null
      for (const r of chunk) records.push(r)
    }
    const index: CachedIndex = { records, failed: head.failed, savedAt: head.savedAt }
    mem = { key, index }
    return index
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
    const before = await store.get<StoredHead>(key)
    const entries = storedIndexEntries(key, index)
    const chunks = entries.length - 1
    // chunks of an earlier, larger index of the set, and the one value of schema 4
    const stale = Array.from({ length: Math.max(0, (isHead(before) ? before.chunks : 0) - chunks) }, (_, i) => chunkKey(key, chunks + i))
    if (schema4Key(key) !== key) stale.push(schema4Key(key))
    await store.setMany(entries, stale)
  } catch {
    /* not persisted across sessions -> in-memory cache still serves this session */
  }
}
