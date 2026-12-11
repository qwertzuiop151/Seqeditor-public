// FB-14 / FB-25 — Quick-open by name across ONE OR MORE shared folders. Add the folders you keep
// constructs in (e.g. the institute plasmid share AND your personal DNA-maps folder), then type a
// construct name and pick it from an autocomplete list that spans all of them. Uses the File System
// Access API (web) or the native Electron backend (persisted folder list); see src/io/quickOpen.ts.
//
// TWO FIELDS, ONE STATE (2026-10-09). The start screen used to draw a big field that was only a
// picture: clicking it handed focus to the real field in the top bar, and a first-time user did
// not see that anything had happened. Now the start screen holds a REAL second field. The folder
// set, the file list, the scan notice and the recently-opened list live in `QuickOpenProvider`
// (mounted once, by the Workspace); each field keeps only what is its own — the typed text, whether
// its list is open, the highlighted row. So a folder added in the big field is in the top bar the
// same moment, the folders are read once, and the top bar's focus registration survives the start
// screen unmounting (two independent instances would have broken all three).
import { createContext, useContext, useEffect, useMemo, useRef, useState, type CSSProperties, type MutableRefObject, type ReactNode } from 'react'
import { folderScanProgressText, listAllFolderFiles, readFolderFile, matchFolderFiles, remapFolderFiles, leaf, nativeFolderAt, type QuickOpenFolder, type QuickOpenFile } from '../io/quickOpen'
import { loadCachedFiles, saveCachedFiles, quickOpenFolderListKey } from '../io/quickOpenFileCache'
import { useFolderSet, folderKey } from '../io/useFolderSet'
import { useRecentConstructs, recentKey, recentRank, recentItems, RECENT_LIMIT, rowsToList, documentKey, documentKindLabel, isDocumentKey, pathOfDocumentKey } from '../io/recentConstructs'
import { useOutsideClose } from './useOutsideClose'
import { FolderChips, FolderScanStatus, ScanNotice, type ScanNoticeState } from './FolderBar'
import { NextFieldGo, nextFieldClass } from '../ui/nextStepField'
import { registerQuickOpenFocus } from './quickOpenFocus'
import { fetchNcbiRecord, parseAccession } from '../io/ncbiFetch'
import { fileErrorText } from '../io/fileErrorText'
import { idOfFile } from '../search/librarySearch'

interface QuickOpenApi {
  supported: boolean
  folders: QuickOpenFolder[]
  files: QuickOpenFile[]
  ready: boolean
  scan: ScanNoticeState | null
  rescanning: boolean
  /** A walk is running: the sequence files found so far (UI prototype c; null when no walk runs). The window says so where the user looks. */
  scanning: { found: number } | null
  /** Ranked matches for a query; with nothing typed, the recently opened constructs lead (#95). */
  matchesFor: (query: string) => QuickOpenFile[]
  /** How many of the (untyped) matches are the recently-opened run — 0 while a query is typed. */
  recentShown: (matches: QuickOpenFile[], query: string) => number
  addFolder: () => Promise<void>
  /** Add the folder of a known path without a dialog (UI prototype e: the offer after a single file was opened). */
  addFolderPath: (path: string) => Promise<void>
  /** The stored folder set has been read (before that an empty set means "not known yet", not "none"). */
  restored: boolean
  removeFolder: (idx: number) => Promise<void>
  grantAndList: () => Promise<void>
  rescan: () => Promise<void>
  refreshIfStale: () => void
  /** Read and open one match. Resolves true when it opened; false means it was gone (said in a toast). */
  openMatch: (m: QuickOpenFile) => Promise<boolean>
  /** Download a record from NCBI by accession and open it. Resolves true when it opened. */
  openNcbi: (accession: string) => Promise<boolean>
}

const QuickOpenContext = createContext<QuickOpenApi | null>(null)

/** The files a walk found, with the folder list they were found in: a file carries the INDEX of its folder in that list. */
interface Listing {
  files: QuickOpenFile[]
  of: QuickOpenFolder[]
}
const NO_LISTING: Listing = { files: [], of: [] }
const NO_MATCHES: QuickOpenFile[] = []
/** A row of the list that is a DOCUMENT (an assembly, an alignment, a design) has no folder: its `folderIdx` is `-1 - n`, n being its place in the list of documents, its `folderName` says what kind it is, its `rel` is the file name. */
const isDocumentRow = (f: QuickOpenFile): boolean => f.folderIdx < 0

export function QuickOpenProvider({ onOpen, children }: { onOpen: (file: File, opts?: { sourceKey?: string }) => void; children: ReactNode }) {
  const [listing, setListing] = useState<Listing>(NO_LISTING)
  const [ready, setReady] = useState(false)
  // 1b: what the last walk reported. Null = never scanned; truncated = the list below is short
  // and the user must be told, not left to conclude the construct isn't there.
  const [scan, setScan] = useState<ScanNoticeState | null>(null)

  // issue #49: this file list is a SNAPSHOT of the folders taken when they were picked. Files renamed,
  // moved, added or deleted on disk afterwards left Quick-open offering names that no longer exist
  // (opening them threw a raw filesystem error) and hiding new ones. It now refreshes three ways:
  // explicitly via ⟳ Rescan, quietly when the dropdown is opened and the snapshot has gone stale,
  // and automatically when opening a file actually fails.
  const STALE_AFTER_MS = 30_000
  const listedAtRef = useRef(0)
  // True once a real folder walk has published its result, so the instant cache (issue #190) is only
  // served BEFORE the walk lands and can never replace fresher files with the stored ones.
  const walkedRef = useRef(false)
  // A stored list of an earlier session is on screen (issue #190): a first walk then does not show its partial list over it.
  const cachedShownRef = useRef(false)
  const [rescanning, setRescanning] = useState(false)
  // UI prototype c (a folder scan that showed nothing read as a broken app): how far the
  // running walk is, said on the start screen's chip and field, in the Digest picker; and on a first walk the files already found are offered.
  const [scanning, setScanning] = useState<{ found: number } | null>(null)
  // ONLY THE LATEST WALK PUBLISHES (whole-app review 22.11.2026). Walks overlap: the one at start or on a stale list can take the 8 s limit on
  // a share, and a folder removed meanwhile starts another, which is done first. The older one then put its list back, with the folder
  // indices of a set that no longer existed: the removed folder's constructs were offered again, and the others opened from the wrong folder
  // or not at all and without a word. Each walk takes a number; one that is not the latest when it lands publishes nothing.
  const walkSeqRef = useRef(0)
  /** Walk the given folders and publish the result + its completeness. The one place that lists. Every walk is the whole walk. */
  const listInto = async (fs: QuickOpenFolder[]): Promise<QuickOpenFile[]> => {
    const seq = ++walkSeqRef.current
    if (fs.length === 0) {
      setListing(NO_LISTING)
      setScan(null)
      setReady(false)
      setRescanning(false)
      return []
    }
    const key = quickOpenFolderListKey(fs)
    setRescanning(true)
    setScanning({ found: 0 })
    // A FIRST walk of this set (nothing listed for it yet, no stored list shown): what is found is offered at once, so a name can be typed
    // while the rest is still read. A rescan of a set already listed keeps the old list until the walk is done (it never shrinks on screen).
    let partial: QuickOpenFile[] | null = null
    try {
      const res = await listAllFolderFiles(fs, (p) => {
        if (seq !== walkSeqRef.current) return
        setScanning({ found: p.found })
        if (walkedRef.current && listedAtRef.current) return
        partial = partial ? partial.concat(p.files) : p.files
        if (!cachedShownRef.current) {
          setListing({ files: partial, of: fs })
          setReady(true)
        }
      })
      if (seq !== walkSeqRef.current) return res.files // a later walk is under way or done: this list is of a set that may no longer exist
      walkedRef.current = true
      setListing({ files: res.files, of: fs })
      setScan({ truncated: res.truncated, reason: res.reason, truncatedFolders: res.truncatedFolders, unreadableFolders: res.unreadableFolders })
      listedAtRef.current = Date.now()
      setReady(true)
      // Remember this list so the NEXT session can show it at once (issue #190). Keyed on the folder
      // list in order, because a QuickOpenFile carries its folder's index.
      void saveCachedFiles(key, res.files, { truncated: res.truncated, reason: res.reason, truncatedFolders: res.truncatedFolders, unreadableFolders: res.unreadableFolders }, Date.now())
      return res.files
    } finally {
      if (seq === walkSeqRef.current) {
        setRescanning(false)
        setScanning(null)
      }
    }
  }

  // Show the cached file list the instant the folders are known, then walk them for real (issue #190). The walk starts FIRST and runs beside
  // the read of the stored list, so reading it never delays the walk; the stored list is shown only if it lands before the walk does, and
  // the walk replaces it either way.
  const publishCachedThenWalk = async (next: QuickOpenFolder[]) => {
    const walk = listInto(next)
    void walk.catch(() => undefined) // awaited below; this only keeps a failure from being reported as unhandled while the cache is read
    const seq = walkSeqRef.current
    if (next.length) {
      const key = quickOpenFolderListKey(next)
      const cached = await loadCachedFiles(key)
      if (cached && seq === walkSeqRef.current) {
        if (!walkedRef.current) {
          cachedShownRef.current = true
          setListing({ files: cached.files, of: next })
          setScan(cached.scan)
          setReady(true)
        }
      }
    }
    await walk
  }

  const folderSet = useFolderSet(publishCachedThenWalk)

  // Issue #95: with nothing typed, lead with the constructs that were opened last. The
  // alphabetical head of a shared plasmid folder is the same every day and is almost never the
  // work in hand.
  const recents = useRecentConstructs()
  const folders = folderSet.folders
  // THE FILES FOLLOW THEIR FOLDERS (whole-app review 22.11.2026). A file carries the index of its folder in the list it was found in, and the
  // folder set changes at once when a chip is removed, while the list that fits it arrives a walk later. In between the files are shown
  // through the set as it is now: a removed folder's files are gone, the others carry the index their folder has now.
  const files = useMemo(() => remapFolderFiles(listing.files, listing.of.map(folderKey), folders.map(folderKey)), [listing, folders])
  // THE DOCUMENTS AMONG THE RECENTLY OPENED (issues #248 and #249, 10.12.2026): assemblies, Modular cloning windows, alignments and designs that were opened or saved are in the list beside the constructs, by name, wherever the file lies.
  // A document that lies in one of the folders of the field is one of its files already (the walk lists it): its entry is turned into the key of that file, so that it is ONE row, ranked by when it was opened.
  const recent = useMemo(() => {
    if (!recents.recent.some(isDocumentKey)) return recents.recent
    const norm = (p: string): string => p.replace(/[\\]/g, '/').toLowerCase()
    const prefixes = folders.map((f) => norm(folderKey(f)))
    const byLower = new Map(files.map((f) => [`${f.folderIdx}\u0000${f.rel.toLowerCase()}`, f] as const))
    return recents.recent.map((k) => {
      const p = pathOfDocumentKey(k)
      if (!p) return k
      const np = norm(p)
      for (let i = 0; i < prefixes.length; i++) {
        if (!np.startsWith(`${prefixes[i]}/`)) continue
        const f = byLower.get(`${i}\u0000${np.slice(prefixes[i].length + 1)}`)
        if (f) return recentKey(folderKey(folders[i]), f.rel)
      }
      return k
    })
  }, [recents.recent, files, folders])
  const documentPaths = useMemo(() => recent.flatMap((k) => { const p = pathOfDocumentKey(k); return p && documentKindLabel(p) ? [p] : [] }), [recent])
  const documentRows = useMemo<QuickOpenFile[]>(() => documentPaths.map((p, n) => ({ folderIdx: -1 - n, folderName: '', rel: p.split(/[\\/]/).pop() ?? p })), [documentPaths])
  const everything = useMemo(() => (documentRows.length ? [...files, ...documentRows] : files), [files, documentRows])

  // What the field asks on every render, answered once per (files, recently opened, folders, typed text): whole-app review 22.11.2026. Both
  // fields ranked the whole folder list on every render of the Workspace (a typed base, a window being resized), also with their list closed.
  const ranked = useRef<{ files: QuickOpenFile[]; recent: string[]; folders: QuickOpenFolder[]; byQuery: Map<string, QuickOpenFile[]> } | null>(null)

  const relist = () => listInto(folderSet.folders)

  // The key a file would carry in the recently-opened list. Resolved through the folder set's own
  // folderKey, so "which folder is this" is decided in ONE place (a file's folderIdx shifts as soon
  // as a folder is removed and must never be stored).
  const keyOfFile = (f: QuickOpenFile): string => {
    if (isDocumentRow(f)) return documentPaths[-1 - f.folderIdx] ? documentKey(documentPaths[-1 - f.folderIdx]) : ''
    const folder = folders[f.folderIdx]
    return folder ? recentKey(folderKey(folder), f.rel) : ''
  }
  const recentFiles = useMemo(
    () => (ready ? recentItems(everything, recent, keyOfFile, RECENT_LIMIT) : NO_MATCHES),
    // keyOfFile reads only `folders` and the paths of the documents
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ready, everything, recent, folders],
  )

  const api: QuickOpenApi = {
    supported: folderSet.supported,
    folders,
    files,
    ready,
    scan,
    rescanning,
    scanning,
    matchesFor: (query) => {
      if (!ready) return NO_MATCHES
      let held = ranked.current
      if (!held || held.files !== everything || held.recent !== recent || held.folders !== folders) held = ranked.current = { files: everything, recent, folders, byQuery: new Map() }
      let rows = held.byQuery.get(query)
      if (!rows) {
        if (held.byQuery.size >= 64) held.byQuery.clear() // every keystroke is a new text; the last ones are what is asked again
        rows = matchFolderFiles(everything, query, rowsToList(query, recentFiles.length), (f) => recentRank(recent, keyOfFile(f)))
        held.byQuery.set(query, rows)
      }
      return rows
    },
    // Where the recently-opened run ends. They sort to the front, so this is a count, not a scan for
    // stragglers — and it is 0 both when nothing was opened yet and while a query is being typed.
    recentShown: (matches, query) => (query.trim() === '' ? matches.filter((m) => recent.includes(keyOfFile(m))).length : 0),
    // Add a folder to the set (FB-25). The native/web picker navigates anywhere, so any folder
    // — the institute share, a personal DNA-maps folder, an arbitrary subfolder — can be added.
    // The picker guard, de-duplication, persistence and re-listing all live in useFolderSet.
    addFolder: async () => {
      await folderSet.addFolder()
    },
    addFolderPath: async (path) => {
      await folderSet.addFolderPath(path)
    },
    restored: folderSet.restored,
    removeFolder: (idx) => folderSet.removeFolder(idx),
    // Re-grant permission on any not-yet-permitted folders (needs a user gesture) and re-list.
    grantAndList: () => folderSet.grantAll(),
    /** Explicit refresh (⟳ Rescan) — reports the result, because "nothing visibly happened" is
     *  indistinguishable from "the button is broken" when the folder content didn't change. */
    rescan: async () => {
      const next = await relist()
      window.toastr?.success(`${next.length} file${next.length === 1 ? '' : 's'} found.`, 'Folders rescanned')
    },
    /** Quiet refresh when a dropdown is opened on a stale snapshot. Non-blocking: the list stays
     *  usable and updates when the walk finishes. */
    refreshIfStale: () => {
      if (rescanning || folders.length === 0) return
      if (Date.now() - listedAtRef.current < STALE_AFTER_MS) return
      void relist()
    },
    openMatch: async (m) => {
      if (isDocumentRow(m)) {
        // a document: read by its own path (the folder of the file need not be one of the folders of the field), routed by the Workspace like a drop; one that is gone leaves the list
        const path = documentPaths[-1 - m.folderIdx]
        if (!path) return false
        const cut = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'))
        const dir = nativeFolderAt(path.slice(0, cut))
        try {
          if (!dir) throw new Error('Native backend unavailable')
          onOpen(await readFolderFile(dir, path.slice(cut + 1)))
          return true
        } catch (err) {
          recents.forget(documentKey(path))
          window.toastr?.error(`${m.rel}: ${fileErrorText(err, 'read')} It was taken out of the list.`, 'Open failed')
          return false
        }
      }
      const folder = folders[m.folderIdx]
      if (!folder) return false
      const open = async () => {
        const file = await readFolderFile(folder, m.rel)
        onOpen(file)
        // Recorded only once the file has actually been read (issue #95): a construct that failed to
        // open is not a construct the user was working on, and putting it at the top of the list
        // would keep offering a file that is no longer there.
        recents.record(recentKey(folderKey(folder), m.rel))
      }
      try {
        await open()
        return true
      } catch {
        // issue #49: an entry that can't be read means the snapshot is out of date — the file was renamed,
        // moved or deleted while the list was showing it. Re-read the folders and retry once; only if
        // it is really gone do we say so, in those words, instead of surfacing a raw filesystem error.
        const next = await relist()
        if (next.some((f) => f.folderIdx === m.folderIdx && f.rel === m.rel)) {
          try {
            await open()
            return true
          } catch (err) {
            // Still listed and still unreadable: the file is there, and the read error is the reason (too large, locked, no
            // permission). It was reported as moved or renamed (whole-app review, packet 3; a project rule).
            const name = leaf(m.rel)
            const reason = fileErrorText(err, 'read')
            window.toastr?.error(reason.includes(name) ? reason : `${name}: ${reason}`, 'Open failed')
            return false
          }
        }
        window.toastr?.warning(`“${leaf(m.rel)}” is no longer in the folder; the list was updated.`, 'File moved or renamed')
        return false
      }
    },
    // A typed accession opens the NCBI record through the same route as a file from disk.
    openNcbi: async (accession) => {
      try {
        const file = await fetchNcbiRecord(accession)
        // One window per record (issue #99): the record's own name is its identity, as a path is a file's.
        onOpen(file, { sourceKey: `ncbi:${file.name}` })
        return true
      } catch (e) {
        window.toastr?.warning(e instanceof Error ? e.message : String(e), 'NCBI')
        return false
      }
    },
  }

  return <QuickOpenContext.Provider value={api}>{children}</QuickOpenContext.Provider>
}

export interface QuickOpenProps {
  /** 'bar' = the compact top-bar field (registers itself as THE Quick-open focus target);
   *  'hero' = the large field on the start screen. */
  variant?: 'bar' | 'hero'
  /** Lets the start screen put the caret here (a tile queued a tool and now asks for a construct). */
  inputRef?: MutableRefObject<HTMLInputElement | null>
  /** The bar field is the next step (UI prototype 5): no construct is open while another window is in front. The start screen's field
   *  decides this itself (a folder is chosen). */
  nextStep?: boolean
}

export default function QuickOpen({ variant = 'bar', inputRef: externalRef, nextStep = false }: QuickOpenProps) {
  const api = useContext(QuickOpenContext)
  const rootRef = useRef<HTMLDivElement>(null)
  const ownRef = useRef<HTMLInputElement>(null)
  const inputRef = externalRef ?? ownRef
  const [query, setQuery] = useState('')
  const [showList, setShowList] = useState(false)
  const [highlight, setHighlight] = useState(0)
  const [ncbiBusy, setNcbiBusy] = useState(false)
  const hero = variant === 'hero'

  // Issue #94: callers that want to hand the user over to the TOP-BAR field (Ctrl paths, the
  // fallback when the start screen is gone). Registered only by the bar field, and only while it
  // EXISTS (the component renders nothing where neither the File System Access API nor the Electron
  // backend is available), so a caller can tell the difference between "focused it" and "there is
  // nothing to focus" and offer the file picker instead. focus() alone is not enough: with no folder
  // chosen yet the input's own onClick is what opens the picker, so the click is replayed here.
  const supported = !!api?.supported
  useEffect(() => {
    if (hero || !supported) return
    registerQuickOpenFocus(() => {
      const el = inputRef.current
      if (!el) return false
      el.focus()
      el.click()
      return true
    })
    return () => registerQuickOpenFocus(null)
  }, [hero, supported, inputRef])

  useOutsideClose(rootRef, showList, () => setShowList(false))

  // SEARCH FIRST (the user on the prototype, 28.11.2026; project rules): with a folder chosen, the big field is the start screen's
  // next step, so it takes the caret on load. Quietly: a focus from here does not open the list, which would cover the folder row and
  // the recently opened constructs; a click or the first typed letter opens it as before.
  const heroReady = hero && !!api?.ready
  const quietFocus = useRef(false)
  useEffect(() => {
    if (!heroReady) return
    const el = inputRef.current
    if (!el || document.activeElement === el) return
    quietFocus.current = true
    el.focus()
    quietFocus.current = false
  }, [heroReady, inputRef])

  if (!api || !api.supported) return null
  const { folders, ready, files, scan, rescanning } = api
  // only while the list is shown: a closed field has no rows to rank (it re-renders with every render of the Workspace)
  const matches = showList ? api.matchesFor(query) : NO_MATCHES
  const recentShown = api.recentShown(matches, query)
  // A typed accession adds one option after the file matches: download that record from NCBI.
  const accession = parseAccession(query)
  const optionCount = matches.length + (accession ? 1 : 0)

  const addFolder = async () => {
    await api.addFolder()
    setShowList(true)
  }
  const removeFolder = async (idx: number) => {
    await api.removeFolder(idx)
    setShowList(true) // removing a pill must not close the menu — only the pill disappears
  }
  const grantAndList = async () => {
    await api.grantAndList()
    setShowList(true)
  }
  const rescan = async () => {
    await api.rescan()
    setShowList(true)
  }

  const openMatch = async (m: QuickOpenFile) => {
    const opened = await api.openMatch(m)
    if (!opened) return
    setQuery('')
    setShowList(false)
    // Give the field up when a construct has been opened (2026-07-29). Keeping focus left
    // the field looking active with no list under it, and — because the list only opened on FOCUS —
    // clicking straight back in did nothing: the focus was already there, so no focus event fired.
    // The user had to click away and back. Releasing focus also puts the keyboard where the work
    // now is: the construct that just opened.
    inputRef.current?.blur()
  }

  const openNcbi = async (acc: string) => {
    if (ncbiBusy) return
    setNcbiBusy(true)
    const opened = await api.openNcbi(acc)
    setNcbiBusy(false)
    if (!opened) return
    setQuery('')
    setShowList(false)
    inputRef.current?.blur()
  }

  /** Enter / click on option i: a file match, or the NCBI row after them. */
  const openOption = (i: number) => {
    if (i < matches.length) void openMatch(matches[i])
    else if (accession) void openNcbi(accession)
  }

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!showList || optionCount === 0) {
      if (e.key === 'ArrowDown' && ready) setShowList(true)
      return
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setHighlight((i) => Math.min(i + 1, optionCount - 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setHighlight((i) => Math.max(i - 1, 0))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      openOption(Math.min(highlight, optionCount - 1))
    } else if (e.key === 'Escape') {
      setShowList(false)
    }
  }

  const multi = folders.length > 1
  const folderTitle = folders.length
    ? `Folders: ${folders.map((f) => f.name).join(', ')}`
    : 'Choose the plasmid folder'
  // The FIRST START is its own state: with no folder yet, the field's one job is to get one. The big
  // field says so in words a newcomer can act on; the bar field keeps its short form.
  // N2 (UI prototype 28.11.2026): the bar field is THE way to open a second construct, and at 150 px with "Open construct…" it read like a
  // status field. Now it carries the search glyph of the start-screen field, is wider and says what is typed into it.
  // UI prototype 5: typing is the next step here: the start screen's field with a folder (also while it is read), the bar field when the
  // caller says so; the strong look goes as soon as something is typed.
  const isNext = query === '' && (hero ? folders.length > 0 && (ready || !!api.scanning) : nextStep && ready)
  // UI prototype c: while the folder is read, the field says so (and already finds what was read); the start screen's chip row says it too.
  const placeholder = api.scanning
    ? folderScanProgressText(api.scanning.found)
    : ready ? (hero ? 'Construct name, e.g. pUC19' : 'Open a construct by name…') : hero ? 'Choose the plasmid folder…' : 'Choose folder…'

  return (
    <div ref={rootRef} className={hero ? 'app-quickopen app-quickopen--hero' : 'app-quickopen'} data-tour={hero ? undefined : 'welcome-open'} style={{ position: 'relative', display: hero ? 'block' : 'inline-block' }}>
      {/* No separate "add folder" button in the top bar (user 2026-07-23): clicking the field
          already opens the picker on first use, and the dropdown carries the "+ Folder" control —
          a third entry point only cost top-bar space. */}
      {/* UI prototype 5: THE input field that is the next step (src/ui/nextStepField.tsx), on the start screen once a folder is chosen and in
          the bar when no construct is open; strong until something is typed, with the attached verb "Open". */}
      <div style={{ display: 'flex', alignItems: hero ? 'stretch' : 'center', gap: hero ? 0 : 4 }} className={hero ? nextFieldClass(isNext) : `bp3-input-group bp3-small ${nextFieldClass(isNext)}`}>
        {hero && <span className="app-quickopen__heroicon app-next-field__glyph" aria-hidden="true">⌕</span>}
        {!hero && <span className="bp3-icon bp3-icon-search app-next-field__glyph" aria-hidden="true" />}
        <input
          ref={inputRef}
          className={`${hero ? (ready ? 'app-quickopen__heroinput app-quickopen__heroinput--search-first' : 'app-quickopen__heroinput') : 'bp3-input bp3-small'} app-next-field__input`}
          style={hero ? undefined : inputStyle}
          placeholder={placeholder}
          value={query}
          title={folderTitle}
          aria-label={hero ? 'Open a construct by name' : 'Quick open'}
          onChange={(e) => {
            setQuery(e.target.value)
            setHighlight(0)
            setShowList(true)
          }}
          onFocus={() => {
            if (quietFocus.current) return
            if (ready) {
              setShowList(true)
              api.refreshIfStale() // issue #49: opening the list re-reads folders that went stale
            } else if (folders.length > 0 && !rescanning) void grantAndList() // not a second walk while the first one still runs
          }}
          onClick={() => {
            if (!ready && folders.length === 0) {
              void addFolder()
              return
            }
            // Opening on CLICK as well as on focus, because focus fires only on the FIRST click. Any
            // path that closes the list while the field keeps focus — opening a construct, or simply
            // pressing Escape — would otherwise leave a field that looks active and cannot be
            // reopened without clicking away first.
            if (ready) {
              setShowList(true)
              api.refreshIfStale()
            }
          }}
          onKeyDown={onKeyDown}
        />
        {(hero ? folders.length > 0 : isNext) && (
          <NextFieldGo
            label="Open"
            isNext={isNext}
            title={query.trim() ? 'Open the highlighted construct (Enter)' : 'List the constructs in the folder'}
            onClick={() => {
              if (query.trim() && optionCount > 0) openOption(Math.min(highlight, optionCount - 1))
              else {
                inputRef.current?.focus()
                if (ready) setShowList(true)
              }
            }}
          />
        )}
      </div>
      {/* UI prototype F3 (28.11.2026): the returning user's answer WITHOUT a click into the field: which folder is read (the same chips as in the list). The recently opened constructs are NOT shown here
          (issue #249, 10.12.2026: "bloat", the field shows them when it is clicked); the open list lays itself over this. */}
      {hero && folders.length > 0 && (
        <div className="app-quickopen__rest">
          <div className="app-quickopen__recent">
            <span className="app-quickopen__recenthead">{folders.length === 1 ? 'Folder' : 'Folders'}</span>
            <FolderChips folders={folders} onRemove={(i) => void removeFolder(i)} onAdd={() => void addFolder()} style={restChipsStyle}>
              <button type="button" className="bp3-button bp3-minimal bp3-small" style={{ fontSize: 11 }} disabled={rescanning} title="Rescan the folders for added, renamed or moved files" onClick={() => void rescan()}>
                ⟳ Rescan
              </button>
              <FolderScanStatus scanning={api.scanning} count={ready ? files.length : null} />
            </FolderChips>
          </div>
          <ScanNotice scan={scan} />
        </div>
      )}
      {/* Open whenever showList is set — NOT gated on folder count, so removing the last pill
          keeps the menu open (folder bar with "+ Folder" stays), instead of collapsing it. */}
      {showList && (
        <div className="app-view-menu bp3-dark" role="listbox" style={hero ? heroDropdownStyle : dropdownStyle}>
          {/* FB-25 folder manager: current folders as removable chips + add (shared FolderBar) */}
          <FolderChips folders={folders} onRemove={(i) => void removeFolder(i)} onAdd={() => void addFolder()}>
            {/* issue #49: same affordance as the library search's Rescan — for when files were added,
                renamed or moved on disk and the snapshot no longer matches the folder. */}
            {folders.length > 0 && (
              <button
                type="button"
                className="bp3-button bp3-minimal bp3-small"
                style={{ fontSize: 11 }}
                disabled={rescanning}
                title="Rescan the folders for added, renamed or moved files"
                onMouseDown={(e) => {
                  e.preventDefault()
                  void rescan()
                }}
              >
                ⟳ Rescan
              </button>
            )}
            <FolderScanStatus scanning={api.scanning} count={null} />
          </FolderChips>
          {/* 1b: a scan cut short by the time/size cap says so here, with the way out. */}
          <ScanNotice scan={scan} />
          {/* Nothing found AND nothing typed: distinguish "empty folder" from "never scanned". */}
          {ready && files.length === 0 && !scan?.truncated && (
            <div style={{ ...rowStyle, opacity: 0.6, cursor: 'default' }}>No sequence files in the selected folders.</div>
          )}
          {matches.map((m, i) => (
            <div key={`sec:${idOfFile(m.folderIdx, m.rel)}`} style={{ display: 'contents' }}>
              {/* Issue #95: name the two runs, so the changed order reads as intentional rather
                  than as a list that lost its sorting. Only while nothing is typed. */}
              {recentShown > 0 && i === 0 && <div style={sectionStyle}>Recently opened</div>}
              {recentShown > 0 && i === recentShown && <div style={sectionStyle}>All constructs</div>}
              <div
                key={idOfFile(m.folderIdx, m.rel)}
                role="option"
                aria-selected={i === highlight}
                onMouseEnter={() => setHighlight(i)}
                onMouseDown={(e) => {
                  e.preventDefault()
                  void openMatch(m)
                }}
                // Show the filename; the full path (folder-qualified when >1 folder) is the tooltip
                // so same-named constructs in different folders/sub-folders can be told apart.
                title={isDocumentRow(m) ? `${documentKindLabel(m.rel) ?? ''}: ${m.rel}` : multi ? `${m.folderName}/${m.rel}` : m.rel}
                style={{ ...rowStyle, background: i === highlight ? 'rgba(74,144,217,0.35)' : 'transparent' }}
              >
                {leaf(m.rel)}
                {multi && !isDocumentRow(m) && <span style={folderTagStyle}>{m.folderName}</span>}
                {documentKindLabel(m.rel) && <span style={folderTagStyle}>{documentKindLabel(m.rel)}</span>}
              </div>
            </div>
          ))}
          {accession && (
            <div
              role="option"
              aria-selected={highlight === matches.length}
              onMouseEnter={() => setHighlight(matches.length)}
              onMouseDown={(e) => {
                e.preventDefault()
                void openNcbi(accession)
              }}
              title={`Download ${accession} from NCBI Nucleotide`}
              style={{ ...rowStyle, background: highlight === matches.length ? 'rgba(74,144,217,0.35)' : 'transparent' }}
            >
              {accession}
              <span style={folderTagStyle}>{ncbiBusy ? 'Downloading…' : 'NCBI'}</span>
            </div>
          )}
          {ready && query.trim() !== '' && matches.length === 0 && !accession && (
            <div style={{ ...rowStyle, opacity: 0.6, cursor: 'default' }}>No file matches “{query}”.</div>
          )}
        </div>
      )}
    </div>
  )
}

/** The shared folder set and its file list, for another place that lists the same constructs (the digest
 *  windows' plasmid picker). Reading this instead of walking the folders again is what makes such a list
 *  appear at once: the walk happened at start (and the file list of the last session is shown before it). */
export function useQuickOpenApi(): QuickOpenApi | null {
  return useContext(QuickOpenContext)
}

/** Whether Quick-open exists here at all, and whether a folder is set — for the start screen's
 *  wording — plus the folder picker, for the start screen's "Choose the plasmid folder…" button. */
export function useQuickOpenState(): { supported: boolean; hasFolder: boolean; ready: boolean; addFolder: () => Promise<void> } {
  const api = useContext(QuickOpenContext)
  return {
    supported: !!api?.supported,
    hasFolder: (api?.folders.length ?? 0) > 0,
    ready: !!api?.ready,
    addFolder: async () => { await api?.addFolder() },
  }
}

const inputStyle: CSSProperties = { width: 250, fontSize: 13 }
const restChipsStyle: CSSProperties = { padding: 0, borderBottom: 'none' }
// The box keeps its size and SCROLLS (10.12.2026: the recent bucket got more items, 200, so that one scrolls further; a taller box made a short list look as if it could not scroll)
const dropdownStyle: CSSProperties = { position: 'absolute', top: '100%', left: 0, marginTop: 2, minWidth: 220, maxHeight: 320, overflowY: 'auto', zIndex: 100000 }
const heroDropdownStyle: CSSProperties = { ...dropdownStyle, right: 0, marginTop: 4, maxHeight: 380 }
const rowStyle: CSSProperties = { padding: '4px 10px', cursor: 'pointer', fontSize: 13, whiteSpace: 'nowrap', borderRadius: 3, display: 'flex', justifyContent: 'space-between', gap: 12 }
const folderTagStyle: CSSProperties = { opacity: 0.5, fontSize: 11 }
const sectionStyle: CSSProperties = { padding: '6px 10px 2px', fontSize: 10, letterSpacing: 0.5, textTransform: 'uppercase', opacity: 0.45, cursor: 'default' }
