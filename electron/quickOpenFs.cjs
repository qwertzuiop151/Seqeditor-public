// FB-27 — Electron main-process filesystem glue for native Quick-open. Kept in its own
// CommonJS module (no electron imports) so the readdir/read logic is unit-testable in
// plain Node, separate from the IPC/dialog wiring in main.cjs.
const fs = require('node:fs')
const path = require('node:path')

// Safety caps so a huge / network share can't hang or flood the picker. A plasmid share is
// nested by project/person, so we recurse — but bounded on THREE axes: matched files, dirs
// visited, and wall-clock. The dir + time bounds matter because we now walk past huge
// irrelevant trees (a whole drive with anaconda3 etc.) collecting only sequence files.
//
// Hitting a cap used to be INVISIBLE: the walk returned a short `string[]` and the caller had
// no way to tell "these are all the files" from "I gave up after 8 s on a slow share". On the
// institute's network drive that is a wrong answer wearing a right answer's clothes — quick-open
// simply doesn't offer the construct, and library search reports "no hits". So the walk
// reports WHICH cap stopped it.
//
// ONE SET OF LIMITS (22.11.2026: a folder that was added is meant to be scanned whole).
// There used to be a quick scan (8 s, 20 000 files) and, behind a "Scan fully" button, these wide
// ones; on the institute share the quick scan was cut short as a rule, so the button was a step
// every scan needed. Still bounded: an unbounded walk over a mounted network share can hang
// indefinitely, and a scan that never returns is not better than one that returns a warning.
// These are high enough that hitting them means something is genuinely wrong with the chosen
// folder (10 min, half a million sequence files).
const LIMITS = { entries: 500000, depth: 32, dirs: 2000000, ms: 600000 }

// Default sequence extensions — mirrors SEQUENCE_EXTS in src/io/fileTypes.ts MINUS `.txt`
// (too generic for a recursive scan). The renderer passes the authoritative QUICKOPEN_EXTS
// through IPC; this is only the standalone/test fallback.
const DEFAULT_EXTS = ['.gb', '.gbk', '.genbank', '.fasta', '.fa', '.fastq', '.fq', '.dna', '.sbd', '.seq', '.ab1', '.seqdesign', '.seqaln', '.seqcloning', '.seqgoldengate']

// Directory/file names we never surface or descend into. Dotfiles, tool dot-folders and any
// `$`-prefixed name (covers `$RECYCLE.BIN` and its `$I…`/`$R…` metadata blobs, which even
// carry real-looking extensions like `$I10SOJ4.gbk`); Windows OS clutter (`System Volume
// Information`, `FOUND.000`); and the big non-data trees that would otherwise dominate a
// whole-drive scan (`node_modules`, `Windows`, `Program Files…`). NOT tool dirs like
// anaconda3 — those aren't universal and are bounded by MAX_DIRS / MAX_MS instead.
// A dot-named FOLDER is walked unless it is a tool's own folder (issue #173): the lab's GreenGate
// kit lives in a folder called ".sbd files", and picking its parent listed 0 of its 180 plasmids.
const DOT_TOOL_DIRS = new Set(['.git', '.svn', '.hg', '.vscode', '.idea', '.cache', '.venv', '.sglock', '.trash', '.trashes'])
function isSkippableEntry(name, isDir) {
  if (name.startsWith('$')) return true
  // the owner file Excel and Word put beside a document they have open (`~$oDC_oligo_list.xlsx`, 165 bytes): no document, and a folder scan counted it as a table it could not read
  if (!isDir && name.startsWith('~$')) return true
  if (name.startsWith('.')) return !isDir || DOT_TOOL_DIRS.has(name.toLowerCase())
  const lower = name.toLowerCase()
  return (
    lower === 'system volume information' ||
    lower === 'found.000' ||
    lower === 'node_modules' ||
    lower === 'windows' ||
    lower === 'program files' ||
    lower === 'program files (x86)' ||
    lower === 'programdata'
  )
}

// RECURSIVE list of SEQUENCE-file paths, POSIX-relative to `dir` (e.g. "Project A/pDC128.gb").
// Filtering by extension DURING the walk is essential: otherwise a whole-drive pick fills the
// entries cap with junk (DLLs sorted before the data folder) and real constructs never appear.
// `exts` = allowed extensions from the renderer's QUICKOPEN_EXTS (single source of truth).
//
// Returns { files, truncated, reason, stats } — NOT a bare array. `truncated` true means files
// were missed; `reason` names the cap that stopped the walk, so the UI can say something the
// user can act on ("the scan timed out") rather than a generic "incomplete"; `unreadable` when
// `dir` itself could not be listed.
//
// PROGRESS (UI prototype c, 28.11.2026; the user: "Scanvorgang ist nicht visible beim Adden eines Plasmidordners, User denkt es passiert
// nichts"): `onProgress`, when given, is called at most every PROGRESS_MS with the count so far and the files found since the last call
// ({ found, dirs, files }), so the window can say that it is reading and already find what was read. The result is the same either way.
const PROGRESS_MS = 250
async function listFolder(dir, exts, onProgress) {
  const limits = LIMITS
  const allow = (Array.isArray(exts) && exts.length ? exts : DEFAULT_EXTS).map((e) => e.toLowerCase())
  const isSeqFile = (name) => { const l = name.toLowerCase(); return allow.some((e) => l.endsWith(e)) }
  const out = []
  let dirs = 0
  // First cap that actually stopped the walk. Set once — the FIRST reason is the useful one;
  // a time-out that then also trips the entries cap should still be reported as a time-out.
  let reason = null
  const stop = (r) => { if (!reason) reason = r; return true }
  const t0 = Date.now()
  // Which cap (if any) is currently blocking: see capHit below. Order matters: time first, because on a slow
  // share it is overwhelmingly the one that fires and the one the user can do something about.
  // CONCURRENT WALK (performance review 04.11.2026). One readdir awaited after another made the walk cost
  // (directories x latency); on the institute share that is what ran into the 8 s cap. Now up to CONCURRENCY
  // directories are read at once. Each directory keeps its own result in entry order and the tree is flattened
  // depth-first at the end, so the list comes out in the same order as the serial walk did.
  const CONCURRENCY = 24
  let active = 0
  const queue = []
  const slot = () => (active < CONCURRENCY ? (active++, Promise.resolve()) : new Promise((r) => queue.push(r)))
  const release = () => { const next = queue.shift(); if (next) next(); else active-- }
  let found = 0
  let fresh = []
  let lastEmit = Date.now()
  const maybeEmit = () => {
    if (!onProgress || Date.now() - lastEmit < PROGRESS_MS) return
    lastEmit = Date.now()
    const files = fresh
    fresh = []
    try { onProgress({ found, dirs, files }) } catch { /* a progress listener never stops the walk */ }
  }
  async function walk(abs, rel, depth) {
    // node = array of (file path | child node promise), in entry order
    if (depth > limits.depth) { stop('depth'); return [] }
    if (capHit()) return []
    dirs++
    let entries
    await slot()
    try {
      entries = await fs.promises.readdir(abs, { withFileTypes: true })
    } catch {
      // The folder that was asked for cannot be listed at all (share offline, drive unplugged, folder renamed): that is
      // not an empty folder, and the walk says so (whole-app review 22.11.2026: it came back as "0 files, complete").
      if (depth === 0) stop('unreadable')
      return [] // unreadable sub-dir (permissions / broken link) -> skip
    } finally {
      release()
    }
    const node = []
    for (const e of entries) {
      if (capHit()) break
      if (isSkippableEntry(e.name, e.isDirectory())) continue
      const childRel = rel ? `${rel}/${e.name}` : e.name
      if (e.isFile()) { if (isSeqFile(e.name)) { node.push(childRel); found++; if (onProgress) fresh.push(childRel) } }
      else if (e.isDirectory()) node.push(walk(path.join(abs, e.name), childRel, depth + 1))
    }
    maybeEmit()
    return Promise.all(node)
  }
  function capHit() {
    if (Date.now() - t0 > limits.ms) return stop('time')
    if (found >= limits.entries) return stop('entries')
    if (dirs >= limits.dirs) return stop('dirs')
    return false
  }
  const flatten = (node) => { for (const x of node) { if (typeof x === 'string') { if (out.length < limits.entries) out.push(x) } else flatten(x) } }
  flatten(await walk(dir, '', 0))
  return { files: out, truncated: reason !== null, reason, stats: { dirs, ms: Date.now() - t0 } }
}

// Must match MAX_SEQUENCE_FILE_BYTES in src/io/openFile.ts — guarded by a drift test in
// src/io/fileSizeGuard.test.ts. The renderer's guard runs at PARSE time, which is already too
// late here: by then this function has pulled the whole file into memory. Checking the size
// before the read is what actually keeps one giant file from stalling the library scan.
const MAX_FILE_BYTES = 64 * 1024 * 1024

// Read one file by its path RELATIVE to `dir` (may include sub-folders). The resolve-guard
// still blocks any traversal OUTSIDE `dir`, so a malicious/renderer-supplied "../.." is rejected.
async function readFileBytes(dir, name) {
  const rel = String(name).replace(/\\/g, '/')
  const full = path.resolve(dir, rel)
  const relCheck = path.relative(dir, full)
  if (relCheck.startsWith('..') || path.isAbsolute(relCheck)) throw new Error('Invalid file name')
  const st = await fs.promises.stat(full)
  if (st.size > MAX_FILE_BYTES)
    throw new Error(`File is ${Math.round(st.size / (1024 * 1024))} MB, too large to open (limit ${Math.round(MAX_FILE_BYTES / (1024 * 1024))} MB).`)
  const buf = await fs.promises.readFile(full)
  // name = the leaf only (clean window title), data = a transferable slice (no pool padding),
  // path = the absolute source path so a later plain Save (issue #33) writes straight back with no prompt.
  return { name: path.basename(full), data: buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), path: full }
}

module.exports = { listFolder, readFileBytes }
