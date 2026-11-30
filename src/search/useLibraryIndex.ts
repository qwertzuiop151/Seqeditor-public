// The folder set read into a searchable index: ONE owner per folder set for the whole session, and the hook through which a window shows it
// (issue #46; shared with the Golden Gate assembly window, which searches its own construct folders by content).
//
// Files are read and parsed ONCE into an in-memory index; the index is published incrementally (on a clock), so a big folder shows results while
// it is still being read. A stored index for the exact folder set is reused (memory + IndexedDB); "rescan" refreshes. The run number makes a
// superseded run (folder changed, rescan pressed) stop publishing instead of racing the newer one. A TRUNCATED walk is never stored: the short
// list would stick around for every future session, which is exactly the silent wrong answer the scan notice exists to prevent.
//
// THE INDEX LIVES IN THE APP, NOT IN A WINDOW (29.11.2026: the library was read only when Search library was opened, 10 to 20 s of waiting,
// where it can be read in the background from the start). The index of a set is held by a module-level owner (`libraryIndexOwner`) that windows subscribe
// to; `startLibraryIndexInBackground` (main.tsx) has the owner of the GENERAL set follow that set from the first idle moment after the app has
// painted. A window that opens while the files are read shows the growing index and its "Reading files"; one that opens later shows the whole
// index at once. Before, the state was React state of the window's hook, so every window began from nothing.
//
// Extracted from LibrarySearchView so the same machinery is not written twice (project catalogue, "The user's construct FOLDERS"): the folder
// bookkeeping stays in useFolderSet, the indexing here.
import { useCallback, useSyncExternalStore } from 'react'
import { ensureReadPermission, FOLDERS_KEY, hasReadPermission, leaf, listAllFolderFiles, readFolderFile, type QuickOpenFolder } from '../io/quickOpen'
import { followFolderSet, useFolderSet, type FolderSetApi } from '../io/useFolderSet'
import { isSequenceFile } from '../io/fileTypes'
import { recordHandledError } from '../io/errorLog'
import type { ScanNoticeState } from '../workspace/FolderBar'
import { folderSetKey, loadCachedIndex, saveCachedIndex } from './searchIndexCache'
import type { SearchRecord } from './librarySearch'
import { readLibraryRecord } from './libraryRecordReader'

export interface LibraryIndexState {
  records: SearchRecord[]
  failed: string[]
  /** epoch ms the index was built; undefined while still scanning. Drives the "indexed X ago" hint. */
  savedAt?: number
}

export interface LibraryIndexApi {
  folderSet: FolderSetApi
  index: LibraryIndexState | null
  /**
   * The index of the last COMPLETE scan of the current folder set, kept while a rescan publishes its growing partial index into `index` (whole-app review stage 2, gg-08).
   * What is built on the index and must not fall apart while it is read again (the Golden Gate assembly: the parts chosen but not read yet are missing from the partial
   * index) uses this one while `scanning`. null until a scan of this set has ended, and again as soon as the set changes.
   */
  completeIndex: LibraryIndexState | null
  scanning: { done: number; total: number } | null
  /** UI prototype c: the folder walk before the files are read; the sequence files found so far (null when no walk runs). */
  walking: { found: number } | null
  /** Whether the folder WALK was complete; distinct from `index.failed` (files found but unreadable). */
  scan: ScanNoticeState | null
  /** Re-read all folders. */
  rescan: () => Promise<void>
}

export interface LibraryIndexOptions {
  /**
   * A stored index of the folder set is shown at once and the files are read again behind it (`completeIndex` stays the stored one until that scan ends), every time the set is
   * shown: when the window opens and when a folder is added or removed. For a window that builds a product from the files, where a plasmid edited since the last scan must not
   * go into it with its old bases (whole-app review, stage 2, ggB-01). Left out, a stored index stands until Rescan.
   */
  rescanStoredIndex?: boolean
}

/** What the owner of a set holds: the index of the folder set `key` (a `folderSetKey`), and how its reading stands. */
export interface LibraryIndexOwnerState {
  key: string
  index: LibraryIndexState | null
  completeIndex: LibraryIndexState | null
  scanning: { done: number; total: number } | null
  /** How far the walk of the folders is, while it runs (the files are read after it): a big folder does not look as if nothing happens. */
  walking: { found: number } | null
  scan: ScanNoticeState | null
}

export interface LibraryIndexOwner {
  getState: () => LibraryIndexOwnerState
  subscribe: (listener: () => void) => () => void
  /**
   * Hold the index of `folders`. A set other than the one held replaces it at once (what was shown and a scan under way belong to the old set): the stored index of the new
   * set is shown, or its files are read. The set already held is left as it is: a window that opens on it, or a second consumer told of the same change, joins the reading
   * under way or shows the index there is. `rescanStoredIndex` reads the files again behind an index that is complete (see LibraryIndexOptions).
   */
  show: (folders: QuickOpenFolder[], options?: LibraryIndexOptions) => Promise<void>
  /** Read every file of `folders` again; supersedes a reading under way. */
  rescan: (folders: QuickOpenFolder[]) => Promise<LibraryIndexState | null>
}

const nothingOf = (key: string): LibraryIndexOwnerState => ({ key, index: null, completeIndex: null, scanning: null, walking: null, scan: null })

/** The files of a set are read in turns of about this long; between turns the main thread is given back (performance review 04.11.2026). */
const TURN_MS = 12
/** The partial index is published at most this often while the files are read. */
const PUBLISH_MS = 300
/** Files being read while one is parsed. */
const READ_AHEAD = 8

/**
 * Give the main thread back between two turns: a message to a port of this window runs after every task already waiting (typing, a window that opens,
 * a render). Not a timer: the browser throttles the timers of a hidden window (minimised) to about one a second, which would all but stop a reading that
 * runs while the user is elsewhere (browser behaviour; the review window cannot be made hidden, so this is not measured here), and a chain of
 * `setTimeout(0)` waits at least 4 ms after its fifth link (measured 29.11.2026 in the packaged app: 200 links of 2 ms of work, 1,289 ms by timer, 401 ms
 * by message). In a visible window the two read alike (interleaved runs, 1,794 files: 5.9 and 6.5 s by message, 6.2 and 6.1 s by timer; keys typed
 * meanwhile p95 15 to 17 ms against 13 ms). `scheduler.postTask` at background priority made typed keys wait longer (p95 11 to 21 ms).
 */
const giveWay: () => Promise<void> = (() => {
  if (typeof MessageChannel !== 'function') return () => new Promise((r) => setTimeout(r, 0))
  const channel = new MessageChannel()
  const waiting: Array<() => void> = []
  channel.port1.onmessage = () => waiting.shift()?.()
  // Node (the tests) keeps a process alive for a port that listens; a window has no such method
  ;(channel.port1 as { unref?: () => void }).unref?.()
  return () =>
    new Promise<void>((r) => {
      waiting.push(r)
      channel.port2.postMessage(0)
    })
})()

/** `label`: the store key of the folder set, in the names of the performance marks (one name per owner, so that a measurement can tell the general set's reading from the Golden Gate window's). */
function createLibraryIndexOwner(label: string): LibraryIndexOwner {
  let state: LibraryIndexOwnerState = nothingOf('')
  const listeners = new Set<() => void>()
  let runId = 0
  /** The run whose stored index or whose files are being read; 0 when nothing is. */
  let busyRun = 0
  /** Whether the complete index held came from a walk that was cut short (and so was not stored). */
  let completeIsCutShort = false

  const publish = (next: Partial<LibraryIndexOwnerState>) => {
    state = { ...state, ...next }
    for (const listener of [...listeners]) listener()
  }

  /**
   * Read + parse every sequence file under the chosen folders into the searchable index.
   * Publishes the index INCREMENTALLY, so results appear while the folder is still being read rather than only at the end.
   */
  const build = async (fs: QuickOpenFolder[]): Promise<LibraryIndexState | null> => {
    if (!fs.length) return null
    const key = folderSetKey(fs)
    if (key !== state.key) publish(nothingOf(key)) // a set that is not the one held: nothing of the other set stays on show
    const run = ++runId
    busyRun = run
    try {
      for (const f of fs) if (!(await hasReadPermission(f))) await ensureReadPermission(f)
      if (runId !== run) return null
      // UI prototype c: the walk says how far it is (the reading of the files below already did), so a big folder does not look as if nothing happens.
      publish({ walking: { found: 0 } })
      let walk: Awaited<ReturnType<typeof listAllFolderFiles>>
      try {
        walk = await listAllFolderFiles(fs, (p) => {
          if (runId === run) publish({ walking: { found: p.found } })
        })
      } finally {
        if (runId === run) publish({ walking: null })
      }
      if (runId !== run) return null
      // Record whether the WALK was complete. Without this a search over a truncated listing
      // reports "no hits" for a construct that is sitting right there in the folder.
      publish({ scan: { truncated: walk.truncated, reason: walk.reason, truncatedFolders: walk.truncatedFolders, unreadableFolders: walk.unreadableFolders } })
      // Sequence files only (io/fileTypes.isSequenceFile): the walk lists everything the app opens, and a saved alignment or design in a
      // construct folder was read as a construct made of the letters of its JSON (whole-app review, packet 3). Not a failed read either.
      const files = walk.files.filter((f) => isSequenceFile(f.rel))
      const records: SearchRecord[] = []
      const failed: string[] = []
      // where a reading begins and ends, for a measurement from outside (dev/harness/library-index-background-at-start-gate-hidden-window.mjs)
      performance.mark(`library-index-read:${label}`, { detail: { files: files.length } })
      publish({ scanning: { done: 0, total: files.length } })
      // READ AHEAD, PUBLISH ON A CLOCK (performance review 04.11.2026). Each file used to be read only after the previous
      // one was parsed (one IPC round trip each, nothing overlapping), and the partial index was published every 15
      // files, so the search re-ran over the growing index that often. Now up to READ_AHEAD files are being read and
      // parsed (in the worker of the index, libraryRecordReader.ts) while the page takes the records in order, the main
      // thread is given back every ~12 ms of work, and the partial index is published at most every 300 ms. Same
      // records, same order.
      const reads = new Map<number, Promise<SearchRecord>>()
      const readAt = (i: number) => {
        if (i >= files.length || reads.has(i)) return
        const m = files[i]
        const p = readFolderFile(fs[m.folderIdx], m.rel).then((file) => readLibraryRecord(file, { folderIdx: m.folderIdx, folderName: m.folderName, rel: m.rel, displayName: leaf(m.rel) }))
        p.catch(() => undefined) // awaited below; this only keeps an early failure from being reported as unhandled
        reads.set(i, p)
      }
      let turnStart = performance.now()
      let publishedAt = performance.now()
      for (let i = 0; i < files.length; i++) {
        if (runId !== run) return null // superseded: drop this run silently
        for (let k = i; k < i + READ_AHEAD; k++) readAt(k)
        const m = files[i]
        try {
          records.push(await reads.get(i)!)
        } catch {
          failed.push(m.rel)
        }
        reads.delete(i)
        // superseded while this file was being read and parsed (the awaits above): nothing of this run is published any more, or a scan that was overtaken would
        // put its partial index and its "Reading files" over the set that replaced it, and nothing would ever clear them (whole-app review stage 2, ggB-03)
        if (runId !== run) return null
        const now = performance.now()
        if (now - publishedAt > PUBLISH_MS) {
          publishedAt = now
          publish({ scanning: { done: i + 1, total: files.length }, index: { records: records.slice(), failed: failed.slice() } })
        }
        if (now - turnStart > TURN_MS) {
          await giveWay()
          turnStart = performance.now()
        }
      }
      if (runId !== run) return null
      const next: LibraryIndexState = { records, failed, savedAt: Date.now() }
      performance.mark(`library-index-complete:${label}`, { detail: { records: records.length } })
      completeIsCutShort = walk.truncated
      publish({ scanning: null, index: next, completeIndex: next })
      if (!walk.truncated) void saveCachedIndex(key, { records, failed }, next.savedAt!).then(() => performance.mark(`library-index-saved:${label}`))
      return next
    } finally {
      if (busyRun === run) busyRun = 0
    }
  }

  // Reuse a STORED index when one exists for this exact folder set (user 2026-07-23: the folders
  // rarely change; "Rescan" refreshes on demand).
  const show = async (folders: QuickOpenFolder[], { rescanStoredIndex = false }: LibraryIndexOptions = {}) => {
    const key = folderSetKey(folders)
    if (key === state.key && folders.length) {
      if (busyRun) return // its stored index or its files are being read: the window joins that reading
      if (state.completeIndex && !completeIsCutShort) {
        if (rescanStoredIndex) await build(folders) // shown, and read again behind it
        return
      }
      // A walk that was cut short is not stored, so nothing better than it can be shown; it stands with its notice until Rescan, as a stored index does.
      // Where the files are read again on every showing, the stored index of an earlier complete walk is shown first instead, as for a set newly shown.
      if (state.completeIndex && !rescanStoredIndex) return
    }
    // The folder set changed: the index held no longer matches, and neither does a scan that is under way. The
    // run id is taken HERE (whole-app review 22.11.2026): only the scan used to take one, so a scan of a folder that
    // was removed went on publishing that folder's records, over "No folder selected." or over the stored index of
    // the folders that were left.
    const run = ++runId
    busyRun = run
    try {
      publish(nothingOf(key))
      if (!folders.length) return
      performance.mark(`library-index-load-stored:${label}`)
      const cached = await loadCachedIndex(key)
      if (runId !== run) return // changed again while the stored index was being read
      if (cached) {
        completeIsCutShort = false
        publish({ index: cached, completeIndex: cached })
        performance.mark(`library-index-stored-shown:${label}`, { detail: { records: cached.records.length } })
        if (rescanStoredIndex) await build(folders)
      } else await build(folders)
    } finally {
      if (busyRun === run) busyRun = 0
    }
  }

  return {
    getState: () => state,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    show,
    rescan: build,
  }
}

const owners = new Map<string, LibraryIndexOwner>()

/** The one owner of the index of the folder set stored under `storeKey` (see useFolderSet); left out, the general set. Lives for the session. */
export function libraryIndexOwner(storeKey: string = FOLDERS_KEY): LibraryIndexOwner {
  let owner = owners.get(storeKey)
  if (!owner) owners.set(storeKey, (owner = createLibraryIndexOwner(storeKey)))
  return owner
}

/**
 * Read the GENERAL folder set into its index in the background and keep it read for the session: from the first idle moment after the app has painted, the owner
 * of that set follows it (the stored folders, then every folder added or removed in Quick-open, Search library or the digest picker). Only a set whose folders can
 * all be read without asking (in the desktop app every folder) is read: a folder that needs the user's permission is read, and asked for, when a window shows it,
 * as before. Called once by main.tsx; returns the function that stops it.
 */
export function startLibraryIndexInBackground(): () => void {
  let stopped = false
  let leave: (() => void) | null = null
  const follow = () => {
    if (stopped) return
    performance.mark('library-index-follow')
    leave = followFolderSet(async (folders) => {
      const readable = await Promise.all(folders.map((f) => hasReadPermission(f)))
      if (!readable.every(Boolean)) return
      try {
        await libraryIndexOwner(FOLDERS_KEY).show(folders)
      } catch (err) {
        recordHandledError(`Library index: ${err instanceof Error ? err.message : String(err)}`, { where: 'startLibraryIndexInBackground', stack: err instanceof Error ? err.stack : undefined })
      }
    })
  }
  // In the first idle period, which comes after the first frame has been drawn, and at the latest 2 s later. Not behind requestAnimationFrame: the browser
  // runs no frame callback in a window that is hidden (minimised, covered by another program), so a window hidden at start would read only once it is looked
  // at (29.11.2026: one run of the gate, with the start behind requestAnimationFrame, read nothing after the start; the cause was not pinned down).
  const g = globalThis as { requestIdleCallback?: (cb: () => void, opts: { timeout: number }) => number }
  if (g.requestIdleCallback) g.requestIdleCallback(follow, { timeout: 2000 })
  else setTimeout(follow, 0)
  return () => {
    stopped = true
    leave?.()
  }
}

/** A window shows an index only for the folder set it shows itself. */
const NO_INDEX = nothingOf('')

/** `storeKey`: the persisted folder set to read (see useFolderSet). Left out, the general set; Golden Gate assembly keeps its own. */
export function useLibraryIndex(storeKey?: string, { rescanStoredIndex = false }: LibraryIndexOptions = {}): LibraryIndexApi {
  const owner = libraryIndexOwner(storeKey ?? FOLDERS_KEY)
  const held = useSyncExternalStore(owner.subscribe, owner.getState)
  const onFoldersChanged = useCallback((next: QuickOpenFolder[]) => owner.show(next, { rescanStoredIndex }), [owner, rescanStoredIndex])
  const folderSet = useFolderSet(onFoldersChanged, storeKey)
  const folders = folderSet.folders
  const rescan = useCallback(async () => {
    await owner.rescan(folders)
  }, [owner, folders])
  // The index held belongs to one folder set. Between a change of the window's set and the owner taking it up, and before the window has restored
  // its folders, the window shows no index rather than the index of another set (whose records point into other folders by their number).
  const shown = held.key === folderSetKey(folders) ? held : NO_INDEX
  return { folderSet, index: shown.index, completeIndex: shown.completeIndex, scanning: shown.scanning, walking: shown.walking, scan: shown.scan, rescan }
}
