// Persist the LIST of files Quick-open found, so a new session can show the recently-opened
// constructs and answer a search the instant the window opens, instead of waiting for the folder
// walk to finish (issue #190, 03.11.2026: on the institute share the walk takes several
// seconds and nothing shows until it is done — not even the recently-opened list, which is built
// from this same list).
//
// The cached list is a HINT: it is published at once, the real walk runs in the background and
// replaces it. So a file added, renamed or moved since last session is simply absent for a few
// seconds, never wrong for longer than the walk takes.
//
// The key is ORDER-DEPENDENT on purpose, like the search index's folder-set key: a QuickOpenFile
// carries its folder's INDEX, so serving a cached list against a folder set in a different order
// would point entries at the wrong folder. A reorder or a removal changes the key and misses the
// cache, which is safe (the walk then fills it). Same two tiers and the same tiny IndexedDB wrapper
// as the search index cache.
import type { QuickOpenFile, ScanStopReason } from './quickOpen'
import { createIdbStore } from '../util/idbStore'

/** Bump when the stored shape changes so an older build's cache is ignored. 2: the scan notice (reason, folders) is stored with the list.
 *  3: every walk is the whole walk (no quick scan), so a list an older build cut short at 8 s is not shown as the folder's list. */
const SCHEMA = 3

/** How complete the stored walk was, in the words the scan notice needs: a cut-short list is shown as such, never as whole. */
export interface CachedScan {
  truncated: boolean
  reason: ScanStopReason | null
  truncatedFolders: string[]
  /** Those of them that could not be listed at all. */
  unreadableFolders?: string[]
}

interface CachedFiles {
  files: QuickOpenFile[]
  scan: CachedScan
  savedAt: number
}

/** Identity of one chosen folder: native path (Electron) or display name (web handle). */
function folderIdentity(f: unknown): string {
  const o = f as { __nativePath?: string; name?: string }
  return o.__nativePath ?? o.name ?? ''
}

/** A key for the folder list IN ORDER (a newline cannot occur in a path, so it separates ids). */
export function quickOpenFolderListKey(folders: readonly unknown[]): string {
  return `v${SCHEMA} ${folders.map(folderIdentity).join('\n')}`
}

let mem: { key: string; value: CachedFiles } | null = null

// Own database so it never collides with quickOpen's handle store or the search index's versioning.
const store = createIdbStore('seqeditor-quickopen-files', 'files')

/** The cached file list for this folder list, in-memory first, then IndexedDB. null if none. */
export async function loadCachedFiles(key: string): Promise<CachedFiles | null> {
  if (mem && mem.key === key) return mem.value
  try {
    const stored = await store.get<CachedFiles>(key)
    if (stored && Array.isArray(stored.files)) {
      mem = { key, value: stored }
      return stored
    }
  } catch {
    /* IndexedDB unavailable (private mode etc.) -> just wait for the walk */
  }
  return null
}

/**
 * Store the file list a walk produced (both tiers). `now` is passed in so the caller owns the clock.
 * An EMPTY list is not stored, and neither is the list of a walk in which a folder could not be read (share offline, drive unplugged): it
 * lacks that folder's files, and must not replace the good list the next start would show.
 */
export async function saveCachedFiles(key: string, files: QuickOpenFile[], scan: CachedScan, now: number): Promise<void> {
  if (files.length === 0 || scan.reason === 'unreadable' || (scan.unreadableFolders?.length ?? 0) > 0) return
  const value: CachedFiles = { files, scan, savedAt: now }
  mem = { key, value }
  try {
    await store.set(key, value)
  } catch {
    /* not persisted -> the in-memory tier still serves this session */
  }
}
