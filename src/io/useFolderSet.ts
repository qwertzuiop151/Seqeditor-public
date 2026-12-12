// The SHARED folder layer: the set of construct folders the user has picked, remembered across
// sessions, plus the permission dance and the concurrency guard around the OS folder picker.
//
// Extracted because the same thing was hand-built THREE times — QuickOpen (top bar),
// FolderPlasmidSearch (digest comparator) and LibrarySearchView each carried their own copy of
// "restore the stored folders, guard a second picker, re-grant read permission, de-duplicate by
// path". They drift, and the truncation reporting (1b) would otherwise have had to be written
// three times too. Project rules — one shared layer, thin consumers; see
// docs/agent-context/SeqEditor_Reusable-Modules-and-Routes.md.
//
// This hook owns the FOLDERS only. What each consumer does with them differs and stays theirs:
// Quick-open lists files for autocomplete, the library search builds a search index, the digest
// comparator parses one file off-screen.
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  FOLDERS_KEY,
  isQuickOpenSupported,
  getStoredPlasmidFolders,
  savePlasmidFolders,
  pickPlasmidFolder,
  nativeFolderRef,
  ensureReadPermission,
  hasReadPermission,
  type QuickOpenFolder,
} from './quickOpen'
import { errorTextOf } from './fileErrorText'

/** Identity of a folder: its absolute path natively, else its name (web best-effort).
 *  Exported because the recently-opened list keys on it too (issue #95) — a second hand-written
 *  notion of "which folder is this" would drift from the one de-duplication uses. */
export function folderKey(f: QuickOpenFolder): string {
  return '__nativePath' in f ? (f as { __nativePath: string }).__nativePath : f.name
}

export interface FolderSetApi {
  /** False where neither the native bridge nor the File System Access API exists — render nothing. */
  supported: boolean
  folders: QuickOpenFolder[]
  /** True once the stored folders have been read (so "no folders" can be told from "not loaded yet"). */
  restored: boolean
  /** Open the OS picker and append the chosen folder. No-op on cancel or a duplicate. */
  addFolder: () => Promise<QuickOpenFolder | null>
  /** Add a folder whose absolute path is known, without a dialog (UI prototype e: "Add <folder> as plasmid folder" after a single file was opened). */
  addFolderPath: (path: string) => Promise<QuickOpenFolder | null>
  removeFolder: (idx: number) => Promise<void>
  /** Re-request read permission on every folder (needs a user gesture — call from a click). */
  grantAll: () => Promise<void>
}

/** One mounted useFolderSet, as the others of its set reach it. */
interface SetConsumer {
  /** Show this set. */
  show: (next: QuickOpenFolder[]) => void
  /** Do the consumer's own work with the changed set (its `onChange`). */
  changed: (next: QuickOpenFolder[]) => void | Promise<void>
}

/**
 * ONE SET PER STORE KEY, however many components show it (whole-app review 22.11.2026). Quick-open and
 * the Search library window both show the general set, and each kept a copy of its own, filled once
 * from storage: a folder added in one was not in the other, and the other's next add or remove wrote
 * its older copy over the stored set, so the folder was gone after the restart. Now the consumers of a
 * key are known to one another: a change is shown by all of them, and each is told so it can do its
 * own work with the new set. The entry lives only while a consumer is mounted (or follows the set, `followFolderSet`); the next one reads
 * storage again.
 */
const liveSets = new Map<string, { folders: QuickOpenFolder[] | null; consumers: Set<SetConsumer> }>()

/**
 * Make `consumer` one of the consumers of the set under `storeKey`: it is shown the set (read from storage by the first consumer, from the others
 * after that) and, where at least one folder is readable, told it (`changed`), as after every later change. Re-granting after a reload needs a user
 * gesture, which there is none of here, so a set of which no folder is readable is shown and not told. Returns the leave function.
 * The one restore of a set, for the hook below and for a consumer that is not a component (`followFolderSet`).
 */
function joinSet(storeKey: string, consumer: SetConsumer, onRestored?: () => void): () => void {
  let live = liveSets.get(storeKey)
  if (!live) liveSets.set(storeKey, (live = { folders: null, consumers: new Set() }))
  const set = live
  set.consumers.add(consumer)
  let cancelled = false
  void (async () => {
    // the set as the consumers already there have it; read from storage only by the first one
    const read = set.folders ?? (await getStoredPlasmidFolders(storeKey))
    if (cancelled) return
    // a change made while storage was being read is newer than what was read
    const stored = (set.folders ??= read)
    consumer.show(stored)
    onRestored?.()
    if (!stored.length) return
    const permitted = await Promise.all(stored.map((f) => hasReadPermission(f)))
    if (cancelled || !permitted.some(Boolean)) return
    await consumer.changed(set.folders ?? stored)
  })()
  return () => {
    cancelled = true
    set.consumers.delete(consumer)
    if (!set.consumers.size && liveSets.get(storeKey) === set) liveSets.delete(storeKey)
  }
}

/**
 * Follow the set under `storeKey` from outside a component: `onChange` is told the restored set (where a folder is readable) and every change made
 * through any `useFolderSet` of that key, exactly as a mounted consumer is. For work on the set that outlives every window, such as the library index
 * the app reads at start (search/useLibraryIndex.ts). Returns the function that stops following. Nothing where folders are not supported.
 */
export function followFolderSet(onChange: (folders: QuickOpenFolder[]) => void | Promise<void>, storeKey: string = FOLDERS_KEY): () => void {
  if (!isQuickOpenSupported()) return () => undefined
  return joinSet(storeKey, { show: () => undefined, changed: onChange })
}

/**
 * Issue #218 — add a folder path directly to a shared folder set from outside any `useFolderSet`
 * hook (e.g. drag-and-dropping a folder onto the workspace). Updates all mounted consumers
 * (Quick-open, Search library, Digest) and persists to storage.
 */
export async function addFolderPathToSet(
  path: string,
  storeKey: string = FOLDERS_KEY,
): Promise<{ added: boolean; folder: QuickOpenFolder }> {
  const h = nativeFolderRef(path)
  const live = liveSets.get(storeKey)
  const current = live?.folders ?? (await getStoredPlasmidFolders(storeKey))
  if (current.some((f) => folderKey(f) === folderKey(h))) {
    return { added: false, folder: h }
  }
  const next = [...current, h]
  if (live) live.folders = next
  for (const consumer of live?.consumers ?? []) consumer.show(next)
  await savePlasmidFolders(next, storeKey)
  for (const consumer of live?.consumers ?? []) void consumer.changed(next)
  return { added: true, folder: h }
}

/**
 * Manage the persisted folder set.
 *
 * `onChange` fires after the set changes (add/remove) AND after the initial restore, with the
 * folders that are actually readable. That is the hook into which each consumer plugs its own
 * work — listing, indexing, parsing — so the folder bookkeeping lives in exactly one place.
 *
 * `storeKey` names the persisted set. Left out, it is the GENERAL set that Quick-open, Search library and
 * the digest comparator share. A module whose plasmids live in a folder of their own (Golden Gate assembly:
 * the kit's plasmids) passes its own key, so that its folders neither come from nor go into the general set
 * (decided 2026-10-25: the general folders are not reused there).
 */
export function useFolderSet(onChange?: (folders: QuickOpenFolder[]) => void | Promise<void>, storeKey: string = FOLDERS_KEY): FolderSetApi {
  const [supported] = useState(() => isQuickOpenSupported())
  const [folders, setFolders] = useState<QuickOpenFolder[]>([])
  const [restored, setRestored] = useState(false)
  // The folder list is read INSIDE async handlers (between awaits), where the `folders` state
  // variable is a stale closure and a setState updater has not run yet. A ref mirrors it so the
  // handlers always see the current set — the same shape the three original components used.
  const foldersRef = useRef<QuickOpenFolder[]>([])
  // FB-26: showDirectoryPicker throws "File picker already active" if invoked while one is open.
  const busyRef = useRef(false)
  // Keep the callback in a ref: consumers pass an inline arrow, and depending on it directly
  // would re-run the restore effect on every render.
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange
  // This instance as the others of its set see it (see `liveSets`). Stable for the life of the component.
  const self = useRef<SetConsumer>({
    show: (next) => {
      foldersRef.current = next
      setFolders(next)
    },
    changed: (next) => onChangeRef.current?.(next),
  }).current

  const commit = useCallback(
    async (next: QuickOpenFolder[]) => {
      const live = liveSets.get(storeKey)
      if (live) live.folders = next
      // every consumer of this set shows the change at once; this one also when it is not registered (not supported)
      for (const consumer of new Set([self, ...(live?.consumers ?? [])])) consumer.show(next)
      await savePlasmidFolders(next, storeKey)
      // The others do their own work with the new set (Quick-open lists, Search library indexes). Not awaited: the
      // window that made the change does not wait for another window's index.
      for (const consumer of live?.consumers ?? []) if (consumer !== self) void consumer.changed(next)
      await onChangeRef.current?.(next)
    },
    [storeKey, self],
  )

  // Restore previously-picked folders on mount. Only notify when at least one is already
  // readable: re-granting after a reload needs a user gesture, which we do not have here.
  useEffect(() => {
    if (!supported) {
      setRestored(true)
      return
    }
    return joinSet(storeKey, self, () => setRestored(true))
  }, [supported, storeKey, self])

  const addFolder = useCallback(async (): Promise<QuickOpenFolder | null> => {
    if (busyRef.current) return null
    busyRef.current = true
    try {
      const h = await pickPlasmidFolder(storeKey)
      if (!h) return null
      if (!(await ensureReadPermission(h))) return null
      // Already picked → not an error, just nothing to add (the caller still opens its list).
      if (foldersRef.current.some((f) => folderKey(f) === folderKey(h))) return h
      await commit([...foldersRef.current, h])
      return h
    } catch (err) {
      window.toastr?.error(errorTextOf(err), 'Could not add folder')
      return null
    } finally {
      busyRef.current = false
    }
  }, [commit, storeKey])

  const addFolderPath = useCallback(
    async (path: string): Promise<QuickOpenFolder | null> => {
      if (busyRef.current) return null
      busyRef.current = true
      try {
        const h = nativeFolderRef(path)
        if (foldersRef.current.some((f) => folderKey(f) === folderKey(h))) return h
        await commit([...foldersRef.current, h])
        return h
      } catch (err) {
        window.toastr?.error(errorTextOf(err), 'Could not add folder')
        return null
      } finally {
        busyRef.current = false
      }
    },
    [commit],
  )

  const removeFolder = useCallback(
    async (idx: number) => {
      await commit(foldersRef.current.filter((_, i) => i !== idx))
    },
    [commit],
  )

  const grantAll = useCallback(async () => {
    if (busyRef.current) return
    busyRef.current = true
    try {
      const current = foldersRef.current
      for (const f of current) await ensureReadPermission(f)
      await onChangeRef.current?.(current)
    } finally {
      busyRef.current = false
    }
  }, [])

  return { supported, folders, restored, addFolder, addFolderPath, removeFolder, grantAll }
}
