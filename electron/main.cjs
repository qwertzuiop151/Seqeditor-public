// SeqEditor — Electron main process.
//
// A thin native shell around the pure client-side app (no backend/server). In a
// packaged build it loads the built dist/index.html over file://; in dev
// (ELECTRON_START_URL set) it loads the Vite dev server for HMR.
//
// Security: the renderer is our own trusted local app but runs no Node — so
// nodeIntegration stays off and contextIsolation on (Electron defaults). The app
// uses only web APIs (File System Access API for Save As, Blob downloads).
const { app, BrowserWindow, Menu, shell, dialog, ipcMain, net } = require('electron')
const path = require('node:path')
const fs = require('node:fs')
const os = require('node:os')

// Lazy-load main-process helpers on first IPC call so startup and second-instance exits
// avoid parsing modules that aren't needed to paint the first window.
let _quickOpenFs = null
function getQuickOpenFs() {
  if (!_quickOpenFs) _quickOpenFs = require('./quickOpenFs.cjs')
  return _quickOpenFs
}
let _atomicFileWrite = null
function getAtomicFileWrite() {
  if (!_atomicFileWrite) _atomicFileWrite = require('./atomicFileWrite.cjs')
  return _atomicFileWrite
}
let _oligoTableWriter = null
function getOligoTableWriter() {
  if (!_oligoTableWriter) _oligoTableWriter = require('./oligoTableWriter.cjs')
  return _oligoTableWriter
}
const oligoTableWriter = {
  fileState: (...args) => getOligoTableWriter().fileState(...args),
  writeFileSafely: (...args) => getOligoTableWriter().writeFileSafely(...args),
  writeIntoOpenWorkbook: (...args) => getOligoTableWriter().writeIntoOpenWorkbook(...args),
  readOpenWorkbook: (...args) => getOligoTableWriter().readOpenWorkbook(...args),
  endRunningPowerShell: () => { if (_oligoTableWriter) _oligoTableWriter.endRunningPowerShell() },
}

const DEV_URL = process.env.ELECTRON_START_URL

// The single main window, so IPC handlers can anchor dialogs to it.
let mainWindow = null

// Native SAVE bridge (FB-38 fix). The browser File System Access API (showSaveFilePicker)
// is unreliable in this Electron/institute build — the same reason quick-open went native
// (FB-27) — so "Save to a remembered location without a prompt" must go through the main
// process: showSaveDialog gives a real path (Save-As), fs.writeFile writes to it silently (Save).
// Paths the renderer is allowed to write to. `save:write` used to accept ANY path the renderer
// named — while `readFileBytes` right next to it has a proper traversal guard, so the asymmetry
// was the bug. A path earns its place here only by the user having pointed at it: either they
// picked it in the Save-As dialog, or they opened that exact file (plain Save issue #33 writes back to
// a path that came from `quickopen:readFile`, NOT from `save:dialog` — allowing only the dialog
// would break one-click Save). The set is per-session and never shrinks; it is a capability
// list, not a cache.
const writablePaths = new Set()
function allowWrite(p) {
  if (typeof p === 'string' && p) writablePaths.add(path.resolve(p))
  return p
}

// Grant from the preload's getPathForFile — a file the user drag-dropped onto the window.
// sendSync so the grant is recorded before the renderer can attempt the write.
let lastUnsavedTitles = []
ipcMain.on('unsaved:titles', (e, titles) => {
  lastUnsavedTitles = Array.isArray(titles) ? titles.map(String) : []
  e.returnValue = true
})
ipcMain.on('save:allow-path', (e, p) => {
  allowWrite(p)
  e.returnValue = true
})
// Issue #218: drag-and-dropping a folder onto the window bypasses Windows' slow IFileOpenDialog
// completely. Only called from preload's getDroppedFolderPath(file) on a genuine dropped File.
ipcMain.on('drop:is-directory', (e, p) => {
  try {
    e.returnValue = typeof p === 'string' && p.length > 0 && fs.statSync(p).isDirectory()
  } catch {
    e.returnValue = false
  }
})

// The tours (src/tour/) start by themselves only in the real app. Every review harness and gate of this repository runs the app under a remote-debugging
// port, and a tour is a modal layer that would stop each of them at its first click: under such a port there is no tour, unless the run asks for it
// (SEQEDITOR_TOURS=on, set by the tour's own gate). The renderer asks once, synchronously, before it decides.
ipcMain.on('tour:enabled', (e) => {
  e.returnValue = process.env.SEQEDITOR_TOURS === 'on' || !app.commandLine.hasSwitch('remote-debugging-port')
})

// `extensions` is an optional list of file types to offer, most-wanted first. It exists because the
// dialog's type dropdown used to be derived from the suggested NAME alone, so a GenBank construct
// could not be saved as `.sbd` — the row was simply not there (issue #136, "SAVE as doesnt allow to
// save as .sbd!!!!"). The suggested name's own extension still leads when no list is given.
const TYPE_LABELS = { gb: 'GenBank', gbk: 'GenBank', sbd: 'SeqBuilder', fasta: 'FASTA', json: 'JSON', seqaln: 'SeqEditor alignment', seqcloning: 'SeqEditor Custom cloning', seqgoldengate: 'SeqEditor Modular cloning' }
ipcMain.handle('save:dialog', async (_e, suggestedName, extensions) => {
  const ext = String(suggestedName || '').split('.').pop()
  const wanted = Array.isArray(extensions) && extensions.length
    ? extensions.map((x) => String(x).toLowerCase().replace(/^[.]/, ''))
    : ext ? [ext.toLowerCase()] : []
  const filters = wanted.length
    ? [
        ...wanted.map((x) => ({ name: `${TYPE_LABELS[x] || x.toUpperCase()} (*.${x})`, extensions: [x] })),
        { name: 'All files', extensions: ['*'] },
      ]
    : undefined
  const res = await dialog.showSaveDialog(mainWindow, {
    defaultPath: suggestedName || undefined,
    filters,
    properties: ['dontAddToRecent'],
  })
  return res.canceled || !res.filePath ? null : allowWrite(res.filePath)
})

// Live codon-usage lookup against the FDA HIVE-CUTs / CoCoPUTs database (dnahive.fda.gov).
// Routed through Electron's `net.fetch` in the main process so it respects OS/institute proxies
// and avoids file:// CORS blocks; strictly allowlisted to `https://dnahive.fda.gov/dna.cgi?...`.
ipcMain.handle('codon:fetchCocoputs', async (_e, url) => {
  const s = String(url || '')
  let parsed
  try {
    parsed = new URL(s)
  } catch {
    throw new Error('Invalid codon database URL.')
  }
  if (parsed.protocol !== 'https:' || parsed.hostname !== 'dnahive.fda.gov' || parsed.pathname !== '/dna.cgi') {
    throw new Error('Only FDA CoCoPUTs (dnahive.fda.gov/dna.cgi) requests are permitted.')
  }
  const ac = new AbortController()
  const timer = setTimeout(() => ac.abort(), 15000)
  try {
    const res = await net.fetch(parsed.toString(), { signal: ac.signal })
    if (!res.ok) throw new Error(`CoCoPUTs returned HTTP ${res.status}.`)
    return await res.text()
  } catch (err) {
    if (err && err.name === 'AbortError') throw new Error('Request to FDA CoCoPUTs timed out after 15 s.')
    throw err
  } finally {
    clearTimeout(timer)
  }
})

// The `.sbd` SEED: pUC19 carrying a SeqBuilder file's view state, shipped beside this script, which the save path patches
// into whatever construct is being written. Read here, in main, because the renderer runs from
// file:// in the packaged app and fetching an asset from there is precisely the failure of #139.
ipcMain.handle('sbd:seed', async () => {
  const seedPath = path.join(__dirname, 'sbd-seed.sbd')
  const bytes = await fs.promises.readFile(seedPath)
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
})
ipcMain.handle('save:write', async (_e, filePath, text) => {
  const full = path.resolve(String(filePath))
  if (!writablePaths.has(full)) throw new Error('Refusing to write to a path the user has not chosen')
  // This channel carries TEXT. A `.sbd` is a binary SeqBuilder file and is written by `save:writeBytes` only: text in a `.sbd` is a file neither program can open.
  if (/\.sbd$/i.test(full)) throw new Error('Text is not written to a .sbd file')
  // Through a temp file and a rename: the file on disk is the old one or the new one, never an empty or half written one.
  await getAtomicFileWrite().writeFileAtomic(full, String(text), 'utf8')
  return true
})

// Keep the file as it was BEFORE this program ever touched it.
//
// The risk being guarded is narrow and specific: a `.sbd` is a proprietary binary that is only
// partly decoded, so a writer bug corrupts a construct the user cannot re-derive. What they want
// back in that case is the file SeqBuilder made — not the state before the most recent save, which
// may already be damaged. So the backup is written ONCE and never overwritten: a rolling `.bak`
// would be replaced by a broken copy on the second save, exactly when it is needed.
async function backupOnce(full) {
  const bak = `${full}.original.bak`
  try {
    await fs.promises.access(bak)
    return null // already have the original
  } catch {
    // no backup yet
  }
  try {
    await fs.promises.copyFile(full, bak)
    return bak
  } catch (err) {
    if (err && err.code === 'ENOENT') return null // new file, nothing to preserve
    throw err
  }
}

// Binary write, for formats that are not text. Same allowlist as `save:write` — a second write
// channel that skipped it would quietly undo the hardening of the first.
// The once-only original backup is the rule of the `.sbd` (see backupOnce). Other binaries on this
// channel are exports the app regenerates (the Linear map's .pptx); a backup of those was a stale
// `<name>.pptx.original.bak` left in the user's folder unannounced (whole-app review, packet 3).
ipcMain.handle('save:writeBytes', async (_e, filePath, bytes) => {
  const full = path.resolve(String(filePath))
  if (!writablePaths.has(full)) throw new Error('Refusing to write to a path the user has not chosen')
  const backup = /\.sbd$/i.test(full) ? await backupOnce(full) : null
  await getAtomicFileWrite().writeFileAtomic(full, Buffer.from(bytes))
  return { written: true, backup }
})

// Oligo tables (.xlsx): the oligos of a plan are written INTO the user's own list (03.11.2026). Same allowlist as the writes above, plus: only .xlsx, and the file
// must be there. Three steps, the renderer drives them (src/io/oligoTableWriteNative.ts): look at the file, then either replace it safely (it is closed) or write into the
// workbook the running Excel has open (it is locked by Excel). Details and reasons in oligoTableWriter.cjs.
function oligoTablePath(p) {
  const full = path.resolve(String(p))
  if (!writablePaths.has(full)) throw new Error('Refusing to write to a path the user has not chosen')
  if (!/\.xlsx$/i.test(full)) throw new Error('Only .xlsx oligo tables are written')
  return full
}
ipcMain.handle('oligotable:state', (_e, p) => oligoTableWriter.fileState(oligoTablePath(p)))
ipcMain.handle('oligotable:writeFile', (_e, p, bytes) =>
  oligoTableWriter.writeFileSafely(oligoTablePath(p), bytes, path.join(app.getPath('userData'), 'oligo-table-backups')),
)
// the cells of the renderer's plan (src/io/oligoTableWrite.ts planOligoWrite); the script decides nothing, it checks that each cell is as planned and sets it
const cellsOf = (xs, withText) =>
  (Array.isArray(xs) ? xs : []).map((c) => ({ row: Math.trunc(Number(c.row)), col: Math.trunc(Number(c.col)), text: String(c.text ?? ''), ...(withText ? { expect: String(c.expect ?? ''), like: c.like == null ? null : Math.trunc(Number(c.like)) } : {}) }))
ipcMain.handle('oligotable:writeOpen', (_e, p, sheet, writes, guards) => oligoTableWriter.writeIntoOpenWorkbook(oligoTablePath(p), sheet ? String(sheet) : '', cellsOf(writes, true), cellsOf(guards, false)))
// The list as the running Excel has it open, saved or not (12.11.2026: a list that is open in Excel is numbered after the open workbook). Read only.
ipcMain.handle('oligotable:readOpen', (_e, p) => oligoTableWriter.readOpenWorkbook(oligoTablePath(p)))
// a PowerShell still talking to Excel when the app ends is ended with it (it would keep Excel alive in the background, see oligoTableWriter.cjs)
app.on('will-quit', () => oligoTableWriter.endRunningPowerShell())

// FB-27 + Issue #218 — native Quick-open backend. The renderer (via preload's `seqEditorNative`)
// asks the main process to pick a folder and read files, sidestepping the browser
// File System Access API's block on well-known / network folders. Read-only.
// On a new PC (first pick in the process), start at the local user home folder rather than
// Quick Access / redirected Desktop and pass `dontAddToRecent` (FOS_DONTADDTORECENT) so Windows
// avoids probing roaming/recent network links before showing the dialog.
let hasPickedFolder = false
function safeLocalDefaultPath() {
  try {
    const home = os.homedir()
    return home && fs.existsSync(home) ? home : undefined
  } catch {
    return undefined
  }
}
ipcMain.handle('quickopen:pickFolder', async () => {
  const opts = {
    title: 'Select folder',
    properties: ['openDirectory', 'dontAddToRecent'],
    ...(!hasPickedFolder ? { defaultPath: safeLocalDefaultPath() } : {}),
  }
  const res = await dialog.showOpenDialog(mainWindow, opts)
  if (res.canceled || !res.filePaths[0]) return null
  hasPickedFolder = true
  return res.filePaths[0]
})
// issue #101 (and #91 before it, same fault, same machine): on the institute PC the hidden
// `<input type="file">` behind "Add table…" opened no picker at all — the button did nothing, with
// nothing to click and nothing to read. It was never explained and it came back. What IS known is
// that main-process dialogs open on that machine: Save-As works there, and quick-open's folder
// picker is native for the same reason (FB-27, the File System Access API being blocked).
//
// So the renderer no longer depends on an HTML file input where a native dialog is available. The
// file is read here and handed over as bytes; the renderer's DOM input stays as the web-build path.
// Each opened path earns plain-Save rights, exactly as `quickopen:readFile` does — the user pointed
// at this file, so Save must be able to write back to it (issue #33).
ipcMain.handle('open:pickFiles', async (_e, opts) => {
  const filters = Array.isArray(opts?.filters) && opts.filters.length ? opts.filters : undefined
  const res = await dialog.showOpenDialog(mainWindow, {
    title: opts?.title || 'Open',
    filters,
    properties: opts?.multi === false ? ['openFile', 'dontAddToRecent'] : ['openFile', 'multiSelections', 'dontAddToRecent'],
  })
  if (res.canceled || !res.filePaths.length) return []
  const out = []
  for (const full of res.filePaths) {
    // Through readFileBytes, which checks the size BEFORE the read (whole-app review, packet 3): a
    // sequencing run of several hundred MB was read whole and copied over IPC only to be refused by
    // the renderer, and a file over 2 GiB threw, which the renderer recorded as a dialog that never
    // appeared. A file that cannot be read comes back with its reason instead of its bytes: the
    // dialog did open, and what failed is the read.
    try {
      const { name, data } = await getQuickOpenFs().readFileBytes(path.dirname(full), path.basename(full))
      allowWrite(full)
      // A plain ArrayBuffer over IPC; the renderer wraps it in a File with the path attached.
      out.push({ name, path: full, data })
    } catch (err) {
      out.push({ name: path.basename(full), path: full, error: err && err.message ? err.message : String(err) })
    }
  }
  return out
})

// UI prototype c: with a scan id the walk reports its progress on 'quickopen:listProgress' (quickOpenFs.cjs listFolder), so the window shows
// that it is reading and finds what was read already.
ipcMain.handle('quickopen:listFolder', (e, dir, exts, scanId) =>
  getQuickOpenFs().listFolder(dir, exts, scanId ? (p) => { if (!e.sender.isDestroyed()) e.sender.send('quickopen:listProgress', scanId, p) } : undefined))
ipcMain.handle('quickopen:readFile', async (_e, dir, name) => {
  const res = await getQuickOpenFs().readFileBytes(dir, name)
  // issue #33 — opening a file is what earns it plain-Save rights: the user pointed at this exact
  // path, and Save must write back to it with no prompt. readFileBytes has already rejected any
  // traversal outside `dir`, so `res.path` is a real file the user chose.
  allowWrite(res.path)
  return res
})

// BL-10: remove the native window menu bar entirely. The app's own top chrome
// bar + OVE's in-app File/Edit/View/Tools/Help menu are the single source of
// commands; Electron's default File/Edit/View/Window/Help menu is redundant
// stacked chrome. Clearing it app-wide (before any window opens) also frees the
// Alt-key from toggling a hidden menu.
Menu.setApplicationMenu(null)

// issue #61 — the app icon (window frame, taskbar, alt-tab). Packaged, it sits next to this file
// (the packaging script copies it into resources/app/electron); in dev it comes from build/.
// Falling back rather than throwing: a missing icon must never stop the app from starting.
function appIconPath() {
  const candidates = [path.join(__dirname, 'icon.ico'), path.join(__dirname, '..', 'build', 'icon.ico')]
  return candidates.find((p) => fs.existsSync(p))
}

function createWindow() {
  const icon = appIconPath()
  const win = new BrowserWindow({
    width: 1600,
    height: 1000,
    backgroundColor: '#181c20', // matches the app's dark chrome to avoid a white flash
    title: 'SeqEditor',
    ...(icon ? { icon } : null),
    autoHideMenuBar: true, // BL-10: no native menu bar (belt-and-suspenders with setApplicationMenu(null))
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
      preload: path.join(__dirname, 'preload.cjs'),
    },
  })

  // issue #127: open MAXIMIZED. The width/height above stay as the size the window restores to when
  // it is un-maximized — the same shape as issue #107 inside the app, where a document window opens
  // maximized while its cascade geometry is still computed and kept.
  win.maximize()

  mainWindow = win
  rendererReady = false
  win.on('closed', () => {
    if (mainWindow === win) {
      mainWindow = null
      rendererReady = false
    }
  })
  win.webContents.on('did-start-loading', () => {
    rendererReady = false
  })

  // If the lightweight launcher asked us to cache this unpacked portable runtime locally,
  // stage it quietly in the background AFTER the initial UI has loaded so launch #2+ is instant.
  if (stageUnpackedTarget && !stageScheduled) {
    stageScheduled = true
    win.webContents.once('did-finish-load', () => {
      setTimeout(() => {
        const { stageUnpackedApp } = require('./fastLaunch.cjs')
        void stageUnpackedApp({
          sourceDir: path.dirname(process.execPath),
          targetDir: stageUnpackedTarget,
          version: app.getVersion(),
        })
      }, 800)
    })
  }

  // FB-42 fix — show a NATIVE "unsaved changes" dialog when the renderer's beforeunload guard
  // tries to cancel a close. Electron does NOT surface a dialog for a cancelled beforeunload on
  // its own (the window just refused to close, with no message); this event is the idiomatic hook.
  // Calling event.preventDefault() here IGNORES the beforeunload cancel and lets the close proceed.
  win.webContents.on('will-prevent-unload', (event) => {
    // Names the windows (reported by the renderer just before) and asks nothing the two buttons
    // cannot answer: "Save them first?" sat above "Close anyway / Cancel" (newcomer audit 2026-10-10).
    const titles = lastUnsavedTitles.slice(0, 8)
    const more = lastUnsavedTitles.length - titles.length
    const choice = dialog.showMessageBoxSync(win, {
      type: 'warning',
      buttons: ['Close anyway', 'Cancel'],
      defaultId: 1,
      cancelId: 1,
      title: 'Unsaved changes',
      message: titles.length
        ? `Unsaved changes in: ${titles.join(', ')}${more > 0 ? ` and ${more} more` : ''}.`
        : 'Unsaved changes in open windows.',
      detail: 'Closing discards the changes.',
    })
    if (choice === 0) event.preventDefault() // "Close anyway" → allow the unload
  })

  // Open target=_blank / external links in the system browser, not a new Electron
  // window.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) {
      void shell.openExternal(url)
      return { action: 'deny' }
    }
    return { action: 'allow' }
  })

  if (DEV_URL) {
    void win.loadURL(DEV_URL)
    win.webContents.openDevTools({ mode: 'detach' })
  } else {
    void win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'))
  }
}

// issue #67 — "when opening sequences in seqbuilder by chosing seqeditor as standard for .gb and
// then doubleklicking, it opens a new app window instead of using the existing one".
//
// Two things were missing, and only one of them is the one in the title. There was no single-
// instance lock, so every double-click started a WHOLE SECOND COPY of the app; and `process.argv`
// was never read, so the file the user double-clicked was dropped on the floor by that copy as
// well. Fixing only the lock would have made the second click do nothing at all.
//
// The app is an MDI — a construct is a window INSIDE it — so the right answer to "open this file"
// is a new document window in the running instance, which is what the renderer does with the path.

/** Extensions the app can open — kept in step with the renderer's OPEN_ACCEPT (src/io/fileTypes.ts);
 *  src/io/fileTypes.test.ts fails when a format the renderer opens is missing here (`.seqaln` was,
 *  until 11.11.2026: a saved alignment double-clicked in Explorer opened nothing). */
const OPENABLE = ['.gb', '.gbk', '.genbank', '.ape', '.fasta', '.fa', '.fas', '.fna', '.fastq', '.fq', '.seq', '.sbd', '.dna', '.txt', '.json', '.gff', '.gff3', '.ab1', '.seqdesign', '.seqaln', '.seqcloning', '.seqgoldengate']

/**
 * The file paths in a command line. Electron passes flags and, in dev, the script path too, so an
 * argument counts only if it exists on disk AND carries an extension we can open — never "argv[1]".
 */
function filePathsFrom(argv) {
  const out = []
  for (const a of argv.slice(1)) {
    if (typeof a !== 'string' || a.startsWith('-')) continue
    const ext = path.extname(a).toLowerCase()
    if (!OPENABLE.includes(ext)) continue
    try {
      if (fs.statSync(a).isFile()) out.push(path.resolve(a))
    } catch {
      // not a path — ignore
    }
  }
  return out
}

/** Hand paths to the renderer, opening each as its own document window. Queued until it is ready. */
let pendingPaths = []
let rendererReady = false
let stageUnpackedTarget = null
let stageScheduled = false
function openPathsInRenderer(paths) {
  if (!paths.length) return
  for (const p of paths) allowWrite(p) // opening a file is what earns it plain-Save rights (issue #33)
  const win = mainWindow
  if (!win || !rendererReady || win.webContents.isLoading()) {
    pendingPaths.push(...paths)
    return
  }
  win.webContents.send('app:open-paths', paths)
}
ipcMain.on('app:renderer-ready', () => {
  rendererReady = true
  if (!pendingPaths.length) return
  const paths = pendingPaths
  pendingPaths = []
  openPathsInRenderer(paths)
})

/** Bring the existing window forward — a file opened behind another app looks like nothing happened. */
function focusMainWindow() {
  if (!mainWindow) return
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.show()
  mainWindow.focus()
}

// `--compare`: a SECOND, independent instance beside a running one — for putting two versions side
// by side (09.10.2026). The single-instance lock is keyed on the userData directory, so
// giving this instance its own profile ("…-compare", blank, never the real one) gives it its own
// lock. The portable launcher passes its arguments through, so `SeqEditor-portable.exe --compare` (or a versioned copy)
// is enough. Must run BEFORE the lock request below.
if (process.argv.includes('--compare')) {
  app.setPath('userData', app.getPath('userData') + '-compare')
}

// Must be requested BEFORE app.whenReady: a second copy has to bow out as early as possible.
const gotTheLock = app.requestSingleInstanceLock()
if (!gotTheLock) {
  app.quit()
} else {
  const {
    resolveFastOpenPipePath,
    startFastOpenPipeServer,
    parseStageUnpackedDir,
  } = require('./fastLaunch.cjs')
  stageUnpackedTarget = parseStageUnpackedDir(process.argv)

  // issue #213: the quit trace, the exit guard and the start-up findings (electron/quitWitness.cjs). Only the instance that holds the
  // lock: a second copy bowing out above must not overwrite the running one's trace.
  const quitWitness = require('./quitWitness.cjs').installQuitWitness(app)
  ipcMain.handle('diag:previousRunFindings', () => quitWitness.takeFindings())
  // issue #234: the machine, for the environment block of an issue report (electron/environmentSnapshot.cjs); asked for when a report is written
  ipcMain.handle('diag:environment', () => {
    const { screen, powerMonitor } = require('electron')
    const { collectEnvironment } = require('./environmentSnapshot.cjs')
    return collectEnvironment({ app, screen, powerMonitor, os: require('node:os'), env: process.env, proc: process })
  })

  // Local Windows Named Pipe for instant double-click / focus handoff from SeqEditor.exe launcher.
  const fastOpenPipe = startFastOpenPipeServer({
    pipePath: resolveFastOpenPipePath(process.argv, process.env),
    version: app.getVersion(),
    onFocus: () => focusMainWindow(),
    onOpenPaths: (paths) => openPathsInRenderer(filePathsFrom(['_', ...paths])),
  })
  if (fastOpenPipe) {
    app.on('will-quit', () => fastOpenPipe.close())
  }

  app.on('second-instance', (_event, argv) => {
    focusMainWindow()
    openPathsInRenderer(filePathsFrom(argv))
  })

  // macOS hands files over by event rather than on the command line.
  app.on('open-file', (event, filePath) => {
    event.preventDefault()
    focusMainWindow()
    openPathsInRenderer([path.resolve(filePath)])
  })

  app.whenReady().then(() => {
    createWindow()
    // The FIRST launch carries its file on the command line too — a double-click with the app closed.
    openPathsInRenderer(filePathsFrom(process.argv))
    // macOS re-open behavior (harmless on Windows).
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
  })
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
