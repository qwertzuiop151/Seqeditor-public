// issue #36 — persist the chosen "Annotate Primers" oligo tables across sessions (like QuickOpen
// persists its folder set).
//
// WHAT IS STORED (10.11.2026, issue #196 "is there an internal copy that's not updated maybe?", an intermediate copy has no reason to exist):
// for a list that is a FILE the user keeps (an entry with a path), only its SOURCE: name, path, switch. The oligos are read from the file whenever the list is used
// (io/oligoSources.ts) and never from storage, so there is no stored copy that can be stale, parsed by an older reader, or kept when the file cannot be read (// which this file had been breaking since 2.16.51: the parsed copy was still stored and only "refreshed" on top of itself). A list that is a FOLDER keeps its merged parse
// (walking a lab share takes seconds; Rescan reads it again), and so does a list without a path in the web build, where there is no file to read and the copy is all there is.
import type { OligoTableParse } from './oligoTable'

export interface StoredOligoTable {
  name: string
  parse: OligoTableParse
  /** Off = kept in the list but left out of every search (2026-10-11). Tables stored before that
   *  carry no flag and are on. */
  active?: boolean
  /** Set when the entry is a whole FOLDER of oligo tables, merged into one: its identity (the
   *  absolute path natively) and what the scan found. */
  folder?: { key: string; tables: number; skippedFiles: number }
  /** A FILE entry's absolute path, where the packaged app knows it: what is read at every use
   *  (issue #182, #196). */
  path?: string
  /** RUNTIME ONLY, never stored: why the file behind this entry could not be read just now. The entry then holds NO oligos: it is not answered from an older read. */
  readError?: string
}

export const emptyParse = (): OligoTableParse => ({ oligos: [], skipped: 0 })

/** An entry whose oligos live in a FILE (it has a path and is no folder): what is stored of it is the source alone. */
export const hasFileSource = (t: StoredOligoTable): boolean => !t.folder && !!t.path

/** The entry as it is written to storage: a file entry loses its oligos (they are read from the file), and nothing that exists only at runtime is kept. */
export function forStorage(t: StoredOligoTable): StoredOligoTable {
  const { readError: _readError, added: _added, ...rest } = t as StoredOligoTable & { added?: unknown } // `added` is a marker an earlier build wrote; it is dropped, never read
  return hasFileSource(t) ? { ...rest, parse: emptyParse() } : rest
}

/** One identity per entry: a folder by its path, a file by its name (a file and a folder may share
 *  a name). */
export const oligoSourceId = (t: StoredOligoTable): string => (t.folder ? `folder:${t.folder.key}` : t.name)
export const isOligoSourceActive = (t: StoredOligoTable): boolean => t.active !== false

/** A name that is the name of a table FILE (what "Add table…" stores). Anything else without a path and without a folder is a list an older build made by itself. */
export const TABLE_FILE_NAME = /\.(xlsx|csv|tsv|txt)$/i

/**
 * A list an older build kept INSIDE the app, with no file behind it: until 03.11.2026 "Add to oligo tables" put the oligos of a plan into an entry of its own ("Custom cloning
 * oligos"). Since then the oligos go into the user's own file and nothing makes such an entry; the ones that were made are removed when the set is loaded (review of
 * 20.11.2026: this intermediate store was meant to be gone completely). A FILE picked in the web build has no path either, but it has its file name.
 */
export const isAppMadeList = (t: StoredOligoTable): boolean => !t.folder && !t.path && !TABLE_FILE_NAME.test(t.name)

/** A short signature of what a table holds (count and a hash of every name and sequence): two parses are the same table when it is the same. */
export function parseSignature(parse: OligoTableParse): string {
  let h = 2166136261
  for (const o of parse.oligos) {
    const s = `${o.name}\u0000${o.sequence}\u0001`
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  }
  return `${parse.oligos.length}:${(h >>> 0).toString(16)}`
}

/**
 * The entry as the FILE holds it now. THE FILE IS THE TRUTH (03.11.2026: no intermediate store; the Excel list is read anew every time):
 * a read replaces the entry's oligos whole and keeps nothing the file does not hold. Identity, switch and path stay; a failure of an earlier read is gone.
 */
export function entryFromFile(previous: StoredOligoTable, parse: OligoTableParse): StoredOligoTable {
  const { readError: _readError, added: _added, ...rest } = previous as StoredOligoTable & { added?: unknown }
  return { ...rest, parse }
}

const KEY = 'seqeditor.annotatePrimers.tables.v1'

/**
 * The stored SOURCES. A file entry comes back WITHOUT oligos even when an older build stored them with it (they were a copy of the file as it was read last, and could be
 * stale, parsed by an older reader, or all there was when the file could not be read: issue #196); its oligos come only from the file (io/oligoSources.ts).
 */
/** The entries exactly as they are stored (a file entry of an older build still carries its copy here). */
function storedAsWritten(): StoredOligoTable[] {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return []
    const arr = JSON.parse(raw)
    if (!Array.isArray(arr)) return []
    return arr.filter((t) => t && typeof t.name === 'string' && t.parse && Array.isArray(t.parse.oligos)) as StoredOligoTable[]
  } catch {
    return []
  }
}

export function loadStoredOligoTables(): StoredOligoTable[] {
  const stored = storedAsWritten()
  const sources = stored.filter((t) => !isAppMadeList(t)).map((t) => (hasFileSource(t) ? forStorage(t) : t))
  // The copies an older build stored with its file entries, and the lists it kept inside the app, are removed from storage, once, not only ignored: nothing is left that could be
  // read as a list.
  if (sources.length !== stored.length || stored.some((t) => hasFileSource(t) && (t.parse.oligos.length > 0 || 'added' in t))) saveStoredOligoTables(sources)
  return sources
}

export function saveStoredOligoTables(tables: StoredOligoTable[]): void {
  try {
    // A FILE list with NO path that the desktop app does not serve (readError, its oligos blanked at runtime; picked before paths were kept and its file not found beside the
    // other lists, io/oligoSources.ts) keeps its stored copy: it is not served, but it is not destroyed by saving either. Only the switch follows.
    const before = new Map(storedAsWritten().map((t) => [oligoSourceId(t), t]))
    const out = tables.map((t) => {
      const held = !t.folder && !t.path && t.readError ? before.get(oligoSourceId(t)) : undefined
      return held ? { ...forStorage(t), parse: held.parse } : forStorage(t)
    })
    localStorage.setItem(KEY, JSON.stringify(out))
  } catch {
    window.toastr?.warning('Oligo tables could not be stored (too large).', 'Not saved')
  }
}
