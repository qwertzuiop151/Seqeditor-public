// The SHARED primer-database layer: the accumulated set of oligo tables (.xlsx/.csv), remembered
// across sessions, merged + de-duplicated. Extracted from AnnotatePrimersDialog (issue #36) so every
// consumer draws primers from the SAME database instead of its own input box — the annotate route
// and the PCR-specificity route share this; only what they DO with the oligos differs
// (see docs/agent-context/SeqEditor_Reusable-Modules-and-Routes.md).
import { useCallback, useEffect, useMemo, useState } from 'react'
import { parseOligoTable, mergeOligoTables, type OligoTableParse } from './oligoTable'
import { loadStoredOligoTables, saveStoredOligoTables, oligoSourceId, isOligoSourceActive, type StoredOligoTable } from './oligoTableStore'
import { NO_STORED_PATH, listFolders, locatedPaths, readFileEntry, readProblems, readSources, sameEntries, shareRead, sourcesKey, unreadSources, type SourceReader } from './oligoSources'
import { recordHandledError } from './errorLog'
import { folderKey } from './useFolderSet'
import {
  describeScanLimit,
  listFolderFiles,
  pickPlasmidFolder,
  readFolderFile,
  ensureReadPermission,
  nativeFolderAt,
  taggedSourcePath,
  type QuickOpenFolder,
} from './quickOpen'
import { formatNumber } from '../util/formatNumber'
import { fileErrorText } from './fileErrorText'
import { splitPath } from './splitPath'

/** What a folder scan collects as oligo tables. Plain .txt is left out on purpose: in a lab folder
 *  it is mostly notes, and every file read is time on a network share. */
const FOLDER_TABLE_EXTS = ['.xlsx', '.csv', '.tsv']

/** Every oligo table in `folder` (sub-folders included) merged into ONE entry. Shared by "Add
 *  folder…" and Rescan, so a rescanned folder is read exactly as it was added. */
async function readFolderEntry(folder: QuickOpenFolder) {
  const scan = await listFolderFiles(folder, { exts: FOLDER_TABLE_EXTS })
  const parses: OligoTableParse[] = []
  let skippedFiles = 0
  for (const rel of scan.files) {
    try {
      const file = await readFolderFile(folder, rel)
      const parse = parseOligoTable(file.name, await file.arrayBuffer())
      if (parse.oligos.length) parses.push({ ...parse, oligos: parse.oligos.map((o) => ({ ...o, source: rel })) })
      else skippedFiles++
    } catch {
      skippedFiles++ // unreadable (locked, corrupt): counted with the rest, never dropped silently
    }
  }
  const entry: StoredOligoTable = {
    name: folder.name,
    parse: mergeOligoTables(parses),
    active: true,
    folder: { key: folderKey(folder), tables: parses.length, skippedFiles },
  }
  return { entry, scan }
}

export interface OligoTablesApi {
  tables: StoredOligoTable[]
  /** A table is being added or the set rescanned: the add buttons wait. Nothing else is held back by it (issue #197). */
  busy: boolean
  /** The lists have not been read from their files yet since this window appeared: a file list shows no oligos until then. */
  reading: boolean
  /** Merged, de-duplicated oligos across all ACTIVE tables. */
  merged: OligoTableParse
  addFiles: (files: File[]) => Promise<void>
  /** Pick a folder; every table in it (sub-folders included) with "Oligo Name" + "Sequence"
   *  columns becomes ONE entry. Picking the same folder again re-reads it. */
  addFolder: () => Promise<void>
  /** Re-read every entry from its source (issue #182), like the plasmid folders' Rescan. */
  rescan: () => Promise<void>
  /**
   * Read every FILE entry from its file, silently, and resolve to the set as the files hold it now (an entry whose file cannot be read carries `readError` and no oligos). The file is
   * the truth (see useOligoTables): called when the set appears, on focus, and by a module before it decides anything from the lists. Folders are not walked here.
   */
  refreshFiles: () => Promise<StoredOligoTable[]>
  /** By `oligoSourceId`. */
  removeTable: (id: string) => void
  /** Switch an entry on or off without removing it (by `oligoSourceId`). */
  toggleTable: (id: string) => void
  clear: () => void
}

/** Reads a file by its absolute path through the desktop app's file access; null in the web build, which has none (there a list without a path keeps its copy, see oligoSources.ts). */
function sourceReader(): SourceReader | null {
  if (!nativeFolderAt('/')) return null // nativeFolderAt answers null only when there is no native bridge
  return async (path) => {
    const [dir, name] = splitPath(path) // a list at a drive root keeps the root as its folder (io/splitPath.ts)
    const folder = dir ? nativeFolderAt(dir) : null
    if (!folder) throw new Error(`The folder of ${path} is not reachable.`)
    const file = await readFolderFile(folder, name)
    return { name: file.name, bytes: await file.arrayBuffer() }
  }
}

/**
 * ONE read for every window that shows the oligo lists (performance review 04.11.2026). Each window (Annotate primers, PCR check, Find PCR primers, Custom cloning) reads the
 * lists on every focus of the app; concurrent callers share the read in flight, and the parse of a file whose bytes are the same as last time is reused (io/oligoSources.ts: the
 * parse, an .xlsx unzip, is the cost; reading the bytes is not). Always from the FILE, never from what is stored: a project rule.
 */
// The last problem line that was recorded: the lists are read at every focus, and the same unreadable list must not fill the log.
let lastRecorded = ''
export function readOligoSources(): Promise<StoredOligoTable[]> {
  const stored = loadStoredOligoTables()
  // shared by the SOURCES being read, so a read that started before a list was added is not handed to a reader that asks after it (oligoSources.ts shareRead)
  return shareRead(sourcesKey(stored), async () => {
    const t0 = performance.now()
    const next = await readSources(stored, sourceReader())
    // a list stored without a path whose file was found beside the other lists keeps that path (oligoSources.ts locate); patched into what is stored NOW, so a change another
    // window made while this read ran is not undone
    const found = locatedPaths(stored, next)
    if (found.size) saveStoredOligoTables(loadStoredOligoTables().map((t) => (!t.folder && !t.path && found.has(t.name) ? { ...t, path: found.get(t.name) } : t)))
    const problems = readProblems(next, performance.now() - t0)
    if (problems && problems !== lastRecorded) recordHandledError(problems, { where: 'oligo tables' })
    lastRecorded = problems
    return next
  })
}

// ONE SET FOR EVERY WINDOW (whole-app review 22.11.2026). Each window that shows the lists (Annotate primers, PCR, Custom cloning) used to keep its own copy of the set and to write
// the whole copy back: a list switched off or removed in one window was still on in the next, and that window's next change put it back; a change made while the lists were being
// read threw the read away and left every file list at 0 oligos without a reason; Rescan and the add buttons committed the set as it was when they were clicked.
// Now the set has two parts and no window owns either. WHICH lists there are and their switches is what is STORED (oligoTableStore.ts), and every change is applied to what is
// stored at that moment. WHAT a file list holds is what its file held at the last read (`lastRead`, memory only), and a read only ever replaces that. Every window is handed the
// set after each change and each read.

/** What each FILE list held when its file was last read (or picked), and when that read began. Memory only; emptied when no window shows the lists, so nothing is served later. */
const lastRead = new Map<string, { entry: StoredOligoTable; at: number }>()
/** Orders reads and changes: a read that began before a list was re-read by Rescan or picked again does not put the older content back. */
let clock = 0
const readBegan = new WeakMap<Promise<StoredOligoTable[]>, number>()
/** The windows that show the lists now. */
const windows = new Set<(set: StoredOligoTable[]) => void>()

/** A file list as a thing with content: its identity and the path it is read from (a list found beside the others gets a path, and is then read from there). */
const contentKey = (t: StoredOligoTable): string => `${oligoSourceId(t)}\n${t.path ?? ''}`

/** The set as it is NOW: the stored sources with, for each file list, what its file held at the last read. A file list that has not been read yet shows no oligos. */
function currentSet(): StoredOligoTable[] {
  return unreadSources(loadStoredOligoTables(), sourceReader()).map((t) => {
    const read = t.folder ? undefined : lastRead.get(contentKey(t))?.entry
    if (!read) return t
    const { readError: _notRead, ...source } = t
    return read.readError ? { ...source, parse: read.parse, readError: read.readError } : { ...source, parse: read.parse }
  })
}

function remember(entries: StoredOligoTable[], at: number): void {
  for (const t of entries) {
    if (t.folder) continue
    const held = lastRead.get(contentKey(t))
    if (!held || held.at <= at) lastRead.set(contentKey(t), { entry: t, at })
  }
}

/** Hand the set as it is now to every window that shows it. */
function publish(): StoredOligoTable[] {
  const set = currentSet()
  const live = new Set(set.map(contentKey))
  for (const key of [...lastRead.keys()]) if (!live.has(key)) lastRead.delete(key)
  for (const show of windows) show(set)
  return set
}

/** Change the set. `update` is given the set as it is at this moment, whichever window changed it last and whatever was read meanwhile. */
function commit(update: (current: StoredOligoTable[]) => StoredOligoTable[]): void {
  const current = currentSet()
  const next = update(current)
  saveStoredOligoTables(next)
  // only what this change READ counts as content (a picked file, a rescanned list): an entry that was merely carried along keeps waiting for the read that is under way
  const was = new Map(current.map((t) => [contentKey(t), t]))
  remember(
    next.filter((t) => was.get(contentKey(t))?.parse !== t.parse || was.get(contentKey(t))?.readError !== t.readError),
    ++clock,
  )
  publish()
}

// THE FILE IS THE TRUTH (03.11.2026: no intermediate store, the Excel list is read anew every time; 10.11.2026, issue #196: an intermediate copy
// has no reason to exist). Nothing of a file list is stored but its source, so its oligos come from the file whenever the set is used: when
// it appears, when the app gets the focus back (the list was edited in Excel meanwhile), and before a module numbers or adds oligos. A file that cannot be read (locked, gone,
// on a drive that is not there) gives an entry with NO oligos and `readError`, never an older answer. Folders are left to Rescan, because walking a lab share takes seconds.
// Starts from the STORED sources, and what it finds goes to every window: on top of the set as it is when the read lands, so a change made meanwhile stands and still gets the
// content (it used to throw the read away).
async function refreshFiles(): Promise<StoredOligoTable[]> {
  const read = readOligoSources()
  if (!readBegan.has(read)) readBegan.set(read, ++clock) // concurrent callers share one read (shareRead)
  remember(await read, readBegan.get(read)!)
  return publish()
}

/**
 * The persisted oligo-table set, the same one in every window. `active` gates the (re)load: pass the dialog/
 * window's open state so the set is shown and read when it appears. Add/remove/switch persist immediately
 * (localStorage) and show in every window.
 */
export function useOligoTables(active: boolean): OligoTablesApi {
  const [tables, setTables] = useState<StoredOligoTable[]>([])
  const [busy, setBusy] = useState(false)
  const [reading, setReading] = useState(false)

  useEffect(() => {
    if (!active) return
    const show = (set: StoredOligoTable[]) => setTables((prev) => (sameEntries(prev, set) ? prev : set))
    windows.add(show)
    show(currentSet()) // the set as every other window shows it; a file list not read yet shows no oligos until its file has been read, a moment later
    // ...and on a network share "a moment" can be seconds: `reading` lets a window say so instead of showing empty lists without a word (issue #197)
    let live = true
    setReading(true)
    void refreshFiles().finally(() => {
      if (live) setReading(false)
    })
    return () => {
      live = false
      windows.delete(show)
      if (!windows.size) lastRead.clear()
    }
  }, [active])

  // back from Excel (or anywhere else): the lists are read again
  useEffect(() => {
    if (!active) return
    let last = 0
    const onFocus = () => {
      if (Date.now() - last < 1000) return
      last = Date.now()
      void refreshFiles()
    }
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [active])

  const addFiles = useCallback(
    async (files: File[]) => {
      if (files.length === 0) return
      try {
        setBusy(true)
        // Picking a file whose NAME is already loaded RE-READS it (issue #101). It used to be
        // skipped in silence: no chip appeared, no count changed, no message — from the outside the
        // button had done nothing at all. And the case is the normal one, because an oligo table is
        // a living file: primers get appended to it and the same table is picked again to pull them
        // in. Skipping meant the old copy — held in localStorage across sessions — quietly won.
        const read: StoredOligoTable[] = []
        for (const file of files) {
          if (read.some((t) => t.name === file.name)) continue // the same file picked twice in ONE dialog
          try {
            // The path (packaged app) is what lets Rescan read the file again (issue #182).
            read.push({ name: file.name, path: taggedSourcePath(file), parse: parseOligoTable(file.name, await file.arrayBuffer()) })
          } catch (err) {
            window.toastr?.error(`${file.name}: ${(err as Error).message}`, 'Could not read the oligo table')
          }
        }
        if (!read.length) return
        const byName = new Map(read.map((t) => [t.name, t]))
        // Replace in place (a reloaded table keeps its position in the chip row), then append the
        // genuinely new ones. Only FILE entries can be replaced by a file: a folder may carry the
        // same name. Applied to the set as it is NOW, after the files were read: the set of the
        // click may be older (another window, a switch made while the file was being read).
        let was: StoredOligoTable[] = []
        commit((current) => {
          was = current
          const fresh = read.filter((t) => !current.some((old) => !old.folder && old.name === t.name))
          return [...current.map((t) => (t.folder ? t : byName.get(t.name) ?? t)), ...fresh]
        })

        // Every path through this button now says what it did. A reload that changes nothing is
        // still an answer — "that file holds what is already loaded" — and it is the answer the
        // silent version withheld.
        const reloaded = read.filter((t) => was.some((old) => !old.folder && old.name === t.name))
        // No oligos in what was read: either the columns are not there, or the list has them and no oligo yet (a fresh personal list,
        // a valid target of Number oligos). The message names which (whole-app review, packet 3).
        if (read.every((t) => t.parse.oligos.length === 0)) {
          if (read.some((t) => !t.parse.columnsFound)) window.toastr?.warning('No “Oligo Name” and “Sequence” columns found.', 'Unrecognized table')
          else window.toastr?.info(`${read.map((t) => t.name).join(', ')} ${read.length === 1 ? 'holds' : 'hold'} no oligos.`, 'Empty oligo table')
        } else if (reloaded.length) {
          const before = reloaded.reduce((a, t) => a + (was.find((o) => !o.folder && o.name === t.name)?.parse.oligos.length ?? 0), 0)
          const after = reloaded.reduce((a, t) => a + t.parse.oligos.length, 0)
          window.toastr?.info(
            after === before
              ? `${reloaded.map((t) => t.name).join(', ')} reloaded: unchanged, ${after} oligo${after === 1 ? '' : 's'}.`
              : `${reloaded.map((t) => t.name).join(', ')} reloaded: ${after} oligo${after === 1 ? '' : 's'} (previously ${before}).`,
            'Oligo table updated',
          )
        }
      } finally {
        setBusy(false)
      }
    },
    [],
  )

  const addFolder = useCallback(async () => {
    const folder = await pickPlasmidFolder()
    if (!folder || !(await ensureReadPermission(folder))) return
    try {
      setBusy(true)
      const { entry, scan } = await readFolderEntry(folder)
      const id = oligoSourceId(entry)
      let at = -1
      commit((current) => {
        at = current.findIndex((t) => oligoSourceId(t) === id)
        return at >= 0 ? current.map((t, i) => (i === at ? { ...entry, active: t.active } : t)) : [...current, entry]
      })

      // Everything the scan did NOT take is counted in the message: files without the
      // two columns, and a walk that stopped before the end of the folder.
      const { tables: found, skippedFiles } = entry.folder!
      const parts = [`${formatNumber(found)} table${found === 1 ? '' : 's'}, ${formatNumber(entry.parse.oligos.length)} oligos`]
      if (skippedFiles) parts.push(`${formatNumber(skippedFiles)} file${skippedFiles === 1 ? '' : 's'} without “Oligo Name” and “Sequence” columns skipped`)
      if (scan.truncated) parts.push(`incomplete: ${describeScanLimit(scan.reason)}`)
      const say = found ? window.toastr?.info : window.toastr?.warning
      say?.(parts.join('; ') + '.', `${folder.name}${at >= 0 ? ' reloaded' : ''}`)
    } catch (err) {
      window.toastr?.error(fileErrorText(err, 'read'), 'Could not read the folder')
    } finally {
      setBusy(false)
    }
  }, [])

  // Issue #182: re-read every entry from where it came from, the way the plasmid folders' Rescan
  // does. Possible because an entry now carries its source PATH (a folder's key is its path in the
  // packaged app, a file entry keeps the path of the file picked). An entry without one (stored
  // before this existed, or added in the web build) is named in the message, never skipped silently.
  const rescan = useCallback(async () => {
    const atStart = currentSet()
    if (!atStart.length) return
    try {
      setBusy(true)
      // what each entry's source holds now, by identity: put onto the set as it is when the reading is done (see below)
      const reread = new Map<string, StoredOligoTable>()
      const changes: string[] = []
      const failed: string[] = []
      const noSource: string[] = []
      const dirs = listFolders(atStart)
      for (const t of atStart) {
        const before = t.parse.oligos.length
        try {
          let fresh: StoredOligoTable | null = null
          if (t.folder) {
            const folder = nativeFolderAt(t.folder.key)
            if (folder) fresh = (await readFolderEntry(folder)).entry
          } else {
            // a file entry is read exactly as every use reads it (one stored without a path is looked for beside the other lists); one that cannot be read comes back
            // without oligos and with its reason, the older answer is not kept
            const read = await readFileEntry(t, sourceReader(), dirs)
            if (read.readError === NO_STORED_PATH) {
              noSource.push(t.name)
              reread.set(oligoSourceId(t), read)
              continue
            }
            if (read.readError) {
              failed.push(`${t.name}: ${read.readError}`)
              reread.set(oligoSourceId(t), read)
              continue
            }
            if (!t.path && read.path) {
              reread.set(oligoSourceId(t), read)
              changes.push(`${t.name} ${formatNumber(read.parse.oligos.length)}, read from ${read.path}`)
              continue
            }
            fresh = read
          }
          if (!fresh) {
            noSource.push(t.name)
            continue
          }
          reread.set(oligoSourceId(t), { ...fresh, name: t.name })
          const after = fresh.parse.oligos.length
          changes.push(after === before ? `${t.name} unchanged (${formatNumber(after)})` : `${t.name} ${formatNumber(after)} (previously ${formatNumber(before)})`)
        } catch (err) {
          failed.push(`${t.name}: ${(err as Error).message}`)
        }
      }
      // The reading took its time (a folder on a share: seconds). Whatever was switched, removed or added meanwhile, in this window or another, stands: each entry that is still
      // there gets what its source holds now and keeps the switch it has now.
      commit((current) =>
        current.map((t) => {
          const now = reread.get(oligoSourceId(t))
          return now ? { ...now, active: t.active } : t
        }),
      )
      const parts = [...changes]
      if (noSource.length) parts.push(`no stored file location and not found beside the other tables, add the file again: ${noSource.join(', ')}`)
      if (failed.length) parts.push(`could not be read: ${failed.join('; ')}`)
      const say = failed.length || noSource.length ? window.toastr?.warning : window.toastr?.info
      say?.(parts.join('; ') + '.', 'Oligo tables rescanned')
    } finally {
      setBusy(false)
    }
  }, [])

  const removeTable = useCallback((id: string) => commit((current) => current.filter((t) => oligoSourceId(t) !== id)), [])
  const toggleTable = useCallback((id: string) => commit((current) => current.map((t) => (oligoSourceId(t) === id ? { ...t, active: !isOligoSourceActive(t) } : t))), [])
  const clear = useCallback(() => commit(() => []), [])

  const merged = useMemo(
    () =>
      mergeOligoTables(
        tables.filter(isOligoSourceActive).map((t) => ({
          ...t.parse,
          oligos: t.parse.oligos.map((o) => (o.source ? o : { ...o, source: t.name })),
        })),
      ),
    [tables],
  )

  return { tables, busy, reading, merged, addFiles, addFolder, rescan, refreshFiles, removeTable, toggleTable, clear }
}
