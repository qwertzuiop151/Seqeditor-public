// FB-27 — preload bridge for native Quick-open. Exposes a NARROW, read-only folder API
// to the renderer over contextIsolation. Nothing else from Node/Electron is surfaced.
const { contextBridge, ipcRenderer, webFrame, webUtils } = require('electron')

contextBridge.exposeInMainWorld('seqEditorNative', {
  // Open the OS folder picker; resolves to the chosen absolute path, or null if cancelled.
  pickFolder: () => ipcRenderer.invoke('quickopen:pickFolder'),
  // Sequence-file paths under `dir` (recursive), filtered to `exts` (renderer's QUICKOPEN_EXTS).
  // Resolves to { files, truncated, reason, stats } — the caller MUST surface `truncated`, or a
  // scan cut short by a cap looks exactly like an empty folder.
  listFolder: (dir, exts, scanId) => ipcRenderer.invoke('quickopen:listFolder', dir, exts, scanId),
  // UI prototype c: the progress of a folder walk started with a scan id; returns the unsubscribe.
  onListProgress: (cb) => {
    const h = (_e, scanId, p) => cb(scanId, p)
    ipcRenderer.on('quickopen:listProgress', h)
    return () => ipcRenderer.removeListener('quickopen:listProgress', h)
  },
  // Read one file by name from `dir` → { name, data: ArrayBuffer }.
  readFile: (dir, name) => ipcRenderer.invoke('quickopen:readFile', dir, name),
  // issue #101 — the OS "Open" dialog from the MAIN process, and the chosen files' bytes with it.
  // The renderer's hidden <input type="file"> opened no picker at all on the institute machine
  // (twice: #91, #101), while main-process dialogs demonstrably do. Resolves to
  // [{name, path, data: ArrayBuffer}] — empty when cancelled.
  pickFiles: (opts) => ipcRenderer.invoke('open:pickFiles', opts),
  // FB-38 — native SAVE. saveDialog opens the OS Save-As dialog (→ absolute path or null);
  // writeFile writes text to a path WITHOUT any prompt (the silent plain-Save path).
  // `extensions` (optional) puts SEVERAL file types in the dialog's type dropdown — Save As on a
  // sequence offers GenBank and SeqBuilder, and the extension the user ends up with is what decides
  // the writer. Without it the dropdown carries only the suggested name's own extension, which is
  // exactly how ".sbd was missing in the Windows dialog" (issue #136).
  saveDialog: (suggestedName, extensions) => ipcRenderer.invoke('save:dialog', suggestedName, extensions),
  writeFile: (filePath, text) => ipcRenderer.invoke('save:write', filePath, text),
  // Binary sibling of writeFile, for `.sbd` and anything else that is not text. Returns
  // `{written, backup}` — `backup` names the one-time `.original.bak` when it was just created.
  writeFileBytes: (filePath, bytes) => ipcRenderer.invoke('save:writeBytes', filePath, bytes),
  // Oligo tables (.xlsx), 03.11.2026: the oligos of a plan are written into the user's own list. oligoTableState says whether the file can be replaced ('closed'), is held by
  // another program ('locked', in practice Excel) or is gone ('missing'); oligoTableWriteFile replaces a closed file safely (a backup in the app's data folder first);
  // oligoTableWriteOpen sets the cells of the renderer's plan in the workbook the RUNNING Excel has open (it does not save).
  oligoTableState: (filePath) => ipcRenderer.invoke('oligotable:state', filePath),
  oligoTableWriteFile: (filePath, bytes) => ipcRenderer.invoke('oligotable:writeFile', filePath, bytes),
  oligoTableWriteOpen: (filePath, sheet, writes, guards) => ipcRenderer.invoke('oligotable:writeOpen', filePath, sheet, writes, guards),
  // every worksheet of the workbook as the running Excel has it open (its used cells as text, saved or not); nothing is written
  oligoTableReadOpen: (filePath) => ipcRenderer.invoke('oligotable:readOpen', filePath),
  // issue #213: what the main process found at start about the PREVIOUS run's quit and about SeqEditor processes outside this run
  // (electron/quitWitness.cjs); sentences for the error log, handed out once.
  previousRunFindings: () => ipcRenderer.invoke('diag:previousRunFindings'),
  // issue #234: the machine as the main process sees it (graphics path, displays, remote session, power, memory) for the environment block of an issue report
  environment: () => ipcRenderer.invoke('diag:environment'),
  // Live codon-usage lookup against FDA CoCoPUTs (dnahive.fda.gov), routed through main-process net.fetch.
  fetchCocoputs: (url) => ipcRenderer.invoke('codon:fetchCocoputs', url),
  // The `.sbd` SEED shipped with the app: a real SeqBuilder file that "Save as .sbd" patches into
  // the construct being saved. It lives beside main.cjs and is read here rather than fetched by the
  // renderer — a fetch over file:// is the failure this app has already had once (issue #139).
  readSbdSeed: () => ipcRenderer.invoke('sbd:seed'),
  // issue #33 — absolute path of a dropped/opened File. Electron removed File.path in v32, so a
  // drag-dropped .gb no longer carries its origin; webUtils.getPathForFile recovers it, letting
  // the first plain Save write back with no prompt. Returns null for non-filesystem files.
  //
  // This is the THIRD way a path becomes writable (next to save:dialog and quickopen:readFile),
  // and it must be granted HERE: only the preload can tell that the path came out of a real
  // dropped File object rather than out of page JavaScript. sendSync, not send — it guarantees
  // main has recorded the grant before Save can possibly ask to write.
  getPathForFile: (file) => {
    try {
      const p = webUtils.getPathForFile(file) || null
      if (p) ipcRenderer.sendSync('save:allow-path', p)
      return p
    } catch {
      return null
    }
  },
  // Issue #218: recover the OS path of a drag-dropped folder without granting write access to it.
  getDroppedFolderPath: (file) => {
    try {
      const p = webUtils.getPathForFile(file) || null
      if (!p) return null
      return ipcRenderer.sendSync('drop:is-directory', p) === true ? p : null
    } catch {
      return null
    }
  },
  // issue #67 — files handed to the app from OUTSIDE: double-clicked in Explorer, or opened from
  // SeqBuilder with SeqEditor set as the .gb handler. The main process holds a single-instance
  // lock, so these arrive in the ALREADY RUNNING app and each becomes a document window here.
  // `notifyReady` tells main the listener is live; anything that arrived during startup is
  // replayed then, so a double-click on a closed app is not silently lost to the race.
  // Newcomer audit 2026-10-10: the native "unsaved changes" dialog on quit named no window. The
  // renderer reports the titles from its beforeunload handler, which runs BEFORE main's
  // will-prevent-unload — sendSync, so the list is there when the dialog is built.
  reportUnsaved: (titles) => {
    try { ipcRenderer.sendSync('unsaved:titles', Array.isArray(titles) ? titles.map(String) : []) } catch { /* best effort */ }
  },
  // Tours (src/tour/): whether they start by themselves. Main says no under a remote-debugging port (every harness and gate), unless SEQEDITOR_TOURS=on.
  toursEnabled: () => {
    try { return ipcRenderer.sendSync('tour:enabled') === true } catch { return false }
  },
  // issue #254 — manual UI scaling for the entire app window (70%..150%), applied natively via Chromium webFrame zoom.
  setZoomFactor: (factor) => {
    try {
      const n = Number(factor)
      if (Number.isFinite(n) && n >= 0.5 && n <= 2.0) webFrame.setZoomFactor(n)
    } catch { /* best effort */ }
  },
  getZoomFactor: () => {
    try { return webFrame.getZoomFactor() } catch { return 1 }
  },
  onOpenPaths: (cb) => {
    ipcRenderer.on('app:open-paths', (_e, paths) => cb(Array.isArray(paths) ? paths : []))
    ipcRenderer.send('app:renderer-ready')
  },
})
