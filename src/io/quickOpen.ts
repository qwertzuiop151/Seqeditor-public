// FB-14 — Quick-open by name. Pick the lab's shared plasmid folder ONCE via the File
// System Access API; the directory handle is persisted in IndexedDB, so afterwards you
// just type a construct name and open it. Works in Electron's Chromium and the web build
// — no backend, no IPC.
//
// The name-matching logic (matchFiles) is PURE and unit-tested; the folder-handle /
// permission / file-reading glue touches browser-only APIs and is exercised live.
import { SUPPORTED_EXTS } from './fileTypes'
import { createIdbStore } from '../util/idbStore'
import { errorTextOf } from './fileErrorText'
import { isDialogOnItsWay, watchDialog } from './dialogWatch'
import { quickOpenFolderListKey } from './quickOpenFileCache'

// Extensions Quick-open will surface. Derived from the app's supported-formats source (B8)
// but WITHOUT `.txt`: Quick-open lists a whole folder tree recursively, and `.txt` is far
// too generic — every readme/log/grammar file would flood the picker (real plasmids are
// .sbd/.gb/.gbk/.fasta). A raw-text sequence stays openable via drag-drop / the file dialog
// (OPEN_ACCEPT keeps `.txt`); it's just not auto-listed here.
export const QUICKOPEN_EXTS = SUPPORTED_EXTS.filter((e) => e !== '.txt')

/** The final path segment of a (possibly sub-foldered) relative path, e.g. "A/B/x.gb" → "x.gb".
 *  The dropdown shows this (just the filename); the full relative path is the open identifier. */
export function leaf(p: string): string {
  const i = p.lastIndexOf('/')
  return i >= 0 ? p.slice(i + 1) : p
}
function baseName(fileName: string): string {
  const f = leaf(fileName)
  const dot = f.lastIndexOf('.')
  return dot > 0 ? f.slice(0, dot) : f
}

const isKnownExt = (name: string) => {
  const lower = name.toLowerCase()
  return QUICKOPEN_EXTS.some((e) => lower.endsWith(e))
}

/** ONE collator for every name comparison. `a.localeCompare(b, undefined, {…})` builds its collator
 *  anew on each call; with it, ranking 5000 files cost 180 ms per keystroke (whole-app review 22.11.2026). */
const NAME_ORDER = new Intl.Collator(undefined, { sensitivity: 'base' })

/** Generic ranker over items carrying a file-name: known extensions only; the file named in full
 *  first, then the names that ARE the typed text, then prefix matches, then substring, alphabetical
 *  by base name within each. Empty query lists all (sorted).
 *
 *  `rankOf` (issue #95) orders the EMPTY-QUERY list only: lower ranks first, `Infinity` for items
 *  that carry no rank, alphabetical within a rank. It deliberately does NOT apply once something has
 *  been typed — a typed query is a statement about the name, and letting recency outrank a prefix
 *  match there would move the construct being searched for down the list.
 *
 *  ONE PASS, NO SORT (whole-app review 22.11.2026). The whole list used to be sorted to show 12 rows,
 *  with the rank asked twice per comparison. Each item's rank is now worked out once, and only the
 *  `limit` best rows are kept in order: an item that is not better than the worst row kept costs one
 *  comparison. */
function rankByName<T>(items: T[], nameOf: (t: T) => string, query: string, limit: number, rankOf?: (t: T) => number): T[] {
  // Names are compared WITHOUT their extension, so a whole file name pasted with it ("pGGA001.gbk")
  // matched nothing (issue #173). A trailing known extension on the query is dropped the same way.
  const typed = query.trim().toLowerCase()
  const q = isKnownExt(typed) ? baseName(typed) : typed
  interface Row {
    item: T
    rank: number
    base: string
    name: string
  }
  // Ties go by the FILE name, then by the path: the folder a file lies in must not decide whether it
  // is among the rows (`Vectors/pDC1.gb` was cut off behind twelve `Archive/pDC1x.gb`).
  const order = (a: Row, b: Row) => (a.rank === b.rank ? 0 : a.rank - b.rank) || NAME_ORDER.compare(a.base, b.base) || NAME_ORDER.compare(a.name, b.name)
  const best: Row[] = []
  for (const item of items) {
    const name = nameOf(item)
    if (!isKnownExt(name)) continue
    const base = baseName(name)
    let rank = 0
    if (q) {
      const lower = base.toLowerCase()
      const at = lower.indexOf(q)
      if (at < 0) continue
      // The file named in full, then every file of exactly that name, then prefix, then substring.
      // A name that IS the typed text used to share its rank with all that merely start with it.
      rank = leaf(name).toLowerCase() === typed ? 0 : lower === q ? 1 : at === 0 ? 2 : 3
    } else if (rankOf) rank = rankOf(item)
    const row: Row = { item, rank, base, name }
    if (best.length >= limit && order(row, best[best.length - 1]) >= 0) continue
    // behind every row it does not beat, so equal rows keep the order they came in
    let lo = 0
    let hi = best.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (order(row, best[mid]) < 0) hi = mid
      else lo = mid + 1
    }
    best.splice(lo, 0, row)
    if (best.length > limit) best.pop()
  }
  return best.map((r) => r.item)
}

/**
 * Autocomplete match: given the folder's file names and a typed query, return the
 * openable files (known extensions only), ranked — prefix matches first, then
 * substring, then alphabetical. Empty query lists everything (sorted). Pure + testable.
 */
export function matchFiles(fileNames: string[], query: string, limit = 12): string[] {
  return rankByName(fileNames, (n) => n, query, limit)
}

/** A file found under one of the selected folders (FB-25 multi-folder): the folder it came
 *  from (index into the folders array) plus its POSIX-relative path within that folder. */
export interface QuickOpenFile {
  folderIdx: number
  folderName: string
  rel: string
}

/**
 * The files in hand, for a folder set that has just changed: a file carries its folder's INDEX, and
 * the index means another folder (or none) as soon as a folder is removed or the set is reordered.
 * `from` and `to` are the folder identities (`folderKey`) before and after, in order. Files of a
 * folder that is no longer in the set are dropped; the others get the index their folder has now.
 * Whole-app review 22.11.2026: until the next walk landed, the list offered the removed folder's
 * files and opened the others from the wrong folder, or not at all and without a word.
 */
export function remapFolderFiles(files: QuickOpenFile[], from: readonly string[], to: readonly string[]): QuickOpenFile[] {
  if (from.length === to.length && from.every((k, i) => k === to[i])) return files
  const now = new Map(to.map((k, i) => [k, i]))
  const out: QuickOpenFile[] = []
  for (const f of files) {
    const idx = now.get(from[f.folderIdx])
    if (idx !== undefined) out.push(idx === f.folderIdx ? f : { ...f, folderIdx: idx })
  }
  return out
}

/** Multi-folder autocomplete: same ranking as matchFiles, over files tagged with their folder.
 *  `rankOf` puts recently opened constructs at the top of the untyped list (issue #95). */
export function matchFolderFiles(
  files: QuickOpenFile[],
  query: string,
  limit = 12,
  rankOf?: (f: QuickOpenFile) => number,
): QuickOpenFile[] {
  return rankByName(files, (f) => f.rel, query, limit, rankOf)
}

// --- File System Access API glue (browser-only) ---

// Minimal typings (showDirectoryPicker + handle permission API are not in the default
// TS DOM lib here — mirror the pattern used for showSaveFilePicker in saveGenbank.ts).
interface FsHandle {
  kind: 'file' | 'directory'
  name: string
}
interface FsFileHandle extends FsHandle {
  kind: 'file'
  getFile(): Promise<File>
}
export interface FsDirHandle extends FsHandle {
  kind: 'directory'
  values(): AsyncIterableIterator<FsFileHandle | FsDirHandle>
  getFileHandle(name: string): Promise<FsFileHandle>
  getDirectoryHandle(name: string): Promise<FsDirHandle>
  queryPermission?(opts: { mode: 'read' | 'readwrite' }): Promise<PermissionState>
  requestPermission?(opts: { mode: 'read' | 'readwrite' }): Promise<PermissionState>
}
type DirPicker = (opts?: { mode?: 'read' | 'readwrite'; id?: string }) => Promise<FsDirHandle>

// FB-27 — native (Electron) backend. `window.seqEditorNative` is exposed by
// electron/preload.cjs ONLY in the packaged/Electron app; absent in the web build.
interface NativeBridge {
  pickFolder(): Promise<string | null>
  listFolder(dir: string, exts: readonly string[], scanId?: string): Promise<FolderScan>
  /** The progress of a walk started with a scan id (UI prototype c); returns the unsubscribe. Absent in builds before it. */
  onListProgress?(cb: (scanId: string, p: { found: number; dirs: number; files: string[] }) => void): () => void
  readFile(dir: string, name: string): Promise<{ name: string; data: ArrayBuffer; path?: string }>
}

/** issue #33: absolute source path tagged onto a natively-opened File (File.path was removed in
 *  Electron ≥32), so a later plain Save can write straight back to it with no prompt. */
export function taggedSourcePath(file: File): string | undefined {
  return (file as { __srcPath?: string }).__srcPath
}
function nativeBridge(): NativeBridge | undefined {
  return typeof window === 'undefined' ? undefined : (window as unknown as { seqEditorNative?: NativeBridge }).seqEditorNative
}

// A native folder reference: a minimal handle-shaped object carrying the absolute path,
// so the rest of quick-open treats it interchangeably with an FS Access dir handle.
interface NativeDirRef {
  kind: 'directory'
  name: string
  __nativePath: string
}
function isNative(ref: QuickOpenFolder): ref is NativeDirRef {
  return '__nativePath' in ref && typeof (ref as NativeDirRef).__nativePath === 'string'
}
function folderDisplayName(p: string): string {
  return p.split(/[\\/]/).filter(Boolean).pop() ?? p
}

/** The folder ref of an absolute path (Electron): what the folder dialog returns, and what "Add <folder> as plasmid folder" adds without a dialog
 *  (UI prototype e). One definition for both. */
export function nativeFolderRef(p: string): NativeDirRef {
  return { kind: 'directory', name: folderDisplayName(p), __nativePath: p }
}

/** A chosen folder — either an FS Access dir handle (web) or a native path ref (Electron). */
export type QuickOpenFolder = FsDirHandle | NativeDirRef

/** The folder at an absolute path, where the packaged app can read one without a dialog; null in
 *  the web build (a browser grants folders only through its picker). Used to re-read a source
 *  stored by path (issue #182). */
export function nativeFolderAt(path: string): QuickOpenFolder | null {
  if (!nativeBridge() || !path) return null
  return { kind: 'directory', name: folderDisplayName(path), __nativePath: path }
}

export function isQuickOpenSupported(): boolean {
  return typeof window !== 'undefined' && (!!nativeBridge() || 'showDirectoryPicker' in window)
}

// --- tiny IndexedDB store for the directory handle (structured-cloneable) ---

const DB_NAME = 'seqeditor'
const STORE = 'handles'
// FB-25: MULTIPLE folders — one array of chosen folders (native path refs and/or FS Access
// handles; both are structured-cloneable). The two legacy single-folder keys are read once
// for migration so an existing pick isn't lost.
// The GENERAL set (Quick-open, Search library, the digest comparator). A module with its own set (Golden Gate assembly) passes its own key.
export const FOLDERS_KEY = 'plasmidFolders'
const LEGACY_HANDLE_KEY = 'plasmidFolder'
const LEGACY_NATIVE_PATH_KEY = 'plasmidFolderPath'

// Own database, separate from the search index cache on purpose (that one must be clearable
// without losing the user's folder grants). The WRAPPER is shared — util/idbStore.
const store = createIdbStore(DB_NAME, STORE)
const idbGet = <T,>(key: string) => store.get<T>(key)
const idbSet = (key: string, value: unknown) => store.set(key, value)

/** Show the folder picker and return ONE chosen folder (null on cancel). Does NOT persist —
 * the caller appends it to its folder list and calls savePlasmidFolders. Uses the native
 * (Electron) backend when present — no browser folder restrictions — else FS Access. */
export async function pickPlasmidFolder(storeKey: string = FOLDERS_KEY): Promise<QuickOpenFolder | null> {
  const nb = nativeBridge()
  if (nb) {
    // Already on its way (a slow Windows dialog): a second click asks for nothing (issue #221).
    if (isDialogOnItsWay('folder')) return null
    // Watched like every file dialog (issue #218: the folder dialog appeared late on institute PCs,
    // and this one was the only dialog that left no record of it).
    const watch = watchDialog('folder', 'native')
    let p: string | null
    try {
      p = await nb.pickFolder()
    } catch (err) {
      watch.failed(errorTextOf(err))
      throw err
    }
    if (!p) {
      watch.cancelled()
      return null
    }
    watch.picked(1, 'folder')
    return nativeFolderRef(p)
  }
  const picker = (window as unknown as { showDirectoryPicker?: DirPicker }).showDirectoryPicker
  if (!picker) {
    window.toastr?.error('This build does not support folder selection.', 'Not supported')
    return null
  }
  try {
    // the browser remembers the last location per picker id: a module with its own folder set has its own
    return await picker({ mode: 'read', id: storeKey === FOLDERS_KEY ? 'seqeditor-plasmids' : `seqeditor-${storeKey}`.slice(0, 32) })
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') return null
    window.toastr?.error(errorTextOf(err), 'Folder selection failed')
    return null
  }
}

/** All persisted folders (FB-25) of one set (the general one unless a key is given). Empty array if none. Migrates a single legacy pick. */
export async function getStoredPlasmidFolders(storeKey: string = FOLDERS_KEY): Promise<QuickOpenFolder[]> {
  try {
    const arr = await idbGet<QuickOpenFolder[]>(storeKey)
    // A stored set, EMPTY included, is the user's answer. Read as "nothing stored", an empty set brought the legacy single folder
    // back on every start after the last chip was removed (whole-app review, packet 3); the migration runs only for a profile that
    // never stored a set.
    if (Array.isArray(arr)) return arr
    // a module's OWN set starts empty: the general folders are not carried over into it
    if (storeKey !== FOLDERS_KEY) return []
    // one-time migration from the pre-FB-25 single-folder keys
    const nb = nativeBridge()
    if (nb) {
      const p = await idbGet<string>(LEGACY_NATIVE_PATH_KEY)
      return p ? [{ kind: 'directory', name: folderDisplayName(p), __nativePath: p }] : []
    }
    const h = await idbGet<FsDirHandle>(LEGACY_HANDLE_KEY)
    return h ? [h] : []
  } catch {
    return []
  }
}

/** Persist the whole folder list (best-effort — a failed store must not break the session). */
export async function savePlasmidFolders(folders: QuickOpenFolder[], storeKey: string = FOLDERS_KEY): Promise<void> {
  try {
    await idbSet(storeKey, folders)
  } catch {
    /* not persisted — still works this session */
  }
}

// (A back-compat single-folder accessor lived here for the Compare-digests folder search. That
// view now reads the whole shared folder set through useFolderSet, so nothing wanted "just the
// first folder" any more — removed 2026-07-25.)

/**
 * Ensure read permission on a stored handle. After a reload the browser needs a fresh
 * grant, which requires a user gesture — call this from a click handler.
 */
/** Non-prompting read check for the restore-on-mount path (no user gesture available):
 * native folders are always readable; FS Access handles only when already granted. */
export async function hasReadPermission(handle: QuickOpenFolder): Promise<boolean> {
  if (isNative(handle)) return true
  if (!handle.queryPermission) return true
  return (await handle.queryPermission({ mode: 'read' })) === 'granted'
}

export async function ensureReadPermission(handle: QuickOpenFolder): Promise<boolean> {
  if (isNative(handle)) return true // native fs has no browser permission gate
  if (!handle.queryPermission || !handle.requestPermission) return true
  if ((await handle.queryPermission({ mode: 'read' })) === 'granted') return true
  return (await handle.requestPermission({ mode: 'read' })) === 'granted'
}

// Bound the web-side walk too (mirrors the native caps) so a giant granted directory can't hang.
// Keep these in step with LIMITS in electron/quickOpenFs.cjs. One set of limits: every walk is the
// whole walk (there is no quick scan and no "Scan fully" any more, see quickOpenFs.cjs).
const WEB_LIMITS = { entries: 500000, depth: 32, dirs: 2000000, ms: 600000 }

/** Which safety cap stopped a folder walk; `unreadable` when the folder itself could not be listed at
 *  all (share offline, drive unplugged, folder renamed). Whole-app review 22.11.2026: that came back
 *  as an EMPTY folder scanned completely, so Quick-open said there were no sequence files and Search
 *  library stored the index without that folder's constructs. */
export type ScanStopReason = 'time' | 'entries' | 'dirs' | 'depth' | 'unreadable'

/** A folder walk's result. `truncated` ⇒ files were MISSED — never present this as a complete list. */
export interface FolderScan {
  files: string[]
  truncated: boolean
  reason: ScanStopReason | null
}

/**
 * Progress of a walk that is still running (UI prototype c, 28.11.2026: the user saw nothing happen while a folder was read). `found` = sequence
 * files so far over all folders of the walk; `files` = the ones found since the last report, so a caller can already offer them.
 */
export interface FolderScanProgress {
  found: number
  files: QuickOpenFile[]
}

/** The one wording of a running folder walk (the start screen's chip and field, Search library, the Digest picker; a project rule). */
export function folderScanProgressText(found: number): string {
  return `Indexing folder: ${found.toLocaleString('en-US')} sequence file${found === 1 ? '' : 's'} found`
}
/** The one wording of the reading of the listed files (Search library builds its index from their contents after the walk). */
export function folderReadProgressText(done: number, total: number): string {
  return `Reading sequence files: ${done.toLocaleString('en-US')} of ${total.toLocaleString('en-US')}`
}
/** The one wording of a finished walk's count. */
export function folderScanDoneText(count: number): string {
  return `${count.toLocaleString('en-US')} sequence file${count === 1 ? '' : 's'}`
}

/** Multi-folder walk: files tagged with their folder, plus which folders came back incomplete. */
export interface FolderFilesScan {
  files: QuickOpenFile[]
  truncated: boolean
  reason: ScanStopReason | null
  /** Names of the folders that were cut short — so the message can point at the culprit. */
  truncatedFolders: string[]
  /** Those of them that could not be listed at all: they are named as unreadable, not as cut short. */
  unreadableFolders?: string[]
}

/** What the incomplete-list notice needs of a walk. */
export interface ScanCompleteness {
  truncated: boolean
  reason: ScanStopReason | null
  truncatedFolders: string[]
  unreadableFolders?: string[]
}

const namedOrCounted = (names: string[]): string => (names.length === 1 ? `“${names[0]}”` : `${names.length} folders`)

/**
 * The sentence of the incomplete-list notice, '' for a complete list.
 *
 * A folder that could NOT BE READ is named as that (22.11.2026): it used to share the wording
 * of a walk that hit a limit, "the scan stopped early in “Share”", which says the scan ran and was
 * cut short, about a folder that was never listed.
 */
export function scanNoticeText(scan: ScanCompleteness | null): string {
  if (!scan?.truncated) return ''
  const unreadable = scan.unreadableFolders ?? (scan.reason === 'unreadable' ? scan.truncatedFolders : [])
  const cutShort = scan.truncatedFolders.filter((n) => !unreadable.includes(n))
  const parts: string[] = []
  if (unreadable.length) parts.push(`${namedOrCounted(unreadable)} could not be read`)
  if (cutShort.length) parts.push(`${describeScanLimit(scan.reason === 'unreadable' ? null : scan.reason)} in ${namedOrCounted(cutShort)}`)
  return parts.length ? `Incomplete list: ${parts.join('; ')}.` : ''
}

/** ONE wording for "this list is incomplete", shared by every view that shows scan results, so
 *  Quick-open and the library search cannot describe the same situation in two different ways. */
export function describeScanLimit(reason: ScanStopReason | null): string {
  switch (reason) {
    case 'time':
      return 'the scan timed out'
    case 'entries':
      return 'the file limit was reached'
    case 'dirs':
      return 'the folder limit was reached'
    case 'depth':
      return 'sub-folders were nested too deeply'
    case 'unreadable':
      // not a limit: the folder was never listed (share offline, drive unplugged, folder renamed)
      return 'the folder could not be read'
    default:
      return 'the scan stopped early'
  }
}

// Same skip set as the native walker (electron/quickOpenFs.cjs): `$` entries, dotfiles, tool
// dot-folders (a dot-named DATA folder is walked, issue #173), recycle bin, Windows OS clutter,
// and the big non-data trees that dominate a whole-drive scan.
const HEAVY_DIRS = new Set(['system volume information', 'found.000', 'node_modules', 'windows', 'program files', 'program files (x86)', 'programdata'])
const DOT_TOOL_DIRS = new Set(['.git', '.svn', '.hg', '.vscode', '.idea', '.cache', '.venv', '.sglock', '.trash', '.trashes'])
function isSkippableEntry(name: string, isDir: boolean): boolean {
  if (name.startsWith('$')) return true
  if (name.startsWith('.')) return !isDir || DOT_TOOL_DIRS.has(name.toLowerCase())
  return HEAVY_DIRS.has(name.toLowerCase())
}

/** Sequence-file paths under the folder, RECURSIVELY, as POSIX-relative paths ("A/B/x.gb"), so
 *  Quick-open finds constructs in sub-folders, not just the top level. Filters to QUICKOPEN_EXTS
 *  DURING the walk so a huge tree's junk (DLLs etc.) can't fill the cap before the data folder.
 *
 *  Returns a FolderScan, not a bare array: a walk stopped by the 8 s cap on a slow institute
 *  share is indistinguishable from an empty folder unless the caller is told. */
export async function listFolderFiles(
  handle: QuickOpenFolder,
  opts?: { exts?: readonly string[]; onProgress?: (p: { found: number; files: string[] }) => void },
): Promise<FolderScan> {
  // `exts` lets the same walk collect other file kinds (oligo tables, 2026-10-11).
  const exts = opts?.exts ?? QUICKOPEN_EXTS
  if (isNative(handle)) {
    const nb = nativeBridge()
    // UI prototype c: with a listener, the walk reports its progress under its own id (several walks can overlap).
    const onProgress = opts?.onProgress
    const scanId = onProgress && nb?.onListProgress ? `scan-${Date.now()}-${Math.random().toString(36).slice(2)}` : undefined
    const off = scanId && onProgress ? nb!.onListProgress!((id, p) => { if (id === scanId) onProgress({ found: p.found, files: p.files }) }) : undefined
    try {
      // a plain walk keeps the two-argument call; only a walk with a listener carries its scan id
      const res = scanId ? await nb?.listFolder(handle.__nativePath, exts, scanId) : await nb?.listFolder(handle.__nativePath, exts)
      return res ?? { files: [], truncated: false, reason: null }
    } finally {
      off?.()
    }
  }
  const limits = WEB_LIMITS
  const isSeqFile = (name: string) => { const l = name.toLowerCase(); return exts.some((e) => l.endsWith(e)) }
  const out: string[] = []
  let dirs = 0
  let reason: ScanStopReason | null = null
  const stop = (r: ScanStopReason) => { if (!reason) reason = r; return true }
  const t0 = Date.now()
  const capHit = () => {
    if (Date.now() - t0 > limits.ms) return stop('time')
    if (out.length >= limits.entries) return stop('entries')
    if (dirs >= limits.dirs) return stop('dirs')
    return false
  }
  async function walk(dir: FsDirHandle, prefix: string, depth: number): Promise<void> {
    if (depth > limits.depth) { stop('depth'); return }
    if (capHit()) return
    dirs++
    for await (const entry of dir.values()) {
      if (capHit()) return
      if (isSkippableEntry(entry.name, entry.kind === 'directory')) continue
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name
      if (entry.kind === 'file') {
        if (isSeqFile(entry.name)) {
          out.push(rel)
          if (opts?.onProgress && out.length % 100 === 0) opts.onProgress({ found: out.length, files: out.slice(-100) })
        }
      }
      else if (entry.kind === 'directory') await walk(entry, rel, depth + 1)
    }
  }
  await walk(handle, '', 0)
  return { files: out, truncated: reason !== null, reason }
}

/** Read one file by its path RELATIVE to the folder (may include sub-folders) as a File. */
export async function readFolderFile(handle: QuickOpenFolder, relPath: string): Promise<File> {
  if (isNative(handle)) {
    const nb = nativeBridge()
    if (!nb) throw new Error('Native backend unavailable')
    const { name, data, path } = await nb.readFile(handle.__nativePath, relPath)
    const file = new File([data], name)
    // Tag the origin so the first plain Save writes back here with no prompt (issue #33).
    if (path) (file as { __srcPath?: string }).__srcPath = path
    return file
  }
  const parts = relPath.split('/').filter(Boolean)
  let dir: FsDirHandle = handle
  for (let i = 0; i < parts.length - 1; i++) dir = await dir.getDirectoryHandle(parts[i])
  const fileHandle = await dir.getFileHandle(parts[parts.length - 1])
  return fileHandle.getFile()
}

/** FB-25: list sequence files across ALL selected folders, each tagged with the folder it came
 *  from (folderIdx into `folders`, plus the folder name for the tooltip). One folder failing to
 *  list (permission lost, unplugged drive) is not fatal to the others, and is reported as cut short
 *  with the reason `unreadable`: its files are missing from the list, so the list is not complete.
 *
 *  A folder that was cut short is reported by NAME: with several folders picked, "incomplete" is
 *  only actionable if you know which one to blame.
 *
 *  ONE WALK AT A TIME PER FOLDER LIST (29.11.2026): a second call for the same folders in the same order while a walk of them runs gets that walk. The library
 *  index, read at the start of the app, walked the folders beside Quick-open's own walk at start; on a whole drive (1.1 million entries) Quick-open then had
 *  its list after 7.7 to 8.3 s instead of 4.2 s. The walk that is joined began at most one walk earlier. The result is shared: no caller changes it.
 *  `onProgress` (how far the walk is): every caller gets the events of the walk it takes part in; a caller that joins a walk under way is told at once how far it is. */
interface WalkUnderWay {
  promise: Promise<FolderFilesScan>
  listeners: Set<(p: FolderScanProgress) => void>
  last: FolderScanProgress | null
}
const walksUnderWay = new Map<string, WalkUnderWay>()
export function listAllFolderFiles(folders: QuickOpenFolder[], onProgress?: (p: FolderScanProgress) => void): Promise<FolderFilesScan> {
  const key = quickOpenFolderListKey(folders)
  const running = walksUnderWay.get(key)
  if (running) {
    if (onProgress) {
      running.listeners.add(onProgress)
      if (running.last) onProgress(running.last)
    }
    return running.promise
  }
  const entry: WalkUnderWay = { promise: null as unknown as Promise<FolderFilesScan>, listeners: new Set(onProgress ? [onProgress] : []), last: null }
  entry.promise = walkAllFolders(folders, (p) => {
    entry.last = p
    for (const listener of [...entry.listeners]) listener(p)
  }).finally(() => {
    if (walksUnderWay.get(key) === entry) walksUnderWay.delete(key)
  })
  walksUnderWay.set(key, entry)
  return entry.promise
}

async function walkAllFolders(folders: QuickOpenFolder[], onProgress?: (p: FolderScanProgress) => void): Promise<FolderFilesScan> {
  const out: QuickOpenFile[] = []
  const truncatedFolders: string[] = []
  const unreadableFolders: string[] = []
  // The limit that cut a walk short, where one did; `unreadable` only when no folder was cut short by a limit.
  let limit: ScanStopReason | null = null
  for (let folderIdx = 0; folderIdx < folders.length; folderIdx++) {
    const f = folders[folderIdx]
    let scan: FolderScan = { files: [], truncated: false, reason: null }
    try {
      const before = out.length
      scan = await listFolderFiles(f, onProgress ? { onProgress: (p) => onProgress({ found: before + p.found, files: p.files.map((rel) => ({ folderIdx, folderName: f.name, rel })) }) } : undefined)
    } catch {
      scan = { files: [], truncated: true, reason: 'unreadable' }
    }
    if (scan.truncated) {
      truncatedFolders.push(f.name)
      if (scan.reason === 'unreadable') unreadableFolders.push(f.name)
      else if (!limit) limit = scan.reason
    }
    for (const rel of scan.files) out.push({ folderIdx, folderName: f.name, rel })
  }
  const reason = limit ?? (unreadableFolders.length ? 'unreadable' : null)
  return { files: out, truncated: truncatedFolders.length > 0, reason, truncatedFolders, unreadableFolders }
}
