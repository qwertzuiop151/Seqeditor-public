// WHICH FILE a window holds — the one expression of "is this the same construct that is already
// open?" (issue #99: the same file could be opened into two windows, and two windows over one file
// means two divergent sets of edits, only one of which can be saved back).
//
// Identity is the file's PATH where the app can know it, because that is what "the same file"
// means on disk: the same construct reached through Quick-open, a drag-drop and an Explorer
// double-click arrives as three different File objects with three different `name` casings and
// one path. Only where no path exists (the web build's File System Access handles, a file
// synthesised in memory) does it fall back to name+size+mtime.
//
// The library search's own key (`folderIdx:rel`, issue #46) stays as the FALLBACK rather than the
// primary: it is folder-relative, so the same file reached through two different picked folders
// yields two keys, while the path yields one.
import { taggedSourcePath } from './quickOpen'

/** issue #33 — the absolute path a File was opened from, or undefined for a file with no OS path.
 *  Three sources in priority order: (1) our native Quick-open tags __srcPath; (2) old Electron
 *  (<32) exposed File.path; (3) a drag-dropped File → webUtils.getPathForFile via preload
 *  (Electron ≥32 removed File.path). */
export function sourcePathOf(file: File): string | undefined {
  const tagged = taggedSourcePath(file)
  if (tagged) return tagged
  const legacy = (file as { path?: string }).path
  if (legacy) return legacy
  // Guarded: this module is imported headless too (tests, the corpus measurements), where the
  // preload bridge and `window` itself do not exist.
  if (typeof window === 'undefined') return undefined
  const bridge = (window as unknown as { seqEditorNative?: { getPathForFile?: (f: File) => string | null } }).seqEditorNative
  return bridge?.getPathForFile?.(file) || undefined
}

/** Issue #218 — absolute path of a drag-dropped folder in Electron, or null for regular files / web. */
export function droppedFolderPathOf(file: File): string | null {
  if (typeof window === 'undefined') return null
  const bridge = (window as unknown as { seqEditorNative?: { getDroppedFolderPath?: (f: File) => string | null } }).seqEditorNative
  return bridge?.getDroppedFolderPath?.(file) || null
}

/** Compare-ready form of a Windows path: separators unified and case folded, because
 *  `C:\Plasmids\pDC131.gb` and `c:/plasmids/pDC131.gb` are the same file. */
export function normalizePath(path: string): string {
  return path.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
}

/** The identity of a file named by its PATH — also the form Save-As has to write back, so the
 *  prefix is spelled in one place rather than at each call site. */
export function identityOfPath(path: string): string {
  return `path:${normalizePath(path)}`
}

/**
 * The key two windows must NOT share. `fallbackKey` is the caller's own notion of origin (the
 * library search passes `folderIdx:rel`) and is used only when the file carries no path.
 */
export function openIdentityOf(file: File, fallbackKey?: string): string {
  const path = sourcePathOf(file)
  if (path) return identityOfPath(path)
  if (fallbackKey) return `src:${fallbackKey}`
  return `file:${file.name.toLowerCase()}|${file.size}|${file.lastModified}`
}
