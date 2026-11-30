// TURN THE OLD HABIT INTO THE FOLDER (UI prototype e, 28.11.2026). The user: "open a sequence file should be discouraged actively, it's oldschool high
// friction"; the plasmid folder is the way. Whenever a single file is opened (the start screen's quiet "Open a single file…", a drop onto the window, the
// File menu) and its folder is not yet among the plasmid folders, the window offers exactly that folder: "Folder <name>, N sequence
// files", with a blue "Add as plasmid folder" and a small "Dismiss". "Dismiss" is remembered per folder, so the same folder is not offered
// again. A file without a path (a web drop) gets no offer: there is no folder to add.
//
// Pure functions plus the small remembered list; the offer itself is drawn in the window's tab row (WindowTabRowActions).

const DISMISSED_KEY = 'seqeditor.folderOffer.dismissed.v1'

const norm = (p: string): string => p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()

/** The folder a file lies in (its parent), as the path was given; null for a bare name. */
export function parentFolderOf(filePath: string): string | null {
  const i = Math.max(filePath.lastIndexOf('/'), filePath.lastIndexOf('\\'))
  if (i <= 0) return null
  const dir = filePath.slice(0, i)
  return /^[A-Za-z]:$/.test(dir) ? `${dir}\\` : dir
}

/** The name the offer uses for a folder: its last path part. */
export function folderNameOf(dir: string): string {
  return dir.split(/[\\/]/).filter(Boolean).pop() ?? dir
}

/** Whether a file lies inside one of the plasmid folders (subfolders included). */
export function isInsideFolders(filePath: string, folderPaths: readonly string[]): boolean {
  const f = norm(filePath)
  return folderPaths.some((d) => {
    const n = norm(d)
    return n !== '' && (f === n || f.startsWith(`${n}/`))
  })
}

/** The folder to offer after a single file was opened, or null (no path, already a plasmid folder or inside one, or dismissed with "Dismiss"). */
export function folderToOffer(filePath: string | undefined, folderPaths: readonly string[], dismissed: readonly string[]): { dir: string; name: string } | null {
  if (!filePath) return null
  const dir = parentFolderOf(filePath)
  if (!dir || isInsideFolders(filePath, folderPaths)) return null
  if (dismissed.some((d) => norm(d) === norm(dir))) return null
  return { dir, name: folderNameOf(dir) }
}

export function readDismissedFolders(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(DISMISSED_KEY) || '[]')
    return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

/** "Dismiss" for this folder: it is not offered again. */
export function dismissFolderOffer(dir: string): void {
  try {
    const list = readDismissedFolders()
    if (!list.some((d) => norm(d) === norm(dir))) localStorage.setItem(DISMISSED_KEY, JSON.stringify([...list, dir].slice(-200)))
  } catch {
    /* private mode: the offer may come again next time */
  }
}
