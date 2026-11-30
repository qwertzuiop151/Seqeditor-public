// Reading the oligo lists the user keeps as FILES, at the moment they are used. THE FILE IS THE TRUTH (03.11.2026 and again 10.11.2026, issue #196:
// an intermediate copy has no reason to exist): the app keeps no copy of such a list. Until 2.16.57 it stored the parsed list and only "refreshed"
// it on top of itself, and the refresh handed back the STORED entry whenever it could not or did not parse: an entry without a path was never read again, a read that failed was
// swallowed, a file whose bytes matched the previous read returned the stored copy, and a failed save left the stored copy behind the one in memory. Any of the four gave numbers
// and matches computed from a list as it was days earlier (issue #196: the next number was offered from a copy that had not seen oDC312 to oDC329, and from one parsed by the
// reader before 2.16.51, which lost oDC284 of the real list).
//
// Now: what is stored of a file list is its source (oligoTableStore.ts `forStorage`), and every read here starts from the file. The one cache is a MEMO of the parse, keyed by the
// path AND a hash of the file's bytes: it can only answer for bytes that were parsed before, so it cannot be stale, and it never hands out a stored entry. A file that cannot be
// read gives an entry WITHOUT oligos and the reason (`readError`), never an older answer.
import { parseOligoTable, type OligoTableParse } from './oligoTable'
import { TABLE_FILE_NAME, emptyParse, entryFromFile, parseSignature, type StoredOligoTable } from './oligoTableStore'
import { fileErrorText } from './fileErrorText'
import { splitPath } from './splitPath'

export interface SourceRead {
  name: string
  bytes: ArrayBuffer
}
/** Reads the file at an absolute path; throws when it cannot. null where there is no file access at all (the web build). */
export type SourceReader = (path: string) => Promise<SourceRead>

/** What a file entry says when it has no path in the desktop app: there is nothing to read, and the stored copy (a copy of an unknown moment) is not served. */
export const NO_STORED_PATH = 'This table has no stored file location. Adding the file again restores it.'
const NEEDS_DESKTOP = 'Reading a table from its file needs the desktop app.'

/** A hash of the bytes (cyrb53, 53 bits, public domain) and their count: the key under which a parse is remembered. A change of the file changes it. */
export function contentKey(buf: ArrayBuffer): string {
  const b = new Uint8Array(buf)
  let h1 = 0xdeadbeef
  let h2 = 0x41c6ce57
  for (let i = 0; i < b.length; i++) {
    h1 = Math.imul(h1 ^ b[i], 2654435761)
    h2 = Math.imul(h2 ^ b[i], 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return `${b.length}:${(4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16)}`
}

// The parse of the bytes read from a path last time. Memory only, never stored; replaced the moment the bytes differ.
const memo = new Map<string, { key: string; parse: OligoTableParse }>()
/** For tests: forget every remembered parse. */
export function forgetParsedLists(): void {
  memo.clear()
}

/** The reason a file could not be read, in words (the Electron call wraps the system error in a sentence of its own). */
export function explainReadError(path: string, err: unknown): string {
  return fileErrorText(err, 'read', path)
}

/**
 * The stored sources as they are shown BEFORE their files have been read: nothing of a copy is shown. A file list is empty for a moment (its stored form holds no oligos), and a list
 * without a path says why in the desktop app, where its copy is not served (oligoTableStore.ts `loadStoredOligoTables` returns it with the copy it has).
 */
export function unreadSources(stored: StoredOligoTable[], read: SourceReader | null): StoredOligoTable[] {
  return stored.map((t) => (!t.folder && !t.path && read ? { ...t, parse: emptyParse(), readError: NO_STORED_PATH } : t))
}

const folderOf = (p: string): string | null => splitPath(p)[0] || null
const pathIn = (dir: string, name: string) => (/[\\/]$/.test(dir) ? `${dir}${name}` : `${dir}${dir.includes('\\') ? '\\' : '/'}${name}`)

/** The folders the set's lists come from (the folder of every file list with a path, and every folder list): where a list stored without a path is looked for. */
export function listFolders(stored: StoredOligoTable[]): string[] {
  const dirs = stored.map((t) => (t.folder ? t.folder.key : t.path ? folderOf(t.path) : null)).filter((d): d is string => !!d && /[\\/]/.test(d))
  return [...new Set(dirs)]
}

/** The parse of the bytes at `path`, from the memo when they are the bytes parsed last time. */
function parsed(path: string, name: string, bytes: ArrayBuffer): OligoTableParse {
  const key = contentKey(bytes)
  const held = memo.get(path)
  if (held && held.key === key) return held.parse
  const parse = parseOligoTable(name, bytes)
  memo.set(path, { key, parse })
  return parse
}

/**
 * A FILE list stored without a path (picked before the app kept paths) is looked for under its own name in the folders the set's other lists come from (review of 20.11.2026:
 * "oJF_oligo_list.xlsx" had been stored that way and lay beside the oDC list, while Rescan asked for it to be added again). Found in exactly one folder: that is its file, and the
 * entry carries the path from now on. Found in several: which one is not guessed, they are named. Found nowhere: NO_STORED_PATH.
 */
async function locate(t: StoredOligoTable, dirs: string[], read: SourceReader): Promise<StoredOligoTable> {
  const hits: Array<{ path: string; name: string; bytes: ArrayBuffer }> = []
  for (const dir of dirs) {
    const path = pathIn(dir, t.name)
    try {
      hits.push({ path, ...(await read(path)) })
    } catch {
      // not in this folder
    }
  }
  if (hits.length === 1) return entryFromFile({ ...t, path: hits[0].path }, parsed(hits[0].path, hits[0].name, hits[0].bytes))
  if (hits.length > 1) return { ...t, parse: emptyParse(), readError: `This table has no stored file location, and a file of its name is in several folders (${hits.map((h) => h.path).join('; ')}). Adding one of them chooses it.` }
  return { ...t, parse: emptyParse(), readError: NO_STORED_PATH }
}

/**
 * One entry, read from its file now. Never throws. A folder is returned as it is (it is read by its scan). An entry with a path gets exactly what the file holds, or NO oligos and a
 * `readError`. An entry without a path is looked for in `dirs` (see `locate`) and is unreadable when it is not found there (the stored copy is not served); in the web build, which
 * has no file access at all, the copy is all there is.
 */
export async function readFileEntry(t: StoredOligoTable, read: SourceReader | null, dirs: string[] = []): Promise<StoredOligoTable> {
  if (t.folder) return t
  if (!t.path) return read && dirs.length && TABLE_FILE_NAME.test(t.name) ? locate(t, dirs, read) : unreadSources([t], read)[0]
  if (!read) return { ...t, parse: emptyParse(), readError: NEEDS_DESKTOP }
  try {
    const { name, bytes } = await read(t.path)
    return entryFromFile(t, parsed(t.path, name, bytes))
  } catch (err) {
    return { ...t, parse: emptyParse(), readError: explainReadError(t.path, err) }
  }
}

/** Every entry of the stored set, the file entries read from their files (concurrently). Folders and, in the web build, entries without a path are returned as stored. */
export function readSources(stored: StoredOligoTable[], read: SourceReader | null): Promise<StoredOligoTable[]> {
  const dirs = listFolders(stored)
  return Promise.all(stored.map((t) => readFileEntry(t, read, dirs)))
}

/** The file lists that had no path in `stored` and got one by this read (found beside the other lists): name and path, so the path can be stored. */
export function locatedPaths(stored: StoredOligoTable[], read: StoredOligoTable[]): Map<string, string> {
  return new Map(read.flatMap((t, i) => (!t.folder && t.path && !stored[i]?.path ? [[t.name, t.path] as [string, string]] : [])))
}

/** Whether two sets show the same thing (same sources, same switches, same oligos), so a read that found nothing new does not re-render every window. */
export function sameEntries(a: StoredOligoTable[], b: StoredOligoTable[]): boolean {
  if (a.length !== b.length) return false
  return a.every((x, i) => {
    const y = b[i]
    if (x.name !== y.name || x.path !== y.path || x.active !== y.active || x.readError !== y.readError) return false
    if (JSON.stringify(x.folder) !== JSON.stringify(y.folder)) return false
    if (x.parse === y.parse) return true
    return x.parse.oligos.length === y.parse.oligos.length && x.parse.skipped === y.parse.skipped && x.parse.sheetName === y.parse.sheetName && parseSignature(x.parse) === parseSignature(y.parse)
  })
}

/** What identifies a stored set as a set of SOURCES (names, paths, folders, switches): two reads of the same key read the same files. */
export function sourcesKey(stored: StoredOligoTable[]): string {
  return JSON.stringify(stored.map((t) => [t.name, t.path ?? null, t.folder?.key ?? null, t.active !== false]))
}

let inFlight: { key: string; promise: Promise<StoredOligoTable[]> } | null = null
/**
 * Concurrent readers of the SAME sources share one read; a reader of other sources starts its own. Shared by key and not merely "whatever is in flight" (issue #197 review,
 * 11.11.2026): a read that started before a list was added resolves to the set WITHOUT it, and a window that had added the list and asked again while that read was still
 * running was handed the older set and showed it (the added list gone, its oligos with it, until the next focus). On a slow share a read is in flight for seconds.
 */
export function shareRead(key: string, start: () => Promise<StoredOligoTable[]>): Promise<StoredOligoTable[]> {
  if (inFlight && inFlight.key === key) return inFlight.promise
  const promise = start().finally(() => {
    if (inFlight && inFlight.promise === promise) inFlight = null
  })
  inFlight = { key, promise }
  return promise
}

/** A read of the lists that took this long is worth a line in the next report. */
export const SLOW_READ_MS = 1500

/**
 * What a read of the lists has to say for a report, or '' when there is nothing: each list that could not be read with its reason, and a read that took long. The app keeps this
 * line with its error log (io/errorLog.ts), so a report written after "the button was blocked" carries what the lists did (issue #197: the report had one sentence and no cause).
 */
export function readProblems(entries: StoredOligoTable[], ms: number): string {
  const failed = entries.filter((t) => !t.folder && t.readError).map((t) => `${t.name}: ${t.readError}`)
  const parts: string[] = []
  if (failed.length) parts.push(`not read: ${failed.join('; ')}`)
  if (ms >= SLOW_READ_MS) parts.push(`the read took ${Math.round(ms)} ms`)
  return parts.length ? `Oligo tables, ${parts.join('; ')}` : ''
}
