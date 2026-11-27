// The folder set read into a searchable index, as one hook (issue #46; shared with the Golden Gate
// assembly window, which searches the same construct folders by content).
//
// Files are read and parsed ONCE into an in-memory index; the index is published incrementally (every
// batch), so a big folder shows results while it is still being read. A cached index for the exact
// folder set is reused (memory + IndexedDB), so reopening a window is instant; "rescan" refreshes.
// `runIdRef` makes a superseded run (folder changed, rescan pressed) stop publishing instead of
// racing the newer one. A TRUNCATED walk is never cached: the short list would stick around for
// every future session, which is exactly the silent wrong answer the scan notice exists to prevent.
//
// Extracted from LibrarySearchView so the same machinery is not written twice (project catalogue,
// "The user's construct FOLDERS"): the folder bookkeeping stays in useFolderSet, the indexing here.
import { useCallback, useRef, useState } from 'react'
import { ensureReadPermission, hasReadPermission, leaf, listAllFolderFiles, readFolderFile, type QuickOpenFolder } from '../io/quickOpen'
import { useFolderSet, type FolderSetApi } from '../io/useFolderSet'
import { parseSequenceFile } from '../io/openFile'
import { withQuietParserWarnings } from '../io/quietParserWarnings'
import { isSequenceFile } from '../io/fileTypes'
import type { ScanNoticeState } from '../workspace/FolderBar'
import { folderSetKey, loadCachedIndex, saveCachedIndex } from './searchIndexCache'
import { toSearchRecord, type SearchRecord } from './librarySearch'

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
  /** Whether the folder WALK was complete; distinct from `index.failed` (files found but unreadable). */
  scan: ScanNoticeState | null
  /** Re-read all folders. */
  rescan: () => Promise<void>
}

export interface LibraryIndexOptions {
  /**
   * A stored index of the folder set is shown at once and the files are read again behind it (`completeIndex` stays the stored one until that scan ends), every time the set is
   * shown: when the window opens and when a folder is added or removed. For a window that builds a product from the files, where a plasmid edited since the last scan must not
   * go into it with its old bases (whole-app review stage 2, ggB-01). Left out, a stored index stands until Rescan.
   */
  rescanStoredIndex?: boolean
}

/** `storeKey`: the persisted folder set to read (see useFolderSet). Left out, the general set; Golden Gate assembly keeps its own. */
export function useLibraryIndex(storeKey?: string, { rescanStoredIndex = false }: LibraryIndexOptions = {}): LibraryIndexApi {
  const runIdRef = useRef(0)
  const [index, setIndex] = useState<LibraryIndexState | null>(null)
  const [completeIndex, setCompleteIndex] = useState<LibraryIndexState | null>(null)
  const [scanning, setScanning] = useState<{ done: number; total: number } | null>(null)
  const [scan, setScan] = useState<ScanNoticeState | null>(null)

  /**
   * Read + parse every sequence file under the chosen folders into the searchable index.
   * Publishes the index INCREMENTALLY (every batch), so results appear while the folder is still
   * being read rather than only at the end.
   */
  const buildIndex = useCallback(async (fs: QuickOpenFolder[]): Promise<LibraryIndexState | null> => {
    if (!fs.length) return null
    const runId = ++runIdRef.current
    for (const f of fs) if (!(await hasReadPermission(f))) await ensureReadPermission(f)
    if (runIdRef.current !== runId) return null
    const walk = await listAllFolderFiles(fs)
    if (runIdRef.current !== runId) return null
    // Record whether the WALK was complete. Without this a search over a truncated listing
    // reports "no hits" for a construct that is sitting right there in the folder.
    setScan({ truncated: walk.truncated, reason: walk.reason, truncatedFolders: walk.truncatedFolders, unreadableFolders: walk.unreadableFolders })
    // Sequence files only (io/fileTypes.isSequenceFile): the walk lists everything the app opens, and a saved alignment or design in a
    // construct folder was read as a construct made of the letters of its JSON (whole-app review, packet 3). Not a failed read either.
    const files = walk.files.filter((f) => isSequenceFile(f.rel))
    const records: SearchRecord[] = []
    const failed: string[] = []
    setScanning({ done: 0, total: files.length })
    // READ AHEAD, PUBLISH ON A CLOCK (performance review 04.11.2026). Each file used to be read only after the previous
    // one was parsed (one IPC round trip each, nothing overlapping), and the partial index was published every 15
    // files, so the search re-ran over the growing index that often. Now up to READ_AHEAD files are being read while
    // one is parsed, the main thread is given back every ~12 ms of work, and the partial index is published at most
    // every 300 ms. Same records, same order.
    const READ_AHEAD = 8
    const reads = new Map<number, Promise<File>>()
    const readAt = (i: number) => {
      if (i >= files.length || reads.has(i)) return
      const m = files[i]
      const p = readFolderFile(fs[m.folderIdx], m.rel)
      p.catch(() => undefined) // awaited below; this only keeps an early failure from being reported as unhandled
      reads.set(i, p)
    }
    let sliceStart = performance.now()
    let publishedAt = performance.now()
    for (let i = 0; i < files.length; i++) {
      if (runIdRef.current !== runId) return null // superseded: drop this run silently
      for (let k = i; k < i + READ_AHEAD; k++) readAt(k)
      const m = files[i]
      try {
        const file = await reads.get(i)!
        const parsed = await withQuietParserWarnings(() => parseSequenceFile(file))
        records.push(toSearchRecord(parsed, { folderIdx: m.folderIdx, folderName: m.folderName, rel: m.rel, displayName: leaf(m.rel) }))
      } catch {
        failed.push(m.rel)
      }
      reads.delete(i)
      // superseded while this file was being read and parsed (the awaits above): nothing of this run is published any more, or a scan that was overtaken would
      // put its partial index and its "Reading files" over the set that replaced it, and nothing would ever clear them (whole-app review stage 2, ggB-03)
      if (runIdRef.current !== runId) return null
      const now = performance.now()
      if (now - publishedAt > 300) {
        publishedAt = now
        setScanning({ done: i + 1, total: files.length })
        setIndex({ records: records.slice(), failed: failed.slice() })
      }
      if (now - sliceStart > 12) {
        await new Promise((r) => setTimeout(r, 0))
        sliceStart = performance.now()
      }
    }
    if (runIdRef.current !== runId) return null
    setScanning(null)
    const next: LibraryIndexState = { records, failed, savedAt: Date.now() }
    setIndex(next)
    setCompleteIndex(next)
    if (!walk.truncated) void saveCachedIndex(folderSetKey(fs), { records, failed }, next.savedAt!)
    return next
  }, [])

  // Reuse a CACHED index when one exists for this exact folder set (user 2026-07-23: the folders
  // rarely change; "Rescan" refreshes on demand).
  const onFoldersChanged = useCallback(
    async (next: QuickOpenFolder[]) => {
      // The folder set changed: the current index no longer matches, and neither does a scan that is under way. The
      // run id is taken HERE (whole-app review 22.11.2026): only buildIndex used to take one, so a scan of a folder that
      // was removed went on publishing that folder's records, over "No folder selected." or over the stored index of
      // the folders that were left.
      const runId = ++runIdRef.current
      setIndex(null)
      setCompleteIndex(null)
      setScan(null)
      setScanning(null)
      if (!next.length) return
      const cached = await loadCachedIndex(folderSetKey(next))
      if (runIdRef.current !== runId) return // changed again while the stored index was being read
      if (cached) {
        setIndex(cached)
        setCompleteIndex(cached)
        if (rescanStoredIndex) await buildIndex(next)
      } else await buildIndex(next)
    },
    [buildIndex, rescanStoredIndex],
  )

  const folderSet = useFolderSet(onFoldersChanged, storeKey)
  const folders = folderSet.folders

  const rescan = useCallback(async () => {
    await buildIndex(folders)
  }, [buildIndex, folders])

  return { folderSet, index, completeIndex, scanning, scan, rescan }
}
