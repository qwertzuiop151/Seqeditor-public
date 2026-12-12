// Multi-window (BL-01) workspace: the real app as an MDI. A shared top bar (Open →
// new window, Save → focused window) sits above a canvas of DocWindows, each hosting a
// DocPane scoped to its own OVE editor via EditorNameContext. One menu bar acting on the
// focused document (SeqBuilder-style) — not per-window app bars.
//
// FB-18: the canvas also hosts DESIGN windows — a sequence-free "Designer" (DesignEditor)
// in the same DocWindow chrome, tracked in the same docs array via a `kind` discriminator,
// so a plan and a sequence can be open side-by-side. Design windows have no OVE editor;
// their state lives in `designs` and their file I/O is the .seqdesign / GenBank-skeleton path.
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react'
import { updateEditor } from '@teselagen/ove'
import store from '../ove/store'
import { releaseEditorState } from '../ove/actions'
import { forgetUniverseScanOf, warmUniverseCutsites } from '../enzymes/universeCutsites'
import { forgetCutsitesOf } from '../seqview/cutsiteCacheBridge'
import { getEditorNames, getSeqData, getSelectionRange, sliceHasSelectionRange } from '../ove/selectors'
import { useOveSelector } from '../ove/useOveSelector'
import { EditorNameContext } from '../editor/editorNameContext'
import { openFile } from '../io/openFile'
import { readPathAsFile, subscribeToExternalOpens } from '../io/openExternalPaths'
import { buildWorkspaceSession, readWorkspaceSession, saveWorkspaceSession } from './workspaceSession'
import { setOpenConstructs } from './openConstructsStore'
import { isEditableTarget } from '../util/dom'
import { claimsFileDrop, isFileDrag } from './fileDropClaim'
import { OPEN_ACCEPT, SUPPORTED_EXTS_BARE, isSupportedFile, unsupportedFileMessage } from '../io/fileTypes'
import { isFastqFileName, parseFastq } from '../io/fastq'
import { MAX_SEQUENCE_FILE_BYTES } from '../io/parseSequenceFile'
import FastqReadsView, { FASTQ_READS_KIND, type FastqReadsPayload } from '../reads/FastqReadsView'
import { sbdSaveBytes, sbdStateFrom, suggestedSbdName, isSbdPath, sbdBytesFromSeed, loadSbdSeed, type SbdDocState } from '../io/sbdSave'
import { nativeSave, saveBytesNative, saveTextAs } from '../io/saveTextAs'
import { pickFilesNatively, pickViaInput } from '../io/pickFiles'
import {
  setDialogFailureListener,
  describeDialogPurpose,
  subscribePendingDialog,
  waitingDialogMessage,
  type DialogPurpose,
} from '../io/dialogWatch'
import { droppedFolderPathOf } from '../io/openIdentity'
import { addFolderPathToSet } from '../io/useFolderSet'
import { showSequenceMapFirst } from '../editor/panels'
import { resetTranslationsToDefault, setCharWidth } from '../seqview/oveTranslation'
import { effectiveCharWidth } from '../seqview/fontSize'
import { hideSyntheticConstructSource } from '../editor/featureVisibility'
import { rekeyEditorConstruct, seedFilterForEditor, unregisterEditor } from '../enzymes/enzymeFilterController'
import { EmbeddedViewHostContext } from '../enzymes/embeddedViewHost'
import { constructKey } from '../enzymes/enzymeSelectionStore'
import { saveAsGenbank, saveGenbankTo, isGenbankPath, isBinaryConstructPath, suggestedFileName, type SeqSaveTarget } from '../io/saveGenbank'
import { genbankTextOf } from '../io/exportSequence'
import { isNativeTarget } from '../io/saveTextAs'
import { beginPickPrimer, cancelPickPrimer, usePickingPrimer } from '../map/primerPickMode'
import type { ExportableSequence } from '../io/exportSequence'
// Designer (FB-18)
import DesignEditor, { type UndoApi, type SaveApi } from '../designer/DesignEditor'
import { UNTITLED_DESIGN } from '../designer/designModel'
import { createNewDesign } from '../designer/rememberedAnnotateBlocks'
import { blockPartSignature } from '../designer/blockPart'
import {
  readDesignFile,
  saveDesignWindow,
  exportDesignGenbankAs,
  exportUnavailableReason,
  SEQDESIGN_EXT,
} from '../designer/designFile'
import type { Design } from '../designer/designTypes'
// Shared top-bar controls (SeqBuilder-style): ONE bar acting on the FOCUSED window,
// NOT per-window menus. Each is wrapped in the focused doc's EditorNameContext below.
import EnzymePanel from '../enzymes/EnzymePanel'
import TourHost from '../tour/TourHost'
import TourScope from '../tour/TourScope'
import AnnotatePrimersDialog from './AnnotatePrimersDialog'
import TopBar from './TopBar'
import { toolByResultKind, TOOL_REGISTRY } from '../tools/registry'
import WorkspaceEmptyState from './WorkspaceEmptyState'
import { QuickOpenProvider } from './QuickOpen'
import { focusQuickOpen } from './quickOpenFocus'
import { buildBarItems, runItem, type BarItem, type BarItemCtx } from './barItems'
import { useConfirm } from './confirmService'
import { saveShortcutFor } from './saveShortcut'
import { slicelessDirtyMerged, useDirtyDocs } from './useDirtyDocs'
import { describeChanges, sequenceSnapshot, type DocSnapshot } from './describeChanges'
import { openOrDiscard, settledSave, writeOrReason } from './openAndSaveOutcomes'
import { revealRange } from './revealRange'
import { useDocWindows, initialDocWindowState, coveredWindowIds, hiddenWhilePicking, NEW_WINDOW_MAXIMIZED, type DocWindowState } from './useDocWindows'
import { usePrompt } from './promptService'
import { withoutIds } from '../editor/invalidatedPrimers'
import { planReplacement } from '../tools/replaceRangeRules'
import { DEFAULT_UI_SCALE, UI_SCALE_STEP, applyUiScale, readUiScale, setUiScale, stepUiScale } from '../ui/uiScale'
import DocWindow from './DocWindow'
import DocPane from './DocPane'
import ErrorBoundary from './ErrorBoundary'
import { isRemovedHotkey } from '../editor/removedHotkeys'
import { OPEN_HELP_EVENT, OPEN_TOOLS_MENU_EVENT, PCR_PRIMERS_FOR_REGION_EVENT, PCR_WITH_PRIMER_EVENT, RUN_TOOL_ON_RANGE_EVENT, SAVE_ACTIVE_WINDOW_EVENT } from './topBarEvents'
import { OPEN_ENZYMES_EVENT } from '../enzymes/enzymeEvents'
import { constructForModules } from './constructForModules'
import { OPEN_CUSTOM_CLONING_EVENT, windowListOf, type AssemblyList } from '../tools/cloning/assemblyParts'
import FitToContent from './FitToContent'
// Modular tools (Digest, Codon, …) — the Workspace only knows the registry, never a single tool.
import type { ToolContext, ToolDef, ToolResultApi } from '../tools/toolTypes'
import { UNDOABLE_EDIT } from '../editor/undoableEdit'
import { identityOfPath, openIdentityOf, sourcePathOf } from '../io/openIdentity'
import { noteDocumentFile } from '../io/recentConstructs'
import { parseAlignSession, ALIGN_SESSION_EXT } from '../align/alignSession'
import { onAlignSessionRegistered } from '../align/alignSessionRegistry'
import { isToolDocumentKind, onToolDocumentRegistered, subscribeToolDocumentChanges, toolDocumentFileOfKind, toolDocumentFileOfName, toolDocumentOf } from './toolDocuments'
import { parseCloningDocument } from '../tools/cloning/cloningDocument'
import { parseGoldenGateDocument } from '../tools/goldengate/goldenGateDocument'
import { alignSelectionOf, subscribeAlignSelection } from '../align/alignSelectionRegistry'
import { blastQueryAtNcbi, blastSelectionAtNcbi } from '../io/blastAtNcbi'
import { newReadId } from '../align/loadReads'
import type { AlignPayload } from '../align/view/AlignmentToolView'
import FeedbackDialog, { type FeedbackDraft } from './FeedbackDialog'
import ConfirmDialog from './ConfirmDialog'
import { canBeSaved, type DocKind } from './docKinds'
import { formatNumber } from '../util/formatNumber'
import { fileErrorText } from '../io/fileErrorText'

// Where a File came from and how two Files are told apart lives in io/openIdentity — the same
// expression the duplicate-window guard (issue #99) and the write-back target (issue #33) need.

// The content signature that detects unsaved edits of a sequence window is `sequenceSnapshot` (describeChanges.ts): the bases, the record's
// name and description, and for every feature and primer all that a save writes. Selection, caret and view state are excluded, so merely
// clicking around never marks a document dirty.
const contentSnapshot = (seq: ExportableSequence | undefined): DocSnapshot => sequenceSnapshot(seq)

// The change lines under the unsaved-close question (issue #96). A guard that fired but lists
// nothing would read as "there is nothing here" — the one reading it must never produce — so the
// unnameable case says so instead of rendering an empty box.
function ChangeList({ lines }: { lines: string[] }) {
  return (
    <ul style={{ margin: '10px 0 0', padding: '0 0 0 18px', textAlign: 'left', fontSize: 13, lineHeight: 1.5, opacity: 0.9 }}>
      {lines.length ? (
        lines.map((l) => <li key={l}>{l}</li>)
      ) : (
        <li style={{ listStyle: 'none', marginLeft: -18, opacity: 0.75 }}>The changes cannot be itemized.</li>
      )}
    </ul>
  )
}

// Snapshot for a design doc — title + boxes (view/selection state excluded). A block's sequence stands as its short signature (blockPartSignature): this is
// compared every 1.5 s, and a block can hold the whole construct its sequence was cut out of (issue #219).
function designSnapshot(design: Design | undefined): DocSnapshot {
  if (!design) return null
  const boxes = design.boxes.map((b) => (b.part ? { ...b, part: blockPartSignature(b.part) } : b))
  return { kind: 'design', title: design.title, boxes: boxes as { id?: string; label?: string }[], ...(design.annotateBlocks === false ? { annotateBlocks: false as const } : {}) }
}

// The window fields (geometry, z, minimized/maximized, preMaxMinimized) come from
// DocWindowState in useDocWindows; this only narrows `kind` to the app's document kinds.
interface Doc extends DocWindowState {
  kind: DocKind
}

const liveSeq = getSeqData

export default function Workspace() {
  // Shared confirm — used before codon-optimize drops primer annotations.
  const confirm = useConfirm()
  // Passed into the save paths so the filename fallback uses the app's own dialog, not the
  // browser's bare window.prompt (which cannot be styled and looks like a phishing box).
  const prompt = usePrompt()
  // Window bookkeeping (list, focus, z-order, maximize/minimize rules) lives in useDocWindows.
  const { docs, setDocs, focusedId, patch, focus, toggleMaximize, toggleMinimize, nextDocId, nextZ } =
    useDocWindows<Doc>()
  // Issue #160/#161: OVE's dialogs (New Feature, Edit Feature …) find their window through the keyboard
  // focus; from our find bar or a right-click menu there is none, and the dialog then opened in another
  // construct's window and checked the range against ITS length. The OVE patch asks this instead: the
  // front window, if it is a sequence window (every other kind has no OVE editor of that name).
  useEffect(() => {
    setOpenConstructs(docs.filter((d) => d.kind === 'sequence').map((d) => ({ editorName: d.id, title: d.title })))
  }, [docs])
  const frontEditorRef = useRef<string | null>(null)
  frontEditorRef.current = docs.find((d) => d.id === focusedId)?.kind === 'sequence' ? focusedId : null
  useEffect(() => {
    const w = window as unknown as { __seqEditorFrontEditorName?: () => string | null }
    w.__seqEditorFrontEditorName = () => frontEditorRef.current
    return () => { delete w.__seqEditorFrontEditorName }
  }, [])
  const [enzymesOpen, setEnzymesOpen] = useState(false)
  const [annotateOpen, setAnnotateOpen] = useState(false)
  const [feedbackOpen, setFeedbackOpen] = useState(false)
  // A report the app proposes rather than one the user starts (issue #101). Null for a normal
  // "Send feedback" click, so the dialog opens empty as before.
  const [feedbackDraft, setFeedbackDraft] = useState<FeedbackDraft | null>(null)
  // A pending unsaved-close confirmation ({id,title}), or null.
  const [closing, setClosing] = useState<{ id: string; title: string } | null>(null)
  // While a tool is "picking a primer from the map", hide the floating tool windows so the map
  // underneath is visible + clickable (restored the instant the pick resolves/cancels).
  const pickingPrimer = usePickingPrimer()
  // Picking a primer from the map hides the TOOL windows (display none); a hidden window covers nothing, so the construct windows under it must stay painted: the map is what is
  // being clicked. The windows under a maximized one are otherwise not painted (issues #193 to #195).
  const coveredIds = useMemo(() => coveredWindowIds(docs.filter((d) => !(pickingPrimer && hiddenWhilePicking(d.kind)))), [docs, pickingPrimer])
  // WHICH FILE each sequence window holds (io/openIdentity — the path where there is one). Clicking
  // another library-search hit in the same construct re-uses its window (issue #46), and opening a
  // construct that is already open raises that window instead of making a second copy (issue #99).
  // A REF, not state: several files picked in one dialog open in one tick, and a state list would
  // still be empty for the second of two identical picks.
  const docOpenKey = useRef<Record<string, string>>({})
  // The file a window was opened FROM, whatever its format. Distinct from seqSaveTarget, which
  // only holds paths we may rewrite in place: knowing the origin is what lets a plain Save EXPLAIN
  // why it has to ask for a location instead of just popping a picker (see saveDoc).
  const docSourcePath = useRef<Record<string, string>>({})
  const fileInput = useRef<HTMLInputElement>(null)
  const canvasRef = useRef<HTMLDivElement>(null)
  // Top bar: reserve its tallest layout so switching focus never shifts the canvas below it.
  // Latest design per design-doc id (design windows have no OVE store).
  const designs = useRef<Record<string, Design>>({})
  // Design windows just created and not yet named: their editor starts with the title in rename mode, once.
  const designsToName = useRef<Set<string>>(new Set())
  // Payload per TOOL-result window id (digest/codon/… — read-only, no OVE store, no design).
  const toolPayloads = useRef<Record<string, unknown>>({})
  /** Where a window that is a document of its own (an alignment, Custom cloning, Golden Gate: workspace/toolDocuments.ts) was opened from / last saved, for a one-click Save. */
  const toolDocSaveTarget = useRef<Record<string, string>>({})
  // FB-21: undo/redo handles published by each DESIGN window (keyed by doc id). The
  // global top-bar buttons drive the FOCUSED window's history through this.
  const designUndoApi = useRef<Record<string, UndoApi>>({})
  // FB-38: Save / Save-As handles published by each DESIGN window (keyed by doc id). The
  // top-bar Save / Save-As buttons drive the FOCUSED design through this (Save-As also renames
  // the design, so the window title updates immediately).
  const designSaveApi = useRef<Record<string, SaveApi>>({})
  // issue #33: where each sequence window last saved to (native path or FS handle), so a plain Save
  // rewrites it in ONE click with no picker. Seeded from the source file on open when it's a
  // GenBank we can write in place; otherwise set on the first Save-As.
  const seqSaveTarget = useRef<Record<string, SeqSaveTarget>>({})
  // issue #126: what a `.sbd` window is a patch of — the file's own bytes, the document as those
  // bytes state it, and (after the first save) where each annotation's record sits. Kept in a ref
  // rather than in state: nothing renders from it, and a save must read the CURRENT value.
  const sbdDocs = useRef<Record<string, SbdDocState>>({})
  // A tick to re-render the (undo/redo-bearing) top bar when the focused window's undo
  // availability changes — design windows report via onUndoApi, sequence windows via the
  // store subscription below.
  const [, bumpBar] = useReducer((c: number) => c + 1, 0)

  // The content a save of a sequence window WROTE, taken from the very document object its text or bytes were built from (whole-app
  // review level C, c1-04). The clean baseline after the save is this, not the window as it stands when the write resolves: bases typed
  // while a slow write was under way (a scanner or a sync client holding the file) were otherwise counted as saved, and closing the window
  // lost them without a question. `pinnedSnapshot` hands it to useDirtyDocs for the one markClean call that records it.
  const writtenContent = useRef<Record<string, DocSnapshot>>({})
  const pinnedSnapshot = useRef<{ id: string; snapshot: DocSnapshot } | null>(null)
  // A doc's live signature — branches on kind (design docs have no OVE seq data). This branch is
  // the only thing `useDirtyDocs` must not know, so it is what gets passed in.
  const snapshotFor = useCallback((id: string) => {
    if (pinnedSnapshot.current?.id === id) return pinnedSnapshot.current.snapshot
    if (designs.current[id]) return designSnapshot(designs.current[id])
    // A window that is a document of its own signs by what it holds: an alignment (savable since 2026-09-27) by its reads, ticks and result; Custom cloning and Golden Gate (2026-11-29) by their parts and choices
    const doc = toolDocumentOf(toolPayloads.current[id])
    if (doc) return doc.snapshot()
    return contentSnapshot(liveSeq(id))
  }, [])
  const docsRef = useRef(docs)
  docsRef.current = docs
  const { markClean: markCleanRaw, markNeverSaved, isNeverSaved, isDirty, baselineOf, forget: forgetDirty } = useDirtyDocs(
    snapshotFor,
    useCallback(() => docsRef.current.map((d) => d.id), []),
    useCallback((id: string) => docsRef.current.find((d) => d.id === id)?.title ?? id, []),
  )
  // K39 (newcomer audit 2026-10-10): which windows hold unsaved work, shown as a dot on the pill and
  // the title bar. Dirtiness stays a COMPARISON (useDirtyDocs) — this only decides WHEN to re-run it:
  // after an edit settles (300 ms), after a load or save, and for the two kinds without an OVE slice
  // (design, alignment) on a slow poll. A value read during render is only as fresh as the last
  // render (#128), so it is state, refreshed by these triggers, never computed inline.
  const [dirtyTick, bumpDirty] = useReducer((c: number) => c + 1, 0)
  const markClean = useCallback((id: string) => {
    markCleanRaw(id)
    bumpDirty()
  }, [markCleanRaw])
  // After a save: clean as what was written where the save recorded it (writtenContent), else as the window is now.
  const markSaved = useCallback((id: string) => {
    const written = writtenContent.current[id]
    delete writtenContent.current[id]
    if (written === undefined) return markClean(id)
    pinnedSnapshot.current = { id, snapshot: written }
    try {
      markCleanRaw(id)
    } finally {
      pinnedSnapshot.current = null
    }
    bumpDirty()
  }, [markClean, markCleanRaw])
  const [dirtyIds, setDirtyIds] = useState<ReadonlySet<string>>(() => new Set())
  // The content of a window that is a document of its own exists once its view has registered (a reopened .seqaln has its reads, a reopened .seqcloning its parts and plan, a new window is empty) —
  // that is its clean baseline for the close guard. A window also says when what it holds changed, so Save (greyed out with its reason while the window holds nothing) and the dot are not a poll behind.
  useEffect(() => {
    const baseline = (payload: object) => {
      const id = Object.keys(toolPayloads.current).find((k) => toolPayloads.current[k] === payload)
      if (id) markClean(id)
    }
    onAlignSessionRegistered(baseline)
    onToolDocumentRegistered(baseline)
    const stop = subscribeToolDocumentChanges(bumpDirty)
    return () => {
      onAlignSessionRegistered(null)
      onToolDocumentRegistered(null)
      stop()
    }
  }, [markClean])

  // A new window's own settings, put in place BEFORE its sequence arrives: sequence-mode, no translations, its char width, and this
  // window's cut-site filter, with THIS construct's remembered enzymes when we have seen it before (issue #68), otherwise with nothing,
  // so a new window never inherits another's (FB-32).
  // BEFORE, not after (issue #212): OVE computes what it draws inside the dispatch that hands it the sequence. Set afterwards, the first
  // pass ran with OVE's own defaults: an empty enzyme filter, which OVE reads as "every enzyme" (all 353 scanned over the construct), and
  // the CDS translations on (amino acids for every CDS). On a 2.3 Mbp genome with 1070 CDS that was 11 s of the window not responding,
  // for cut sites and translations the window then hid.
  const prepareWindow = (id: string, title: string, enzymes?: readonly string[]) => {
    showSequenceMapFirst(id)
    resetTranslationsToDefault(id)
    // issue #21 follow-up: force THIS window's OVE row view to the effective char width so the
    // size control's displayed value is real. main.tsx only seeds EDITOR_NAME ('main'); MDI
    // docs are 'doc-N' and otherwise kept OVE's stock width (~7) while the control fell back
    // to showing the default 13 — a UI/render mismatch. Setting it per doc aligns all three
    // (OVE cell width, the slice the control reads, and the glyph-scaling CSS var).
    setCharWidth(effectiveCharWidth(), id)
    seedFilterForEditor(id, store, constructKey(docSourcePath.current[id], title), enzymes)
  }

  // A newly loaded construct: hide the synthetic source, take over a .sbd's bytes, record the clean baseline.
  const afterLoad = (id: string, title: string, neverSaved = false) => {
    hideSyntheticConstructSource(id)
    setTimeout(() => hideSyntheticConstructSource(id), 0)
    // A `.sbd` keeps its own bytes (openSbd), and this is where the window takes them over as the
    // template every later save patches. Null for every other format, which is what makes the save
    // path ask one question instead of guessing from the file name.
    const sbdState = sbdStateFrom(liveSeq(id))
    if (sbdState) sbdDocs.current[id] = sbdState
    patch(id, { title })
    // Snapshot the just-loaded content as the clean baseline for dirty detection. A module's product
    // (issue #167) has no file behind it: it is unsaved from the start, dot on the pill and a
    // question on close, until the first save records a real baseline.
    if (neverSaved) {
      markNeverSaved(id)
      bumpDirty()
    } else markClean(id)
    // Scan every enzyme over the construct in the background now (issue #150), so the enzyme panel,
    // the digest windows and "Enzymes cutting here" open on a cached answer instead of each freezing
    // for a full scan (~1.2 s on a 364 kb genome).
    const loaded = liveSeq(id) as { sequence?: string; circular?: boolean } | undefined
    warmUniverseCutsites(loaded?.sequence, !!loaded?.circular)
  }

  // Next floating geometry / z for a new window (n = current window count).

  const openInNewWindow = (file: File, opts?: { select?: { start: number; end: number }; sourceKey?: string; neverSaved?: boolean; path?: string; enzymes?: readonly string[] }) => {
    const id = nextDocId()
    // issue #33: if this GenBank file was opened from a real path (Electron drag-drop / file dialog
    // expose File.path), remember it so the first plain Save writes back in place — one click, no
    // picker. Only for .gb/.gbk (we won't silently rewrite a .sbd or other source as GenBank).
    // `path`: the file was just WRITTEN there by the app (a Designer export), and the File made from its text carries no path.
    const srcPath = opts?.path ?? sourcePathOf(file)
    if (srcPath) docSourcePath.current[id] = srcPath
    if (srcPath && isGenbankPath(srcPath)) seqSaveTarget.current[id] = { nativePath: srcPath }
    // OVE boots editors read-only; make this document editable (like main.tsx does for 'main').
    updateEditor(store, id, { readOnly: false })
    prepareWindow(id, file.name, opts?.enzymes)
    const newZ = nextZ()
    setDocs((ds) => [
      ...ds,
      {
        id,
        kind: 'sequence',
        title: file.name,
        z: newZ,
        ...initialDocWindowState(ds.length),
      },
    ])
    docOpenKey.current[id] = opts?.path ? identityOfPath(opts.path) : openIdentityOf(file, opts?.sourceKey)
    // A file the parser rejects (damaged, above the size limit) is reported by openFile with a toast and nothing else. The window made for
    // it above is then taken back, with its open key, source path and save target: left standing it was an empty, editable window that
    // counted as "this file is open", and Ctrl+S in it wrote the typed bases over the unread GenBank file (whole-app review 22.11.2026).
    void openOrDiscard(
      (done) =>
        openFile(
          file,
          done,
          id,
          // A document a module produced (never saved) keeps the topology the app wrote into it; a file from
          // disk opens as a ring whatever it says (io/openTopology.ts, issues #199/#200).
          { statedTopology: !!opts?.neverSaved },
        ),
      () => {
        afterLoad(id, file.name, opts?.neverSaved)
        if (opts?.select) revealRange(id, opts.select)
        if (queuedRef.current) setQueuedFire((n) => n + 1)
      },
      () => forceClose(id),
    )
    return id
  }

  /**
   * THE open path for a file that exists on disk — Quick-open, the file dialog, a drop, an Explorer
   * double-click, a library-search hit. A construct that is already open is RAISED, never opened a
   * second time (issue #99): two windows over one file are two divergent sets of edits, of which
   * only one can be written back, and nothing in either window says the other exists. Opening from
   * a search hit additionally reveals the hit in that window (issue #46).
   *
   * A blank window (Ctrl+N) and a construct synthesised in memory do not come through here — they
   * have no file to be the same as.
   */
  const openFileAtRange = (file: File, opts?: { select?: { start: number; end: number }; sourceKey?: string }) => {
    // issue #130: refuse a format this program does not read — BEFORE a window exists. Refusing
    // inside the parser would still leave an empty window named after the file, which reads as
    // "it opened and the file is empty" rather than "that is not a sequence file".
    if (!isSupportedFile(file.name)) {
      window.toastr?.warning(unsupportedFileMessage(file.name), 'Cannot open this file')
      return
    }
    // an assembly, a Modular cloning window, an alignment or a design that is opened goes to the top of the list of Quick-open (issue #248); a construct is remembered by the field that opened it
    noteDocumentFile(sourcePathOf(file))
    if (file.name.toLowerCase().endsWith(SEQDESIGN_EXT)) {
      return openDesignFile(file) // a design has no base coordinates to select
    }
    const key = openIdentityOf(file, opts?.sourceKey)
    if (file.name.toLowerCase().endsWith(`.${ALIGN_SESSION_EXT}`)) {
      const open = Object.keys(docOpenKey.current).find((id) => docOpenKey.current[id] === key)
      if (open) {
        focus(open)
        window.toastr?.info(`${file.name} is already open.`, 'Already open')
        return open
      }
      return openAlignmentFile(file, key)
    }
    // A saved Custom cloning or Golden Gate window opens as the window it was saved from; one window per file, as for an alignment.
    const savedWindow = toolDocumentFileOfName(file.name)
    if (savedWindow) {
      const open = Object.keys(docOpenKey.current).find((id) => docOpenKey.current[id] === key)
      if (open) {
        focus(open)
        window.toastr?.info(`${file.name} is already open.`, 'Already open')
        return open
      }
      return openSavedWindowFile(file, key, savedWindow.kind)
    }
    // A FASTQ file is READS, not a construct: it opens as the reads window (reads/FastqReadsView.tsx),
    // where a read is chosen and can be opened as a sequence of its own. One window per file, as above.
    if (isFastqFileName(file.name)) {
      const open = Object.keys(docOpenKey.current).find((id) => docOpenKey.current[id] === key)
      if (open) {
        if (docsRef.current.find((d) => d.id === open)?.minimized) patch(open, { minimized: false })
        focus(open)
        window.toastr?.info(`${file.name} is already open.`, 'Already open')
        return open
      }
      return openFastqFile(file, key)
    }
    // The KEY MAP is what is asked, not the window list: several files picked in one dialog are
    // opened in a single tick, and `docs` (a render's copy, and state) does not yet contain the
    // window the first of two identical picks just made. The map is written the moment a window is
    // created and erased when it closes, so it is true within the tick.
    const existingId = Object.keys(docOpenKey.current).find((id) => docOpenKey.current[id] === key)
    if (existingId) {
      if (docsRef.current.find((d) => d.id === existingId)?.minimized) patch(existingId, { minimized: false })
      focus(existingId)
      if (opts?.select) revealRange(existingId, opts.select)
      // Say why no window appeared — but only on a plain open. Clicking through search hits in one
      // construct would otherwise raise a toast per click for behaviour that is already visible.
      else window.toastr?.info(`${file.name} is already open.`, 'Already open')
      return existingId
    }
    return openInNewWindow(file, opts)
  }

  // Open a design window seeded with `design` (a fresh one, or a loaded .seqdesign). A fresh one starts with its title in rename
  // mode; the editor asks once, on mount, by taking its id out of `designsToName`.
  const openDesignWindow = (design: Design, title: string, isNew = false) => {
    const id = nextDocId()
    designs.current[id] = design
    if (isNew) designsToName.current.add(id)
    markClean(id)
    const newZ = nextZ()
    setDocs((ds) => [
      ...ds,
      {
        id,
        kind: 'design',
        title,
        z: newZ,
        ...initialDocWindowState(ds.length),
      },
    ])
    return id
  }

  const newDesign = () => openDesignWindow(createNewDesign(), UNTITLED_DESIGN, true)

  /**
   * issue #63 — a new EMPTY sequence window (Ctrl+N or the toolbar button). This is the one sequence
   * window with no file behind it, so it cannot go through openInNewWindow: that path parses a File,
   * and an empty one fails to parse. Seed the editor slice directly, then run the SAME post-load
   * setup every loaded construct gets (sequence map first, no translations, this window's char width
   * and cut-site filter) so a blank window behaves like any other. Marked clean by afterLoad, so
   * closing an untouched blank window doesn't raise the unsaved-changes guard.
   */
  const newSequence = () => {
    const id = nextDocId()
    updateEditor(store, id, { readOnly: false, sequenceData: { name: 'Untitled', circular: false, sequence: '', features: {}, primers: {}, parts: {} } })
    prepareWindow(id, 'Untitled sequence')
    const newZ = nextZ()
    setDocs((ds) => [
      ...ds,
      {
        id,
        kind: 'sequence',
        title: 'Untitled sequence',
        z: newZ,
        ...initialDocWindowState(ds.length),
      },
    ])
    afterLoad(id, 'Untitled sequence')
  }

  // issue #63: Ctrl+N anywhere in the app. Held in a ref (same idiom as hasUnsavedRef above) so the
  // once-registered listener always calls the current closure. Skipped while the caret is in a text
  // field — Ctrl+N there belongs to the field, not to us — and preventDefault keeps Chromium from
  // opening a second browser window on the web build.
  const newSequenceRef = useRef<() => void>(() => {})
  newSequenceRef.current = newSequence
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return
      if (e.key.toLowerCase() !== 'n') return
      if (isEditableTarget(e.target)) return
      e.preventDefault()
      newSequenceRef.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // The app-wide keys that are NOT about one document, in ONE capture-phase listener so they run
  // before OVE's own hotkey handlers (which it binds from its COMMAND table, independent of any
  // menu — see editor/removedHotkeys.ts).
  //
  //  F1            the help window (asked for 2026-08-26)
  //  Ctrl+Shift+P  the module search. Conventional palette key, and it was bound to OVE's
  //                simulatePCR, a tool removed on 2026-07-27 — claiming it closes that backdoor.
  //  Ctrl+Y        redo. The bar has claimed "Ctrl+Y" all along while OVE binds mod+shift+z and
  //                nothing bound Ctrl+Y, so the label was a promise the app did not keep.
  //  Ctrl+E / Ctrl+Shift+D  swallowed: commands removed from the interface whose keys still fired.
  // Assigned further down, right after doRedo is declared — the listener below is registered once
  // and always calls the current closure (the same idiom hasUnsavedRef / newSequenceRef use).
  // Issue #254: restore saved global UI scaling on startup.
  useEffect(() => {
    applyUiScale(readUiScale())
  }, [])

  const doRedoRef = useRef<() => void>(() => {})
  //  Ctrl+S / Ctrl+Shift+S  save in a window whose keys OVE does not own (a design window): the
  //                same doSave / doSaveAs as the top bar (workspace/saveShortcut.ts). Answered while a
  //                field has focus too, as everywhere: a text field has no use for Ctrl+S.
  const saveKeyRef = useRef<(e: KeyboardEvent) => boolean>(() => false)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'F1') {
        e.preventDefault()
        window.dispatchEvent(new Event(OPEN_HELP_EVENT))
        return
      }
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return
      if (saveKeyRef.current(e)) {
        e.preventDefault()
        e.stopImmediatePropagation()
        return
      }
      const k = e.key.toLowerCase()
      if (k === '+' || k === '=' || e.code === 'NumpadAdd') {
        e.preventDefault()
        e.stopImmediatePropagation()
        stepUiScale(UI_SCALE_STEP)
        return
      }
      if (!e.shiftKey && (k === '-' || e.code === 'NumpadSubtract')) {
        e.preventDefault()
        e.stopImmediatePropagation()
        stepUiScale(-UI_SCALE_STEP)
        return
      }
      if (!e.shiftKey && (k === '0' || e.code === 'Numpad0')) {
        e.preventDefault()
        e.stopImmediatePropagation()
        setUiScale(DEFAULT_UI_SCALE)
        return
      }
      if (e.shiftKey && k === 'p') {
        // Fires even while a field has focus: it is how the module search is REACHED, and the
        // module menu focuses its own input the moment it opens.
        e.preventDefault()
        e.stopImmediatePropagation()
        window.dispatchEvent(new Event(OPEN_TOOLS_MENU_EVENT))
        return
      }
      if (!e.shiftKey && k === 'y' && !isEditableTarget(e.target)) {
        e.preventDefault()
        doRedoRef.current()
        return
      }
      // A removed command must not run just because its key survived the menu it was removed from.
      // Swallowed rather than remapped: silence is the correct behaviour for a command that is not
      // part of this app any more.
      if (isRemovedHotkey(e) && !isEditableTarget(e.target)) {
        e.preventDefault()
        e.stopImmediatePropagation()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])

  // --- Modular tools (Phase 0 spine) ----------------------------------------------------------
  // A tool result opens as its own window (kind === tool.resultKind) carrying an opaque payload the
  // tool's own renderer reads; mirrors openDesignWindow. The Workspace stays decoupled from tools.
  // Several windows of a kind can be open at once (a Custom cloning or a Modular cloning window, issue #242): one opened empty is titled "Custom cloning", the next "Custom cloning (2)", and so on, so
  // that the pills tell them apart. A window opened from a file carries the name of its file.
  const freshTitleOf = (kind: string, base: string): string => {
    const taken = new Set(docsRef.current.filter((d) => d.kind === kind).map((d) => d.title))
    if (!taken.has(base)) return base
    for (let n = 2; ; n++) if (!taken.has(`${base} (${n})`)) return `${base} (${n})`
  }
  const openToolWindow = (kind: string, payload: unknown, title: string): string => {
    const id = nextDocId()
    toolPayloads.current[id] = payload
    const newZ = nextZ()
    // A tool window opens MAXIMIZED like every window (NEW_WINDOW_MAXIMIZED); this geometry (≈90% of the canvas, centered, or the tool's own
    // preferred size) is what un-maximizing restores to. Falls back to a generous fixed size if the canvas isn't measured yet.
    const cw = canvasRef.current?.clientWidth ?? 1200
    const ch = canvasRef.current?.clientHeight ?? 820
    const wanted = toolByResultKind(kind)?.preferredSize
    const w = Math.min(wanted?.width ?? 1120, Math.round(cw * 0.94))
    const h = Math.min(wanted?.height ?? 840, Math.round(ch * 0.94))
    const geometry = { x: Math.max(10, Math.round((cw - w) / 2)), y: Math.max(10, Math.round((ch - h) / 2)), w, h }
    setDocs((ds) => [...ds, { id, kind, title, geometry, z: newZ, minimized: false, maximized: NEW_WINDOW_MAXIMIZED }])
    return id
  }

  // Grow a tool window so its content fits exactly (FitToContent measured `extra` overflow on mount),
  // clamped to the canvas; re-centered. One-shot — the user can resize freely afterwards.
  const fitToolWindow = (id: string, extraW: number, extraH: number) => {
    const cw = canvasRef.current?.clientWidth ?? 1400
    const ch = canvasRef.current?.clientHeight ?? 900
    setDocs((ds) =>
      ds.map((doc) => {
        if (doc.id !== id) return doc
        const g = doc.geometry
        const w = Math.min(cw - 16, g.w + extraW + 26) // +slack for scrollbar/padding
        const h = Math.min(ch - 16, g.h + extraH + 26)
        return { ...doc, geometry: { x: Math.max(8, Math.round((cw - w) / 2)), y: Math.max(8, Math.round((ch - h) / 2)), w, h } }
      }),
    )
  }

  // Chaining API handed to tool result views: open a result as a new window, or apply it back to
  // the source editor (a length-neutral base substitution → features/coords stay valid).
  const toolResultApi: ToolResultApi = {
    openFile: (filename, content, options) => openInNewWindow(new File([content], filename), { neverSaved: true, enzymes: options?.enzymes }),
    // issue #46: open a File as-is (binary-safe, so .sbd hits from the library search open correctly),
    // optionally landing ON the hit (selected + scrolled to) rather than at base 1.
    openExistingFile: (file, opts) => openFileAtRange(file, opts),
    replaceRange: (editorName, start, end, newSeq, opts) => {
      const label = opts?.label ?? 'Codon optimization'
      const what = opts?.what ?? 'the optimized sequence'
      const sd = liveSeq(editorName) as
        | { sequence?: string; features?: Record<string, never>; primers?: Record<string, never> }
        | undefined
      if (!sd?.sequence) return Promise.resolve(false)
      // What the write does and whether it is done at all: tools/replaceRangeRules.ts, `planReplacement`, the function the headless review runner asks too. A window made its proposal from the
      // bases the construct held when it opened (it is never invalidated when the construct changes): written over a construct that has changed since, it corrupts it (review finding cs1-04),
      // so the stale check comes first, and a construct that became SHORTER than the stored range is told too, not a silent return. The splice handles an ORIGIN-SPANNING range (start > end),
      // which a clicked feature on a circular plasmid produces, and keeps the letter case of the bases it replaces (cs1-16). The primers that go with the write are exactly
      // those with a CHANGED base under them (by decision; also not those that lie between two distant changes of one write, cs1-06): a primer is a nucleotide-level claim, features stay valid.
      const plan = planReplacement({ sequence: sd.sequence, features: sd.features, primers: sd.primers }, start, end, newSeq, opts?.expected)
      if (plan.refused === 'stale') {
        window.toastr?.warning(`The sequence differs from the one this window was made from (first difference at ${formatNumber(plan.position + 1)}); nothing was changed. Reopen the module to work on the current sequence.`, label)
        return Promise.resolve(false)
      }
      if (plan.refused === 'outside') return Promise.resolve(false)
      if (plan.refused === 'length') {
        window.toastr?.warning(`The replacement differs in length from the selection; nothing was changed.`, label)
        return Promise.resolve(false)
      }
      const { next, changed, invalid } = plan
      // How many bases ACTUALLY change. The title said "Replace selection?" for a one-base silent mutation while 4,477 bp were selected, read as "the whole selection is overwritten"
      // (newcomer audit 2026-10-10). Case-insensitive: the file's case is not a change.
      const changedLabel = `${formatNumber(changed)} base${changed === 1 ? '' : 's'}`
      const dropCount = invalid.primerIds.length + invalid.featureIds.length

      const applyEdit = () => {
        updateEditor(
          store,
          editorName,
          {
            sequenceData: {
              ...sd,
              sequence: next,
              // Sequence and pruning go in ONE dispatch so a single Ctrl+Z restores both; two
              // dispatches would leave an undo state with new bases and old primers.
              features: withoutIds(sd.features, invalid.featureIds),
              primers: withoutIds(sd.primers, invalid.primerIds),
            },
          },
          UNDOABLE_EDIT,
        )
        window.toastr?.success(
          dropCount === 0
            ? `Selection replaced with ${what}.`
            : `Selection replaced with ${what}. ${dropCount} primer annotation${dropCount === 1 ? '' : 's'} on the changed bases removed.`,
          label,
        )
      }

      // Overwriting bases is destructive, so it always confirms — and this is the
      // only layer that knows whether primers go with it, so the wording can be honest (issue #65 names
      // the elements). CodonView deliberately no longer asks; one action, one dialog.
      const shown = invalid.names.slice(0, 10).join(', ')
      return confirm({
        title: dropCount === 0 ? `Change ${changedLabel}?` : `Change ${changedLabel} and drop ${dropCount} primer annotation${dropCount === 1 ? '' : 's'}?`,
        message:
          dropCount === 0
            ? `Replaces the selection with ${what}: ${changedLabel} changed, length and feature coordinates unchanged. Ctrl+Z reverts it.`
            : `The changed bases no longer match ${dropCount === 1 ? 'this primer' : 'these primers'}: ${shown}${invalid.names.length > 10 ? ', …' : ''}. ${dropCount === 1 ? 'It is' : 'They are'} removed with the substitution; one Ctrl+Z reverts both. Features, and primers outside the changed bases, are kept.`,
        confirmLabel: dropCount === 0 ? 'Change' : 'Change and drop',
        danger: true,
      }).then((ok) => {
        if (ok) applyEdit()
        return ok
      })
    },
    // issue #50: reuse the SAME reveal path a library-search hit uses (self-verifying selection + scroll),
    // so a chart click lands on the bases exactly like clicking a search result does.
    selectRange: (editorName, start, end) => {
      if (!docs.some((d) => d.id === editorName && d.kind === 'sequence')) return
      focus(editorName)
      revealRange(editorName, { start, end })
    },
    // Remember which window asked to pick (it's the focused one when the button is clicked); picking
    // hides it and the user clicks the sequence window (stealing focus), so raise the caller back to
    // the front when the pick resolves or cancels.
    pickPrimerFromMap: () => {
      const caller = focusedId
      return beginPickPrimer().finally(() => {
        if (caller) focus(caller)
      })
    },
    openToolResult: (kind, payload, title) => {
      openToolWindow(kind, payload, title)
    },
  }

  // Run a tool on the focused SEQUENCE window → open its result window.
  // issue #46: a tool declaring `needsDoc: false` doesn't read a document at all (it works on the
  // shared folders), so it runs with an empty context even when nothing is open.
  // `opts.id` runs the tool on a window other than the focused one (a right-click in a window whose
  // focus has not landed yet); `opts.seed` is what the launching gesture already chose.
  const runTool = async (tool: ToolDef, opts?: { id?: string; seed?: unknown }) => {
    const id = opts?.id ?? focusedId
    const runDoc = docs.find((d) => d.id === id) ?? null
    // issue #59: a singleton tool owns ONE window. Raise (and un-minimize) the existing one instead
    // of opening another — the button then reads as "show me the library search", which is what the
    // user means when they press it a second time. This is the ONLY place that does the raise: the
    // needsDoc branch below used to repeat it verbatim, which was unreachable (the one tool with
    // needsDoc:false is also singleton, so it always returned here first).
    if (tool.singleton) {
      const open = docs.find((d) => d.kind === tool.resultKind)
      if (open) {
        if (open.minimized) patch(open.id, { minimized: false })
        focus(open.id)
        return
      }
    }
    if (tool.needsDoc === false) {
      const res = await tool.run({ editorName: '', sequence: '', circular: false, selection: null, docTitle: '', openSequences: [] })
      if (res) openToolWindow(tool.resultKind, res.payload, tool.singleton ? res.title : freshTitleOf(tool.resultKind, res.title))
      return
    }
    if (!id || runDoc?.kind !== 'sequence') return
    const seq = liveSeq(id) as { sequence?: string; circular?: boolean } | undefined
    // All open sequence windows (for multi-sequence tools like the digest comparator).
    const openSequences = docs
      .filter((d) => d.kind === 'sequence')
      .map((d) => {
        const s = liveSeq(d.id) as { sequence?: string; circular?: boolean } | undefined
        return { editorName: d.id, title: d.title, sequence: s?.sequence ?? '', circular: !!s?.circular }
      })
      .filter((s) => s.sequence)
    const selection = getSelectionRange(id)
    const ctx: ToolContext = {
      editorName: id,
      sequence: seq?.sequence ?? '',
      circular: !!seq?.circular,
      selection,
      docTitle: runDoc?.title ?? 'sequence',
      openSequences,
      seed: opts?.seed,
    }
    const res = await tool.run(ctx)
    // N1: remember which construct the module window was started on, so the bar's modules act on it while that window is in front.
    if (res) toolStartedOn.current[openToolWindow(tool.resultKind, res.payload, res.title)] = id
  }
  // A primer's context menu → the PCR module with that primer in the reaction (PCR_WITH_PRIMER_EVENT). The listener
  // reads runTool through a ref: it is subscribed once, and runTool closes over this render's state.
  const runToolRef = useRef(runTool)
  runToolRef.current = runTool
  // the window operations, for the listeners that are subscribed once
  const windowOpsRef = useRef({ patch, focus })
  windowOpsRef.current = { patch, focus }
  useEffect(() => {
    const onPcr = (e: Event) => {
      const d = (e as CustomEvent<{ editorName: string; primer: { name: string; sequence: string } }>).detail
      const tool = TOOL_REGISTRY.find((t) => t.id === 'pcr')
      if (tool && d) void runToolRef.current(tool, { id: d.editorName, seed: d.primer })
    }
    window.addEventListener(PCR_WITH_PRIMER_EVENT, onPcr)
    return () => window.removeEventListener(PCR_WITH_PRIMER_EVENT, onPcr)
  }, [])
  // The right-click menu of a selection, a feature or a part -> "Find PCR primers": the PCR module with that range as its region (PCR_PRIMERS_FOR_REGION_EVENT). The range travels as the seed, so a feature
  // that is right-clicked but not selected is the region all the same.
  useEffect(() => {
    const onRegion = (e: Event) => {
      const d = (e as CustomEvent<{ editorName: string; region: { start: number; end: number } }>).detail
      const tool = TOOL_REGISTRY.find((t) => t.id === 'pcr')
      if (tool && d) void runToolRef.current(tool, { id: d.editorName, seed: { region: d.region } })
    }
    window.addEventListener(PCR_PRIMERS_FOR_REGION_EVENT, onRegion)
    return () => window.removeEventListener(PCR_PRIMERS_FOR_REGION_EVENT, onRegion)
  }, [])

  // The right-click menus of a selection, a feature and a part -> Codon optimization / Silent mutations on that range (RUN_TOOL_ON_RANGE_EVENT, UI prototype P10). The pane has selected the range, so the tool reads it as
  // the top bar's button does.
  useEffect(() => {
    const onRunTool = (e: Event) => {
      const d = (e as CustomEvent<{ editorName: string; toolId: string; seed?: unknown }>).detail
      const tool = d && TOOL_REGISTRY.find((t) => t.id === d.toolId)
      if (tool) void runToolRef.current(tool, { id: d.editorName, seed: d.seed })
    }
    window.addEventListener(RUN_TOOL_ON_RANGE_EVENT, onRunTool)
    return () => window.removeEventListener(RUN_TOOL_ON_RANGE_EVENT, onRunTool)
  }, [])

  // "Add to Custom cloning" shows the custom assembly window on EVERY add: the window that holds the list the part went to is raised and un-minimized, and where no window holds it (the list that is remembered
  // between sessions, with no window open) a window is opened, which takes that list. UI prototype P4b: a part added from a second construct left the window behind its pill, and the
  // first-time user could not see what the add had done. Before, an open window was NOT raised (it would cover the map the next part is taken from); that is the price, and the commit can be dropped for a user
  // who adds many parts from one map. With several windows open (issue #242) a part goes to the window the user used last. The windows are read through `docsRef`, which holds those of the latest render.
  useEffect(() => {
    const onOpenCloning = (e: Event) => {
      const list = (e as CustomEvent<{ list?: AssemblyList } | undefined>).detail?.list
      const held = docsRef.current.find((d) => d.kind === 'custom-cloning' && !!list && windowListOf(toolPayloads.current[d.id]) === list)
      if (held) {
        if (held.minimized) windowOpsRef.current.patch(held.id, { minimized: false })
        windowOpsRef.current.focus(held.id)
        return
      }
      const tool = TOOL_REGISTRY.find((t) => t.id === 'custom-cloning')
      if (tool) void runToolRef.current(tool)
    }
    window.addEventListener(OPEN_CUSTOM_CLONING_EVENT, onOpenCloning)
    return () => window.removeEventListener(OPEN_CUSTOM_CLONING_EVENT, onOpenCloning)
  }, [])

  // The Custom cloning window that comes to the front (its pill, its title bar, a click in it) is the one a map's "Add to Custom cloning" adds to from now on (issue #242): its list is told at every change of the
  // focused window, so that raising a window counts as using it, and the windows of other kinds in between (the map the part is taken from) leave the choice as it was.
  useEffect(() => {
    if (focusedId) windowListOf(toolPayloads.current[focusedId])?.touch()
  }, [focusedId])

  // UI prototype F2: a sequence window's "Choose enzymes…" opens the one Enzymes dialog, which acts on the focused window
  // (the click into the window focused it on mousedown, before this click arrived).
  useEffect(() => {
    const onOpenEnzymes = () => setEnzymesOpen(true)
    window.addEventListener(OPEN_ENZYMES_EVENT, onOpenEnzymes)
    return () => window.removeEventListener(OPEN_ENZYMES_EVENT, onOpenEnzymes)
  }, [])

  // A saved alignment (.seqaln, 2026-09-27) reopens as the alignment window it was — reference,
  // reads with their traces, ticks and the alignment on screen — without the reference window or
  // the .ab1 files. Plain Save then writes back to the file it came from.
  const openAlignmentFile = async (file: File, key: string) => {
    try {
      const session = parseAlignSession(await file.text(), newReadId)
      const payload: AlignPayload = { editorName: '', ...session.reference, session }
      const title = file.name.replace(new RegExp(`\\.${ALIGN_SESSION_EXT}$`, 'i'), '')
      const id = openToolWindow('align-reads', payload, title)
      docOpenKey.current[id] = key
      const src = sourcePathOf(file)
      if (src) toolDocSaveTarget.current[id] = src
      return id
    } catch (err) {
      window.toastr?.error(fileErrorText(err, 'read'), 'Open failed')
    }
  }

  /**
   * A saved Custom cloning window (.seqcloning) or Modular cloning window (.seqgoldengate) opens as a window of its own, in the state it was saved in (tools/cloning/cloningDocument.ts,
   * tools/goldengate/goldenGateDocument.ts). Windows of these kinds can be open several times at once (issue #242, a project rule), so nothing is replaced and nothing is asked. Nothing is written into the oligo
   * tables, the folders or the settings of this PC: the file holds what it needs. One window per FILE: openFileAtRange raises the window a file already has.
   */
  const openSavedWindowFile = async (file: File, key: string, kind: string) => {
    try {
      const text = await file.text()
      const base = file.name.replace(/\.[^.]+$/, '')
      const doc = kind === 'custom-cloning' ? parseCloningDocument(text) : parseGoldenGateDocument(text)
      const id = openToolWindow(kind, { document: doc }, base)
      docOpenKey.current[id] = key
      const src = sourcePathOf(file)
      if (src) toolDocSaveTarget.current[id] = src
      return id
    } catch (err) {
      window.toastr?.error(fileErrorText(err, 'read'), 'Open failed')
    }
  }

  const openDesignFile = async (file: File) => {
    try {
      const design = await readDesignFile(file)
      // FB-34: name the window AND the in-app design from the file's identity. A saved
      // .seqdesign often still carries the default "Untitled design" title even when its
      // FILENAME is the real construct name, so when the stored title is empty/default we
      // adopt the filename (minus extension). Setting design.title too keeps DesignEditor's
      // onChange from overwriting the window title back to the default on mount.
      const base = file.name.replace(new RegExp(`\\${SEQDESIGN_EXT}$`, 'i'), '').trim()
      if (base && (!design.title || design.title === UNTITLED_DESIGN)) design.title = base
      const id = openDesignWindow(design, design.title || base || file.name)
      const src = sourcePathOf(file)
      if (src) docSourcePath.current[id] = src
      return id
    } catch (err) {
      window.toastr?.error(fileErrorText(err, 'read'), 'Open failed')
    }
  }

  // Route a picked/dropped file: .seqdesign → design window, else the shared sequence open path,
  // which raises the window a construct already has rather than opening it twice (issue #99).
  // A FASTQ file opens as the reads window. Read by the app's own reader (io/fastq.ts); the size limit
  // is the one every sequence file has. The key is recorded BEFORE the read, so a second open of the
  // same file in the same tick raises nothing twice, and erased again if the file cannot be read.
  const openFastqFile = async (file: File, key: string) => {
    const pending = `pending-fastq:${key}`
    docOpenKey.current[pending] = key
    try {
      if (file.size > MAX_SEQUENCE_FILE_BYTES)
        throw new Error(`The file is ${Math.round(file.size / (1024 * 1024))} MB; the limit is ${Math.round(MAX_SEQUENCE_FILE_BYTES / (1024 * 1024))} MB.`)
      const records = parseFastq(await file.text())
      if (!records.length) throw new Error('The file contains no FASTQ record.')
      const payload: FastqReadsPayload = { fileName: file.name, records }
      const id = openToolWindow(FASTQ_READS_KIND, payload, file.name)
      docOpenKey.current[id] = key
      const src = sourcePathOf(file)
      if (src) docSourcePath.current[id] = src
      return id
    } catch (err) {
      window.toastr?.error(fileErrorText(err, 'read'), 'Open failed')
    } finally {
      delete docOpenKey.current[pending]
    }
  }

  const openAnyFile = (file: File) => openFileAtRange(file)

  // A module chosen on the start screen while nothing is open: it waits for the next construct and
  // starts on it. Fired from an effect, not from the load callback, so `runTool` and the gates read
  // the window that is focused AFTER the open, not the closure from before it.
  // UI prototype N1: which construct each module window was started on, and the construct window that was in front last.
  const toolStartedOn = useRef<Record<string, string>>({})
  const lastConstructRef = useRef<string | null>(null)
  const [queuedItem, setQueuedItem] = useState<BarItem | null>(null)
  const [queuedFire, setQueuedFire] = useState(0)
  const queuedRef = useRef<BarItem | null>(null)
  queuedRef.current = queuedItem
  useEffect(() => {
    if (!queuedFire) return
    const item = queuedRef.current
    if (!item) return
    if (barCtxRef.current?.focusedKind !== 'sequence') return
    setQueuedItem(null)
    // One frame later: the editor slice is loaded (afterLoad ran) but the selection-dependent gates
    // and the focused window are read fresh from this render's context.
    const t = window.setTimeout(() => runItem(item, barCtxRef.current), 0)
    return () => window.clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queuedFire])
  const barCtxRef = useRef<BarItemCtx>(null as unknown as BarItemCtx)
  const barItems = useRef<BarItem[]>(buildBarItems()).current

  const onPick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files
    if (files) Array.from(files).forEach(openAnyFile)
    e.target.value = '' // allow re-opening the same file
  }

  // "Open" — the OS dialog from the main process where there is one (issue #101: the hidden file
  // input opens no picker at all on the institute machine), the input everywhere else. The native
  // route also hands over the file's PATH, so a plain Save writes back with no prompt and the
  // window is recognised as holding that file (issues #33 / #99).
  const openPicker = () => {
    void pickFilesNatively({ purpose: 'open-construct', title: 'Open file', extensions: SUPPORTED_EXTS_BARE, filterName: 'Sequence, design, alignment and assembly files' })
      .then((files) => {
        if (files === null) return pickViaInput(fileInput.current, 'open-construct') // web build: no native dialog
        files.forEach(openAnyFile)
      })
      .catch((err) => window.toastr?.error(fileErrorText(err, 'read'), 'Open failed'))
  }

  // issue #101 — when a file dialog was asked for and none appeared, the app SAYS SO and offers to
  // report it, pre-filled. Two reports (#91, #101) said only "the button does nothing", because
  // that is genuinely all there was to see: no dialog, no error, nothing written down. The fault
  // has never once happened on a machine I can reach, so the app has to be the witness.
  //
  // It stops at OFFERING. The report is filed by the user's own click and their own token — an app
  // that opened issues by itself would file them for every stray timing, and from a machine whose
  // owner never saw them.
  // Issue #218: show a subtle status pill whenever Windows takes > 600 ms to display a native
  // file/folder/save dialog (common on institute PCs with slow or disconnected network drives).
  const [pendingDialog, setPendingDialog] = useState<DialogPurpose | null>(null)
  useEffect(() => subscribePendingDialog(setPendingDialog), [])

  useEffect(() => {
    setDialogFailureListener(({ purpose, reason }) => {
      const what = describeDialogPurpose(purpose)
      window.toastr?.warning(`No file dialog appeared for "${what}". A report has been prepared.`, 'File dialog did not open')
      setFeedbackDraft({
        title: `No file dialog appeared: ${what}`,
        description: [
          `Pressed "${what}" and no file dialog appeared: ${reason}.`,
          '',
          'What I was doing:',
          '',
          '(Helpful: had a file dialog opened earlier in this session? Had the app just been started?)',
        ].join('\n'),
      })
      setFeedbackOpen(true)
    })
    return () => setDialogFailureListener(null)
  }, [])

  // issue #67 — a construct double-clicked in Explorer (or opened from SeqBuilder with SeqEditor
  // set as the .gb handler) arrives in the RUNNING app via the main process's single-instance
  // lock, and becomes a document window here like any other file. Subscribed once, on mount: the
  // preload tells main it is listening, which also replays anything that arrived during startup —
  // the case of double-clicking a file while the app is not yet running. `openAnyFileRef` keeps
  // the effect from re-subscribing on every render without going stale.
  const openAnyFileRef = useRef(openAnyFile)
  openAnyFileRef.current = openAnyFile
  const focusedIdRef = useRef(focusedId)
  focusedIdRef.current = focusedId
  const restoringSession = useRef(true)
  const externalOpenedOnStart = useRef(false)

  const persistSessionRef = useRef<() => void>(() => undefined)
  persistSessionRef.current = () => {
    const session = buildWorkspaceSession(docsRef.current, focusedIdRef.current, {
      filePathOf: (id) => toolDocSaveTarget.current[id] || docSourcePath.current[id],
      cloningDraftOf: (id) => {
        try {
          return toolDocumentOf(toolPayloads.current[id])?.serialize() ?? null
        } catch {
          return null
        }
      },
      designOf: (id) => designs.current[id],
    })
    saveWorkspaceSession(session)
  }

  const restoreDraftRef = useRef<(entry: ReturnType<typeof readWorkspaceSession>['entries'][number]) => Promise<string | undefined>>(async () => undefined)
  restoreDraftRef.current = async (entry) => {
    if (entry.kind === 'file') {
      try {
        const file = await readPathAsFile(entry.path)
        return await openAnyFileRef.current(file)
      } catch {
        return undefined
      }
    }
    if (entry.kind === 'custom-cloning-draft') {
      try {
        const doc = parseCloningDocument(entry.text)
        return openToolWindow('custom-cloning', { document: doc }, entry.title)
      } catch {
        return openToolWindow('custom-cloning', {}, entry.title)
      }
    }
    if (entry.kind === 'custom-cloning-open') {
      return openToolWindow('custom-cloning', {}, entry.title)
    }
    if (entry.kind === 'design-draft') {
      return openDesignWindow(entry.design, entry.title, false)
    }
    return undefined
  }
  const focusRef = useRef(focus)
  focusRef.current = focus

  useEffect(() => {
    subscribeToExternalOpens((file) => {
      externalOpenedOnStart.current = true
      void openAnyFileRef.current(file)
    })
    let cancelled = false
    const session = readWorkspaceSession()
    if (!session.entries.length) {
      restoringSession.current = false
    } else {
      void (async () => {
        let activeRestoredId: string | undefined
        try {
          for (let i = 0; i < session.entries.length; i++) {
            if (cancelled) return
            const id = await restoreDraftRef.current(session.entries[i])
            if (i === session.activeIndex && id) activeRestoredId = id
          }
          if (!cancelled && activeRestoredId && !externalOpenedOnStart.current) {
            focusRef.current(activeRestoredId)
          }
        } finally {
          if (!cancelled) {
            restoringSession.current = false
            persistSessionRef.current()
          }
        }
      })()
    }
    const flush = () => {
      if (!restoringSession.current) persistSessionRef.current()
    }
    window.addEventListener('beforeunload', flush)
    window.addEventListener('pagehide', flush)
    return () => {
      cancelled = true
      window.removeEventListener('beforeunload', flush)
      window.removeEventListener('pagehide', flush)
    }
  }, [])

  useEffect(() => {
    if (!restoringSession.current) persistSessionRef.current()
  }, [docs, focusedId])

  // FB-21: keep the global undo/redo buttons in sync with the focused SEQUENCE window's
  // OVE history. Selecting the past/future-length signature via the dock's subscription
  // primitive re-renders the bar exactly when it changes (string value → automatic equality;
  // design windows have no slice → stable '0:0', so they never re-render here — they report
  // through registerDesignUndo / bumpBar instead).
  useOveSelector((root) => {
    const h = focusedId ? root.VectorEditor?.[focusedId]?.sequenceDataHistory : undefined
    return `${h?.past?.length ?? 0}:${h?.future?.length ?? 0}`
  })

  // Every edit replaces a window's sequenceData object (redux), so the IDENTITIES of those objects
  // are a change signal that costs a WeakMap lookup per store update — no serialising per keystroke.
  const seqDataIds = useRef(new WeakMap<object, number>())
  const nextSeqDataId = useRef(1)
  const seqEditSignal = useOveSelector((root) =>
    docsRef.current
      .filter((d) => d.kind === 'sequence')
      .map((d) => {
        const o = root.VectorEditor?.[d.id]?.sequenceData as object | undefined
        if (!o) return 0
        let n = seqDataIds.current.get(o)
        if (!n) {
          n = nextSeqDataId.current++
          seqDataIds.current.set(o, n)
        }
        return n
      })
      .join('|'),
  )
  // Re-run on the window LIST (ids), not on every change of `docs` (focus, z, geometry), and compare a
  // sequence window again only when its sequenceData object changed or a load/save moved its baseline:
  // `isDirty` serialises the whole document, sequence included (performance review 04.11.2026).
  const docIdsKey = docs.map((d) => d.id + ':' + d.kind).join('|')
  const dirtyMemo = useRef(new Map<string, { obj: object; tick: number; dirty: boolean }>())
  useEffect(() => {
    const t = window.setTimeout(() => {
      const next = new Set<string>()
      for (const d of docsRef.current) {
        if (!canBeSaved(d.kind)) continue
        const obj = d.kind === 'sequence' ? (liveSeq(d.id) as object | undefined) : undefined
        const memo = dirtyMemo.current.get(d.id)
        let dirty: boolean
        if (obj && memo && memo.obj === obj && memo.tick === dirtyTick) dirty = memo.dirty
        else {
          dirty = isDirty(d.id)
          if (obj) dirtyMemo.current.set(d.id, { obj, tick: dirtyTick, dirty })
        }
        if (dirty) next.add(d.id)
      }
      // a closed window's entry would keep its whole sequence alive
      for (const id of [...dirtyMemo.current.keys()]) if (!docsRef.current.some((d) => d.id === id)) dirtyMemo.current.delete(id)
      setDirtyIds((prev) => (prev.size === next.size && [...next].every((id) => prev.has(id)) ? prev : next))
    }, 300)
    return () => window.clearTimeout(t)
  }, [seqEditSignal, dirtyTick, docIdsKey, isDirty])
  const isSliceless = (kind: string) => kind === 'design' || isToolDocumentKind(kind)
  const hasSliceless = docs.some((d) => isSliceless(d.kind))
  // The slow poll compares ONLY the windows without an OVE slice, and changes state only when one of them changes its answer. It used to
  // bump `dirtyTick`: the whole Workspace and every editor re-rendered every 1.5 s, and the tick, being the sequence memo's key,
  // re-serialised every construct window as well (whole-app review, workspace-windows-06).
  useEffect(() => {
    if (!hasSliceless) return
    const t = window.setInterval(() => {
      const answers = docsRef.current
        .filter((d) => isSliceless(d.kind))
        .map((d) => [d.id, isDirty(d.id)] as const)
      setDirtyIds((prev) => slicelessDirtyMerged(prev, answers))
    }, 1500)
    return () => window.clearInterval(t)
  }, [hasSliceless, isDirty])

  const focusedDoc = docs.find((d) => d.id === focusedId) ?? null
  const focusedKind: DocKind | null = focusedDoc?.kind ?? null
  // N1: the construct window that was in front last (read at render by constructForModules; a window that closed is skipped there).
  useEffect(() => {
    if (focusedKind === 'sequence' && focusedId) lastConstructRef.current = focusedId
  }, [focusedId, focusedKind])

  // Whether a module that acts on a RANGE can run at all (issue #128). SUBSCRIBED, not read during
  // render: the history signature above changes when undo/redo availability does — which is why
  // those two work as plain reads — but a selection touches neither, so nothing re-rendered the bar
  // and every `gate: 'selection'` module stayed grey with a selection sitting right there.
  const barHasSelection = useOveSelector((root) =>
    focusedKind === 'sequence' && focusedId ? sliceHasSelectionRange(root.VectorEditor?.[focusedId]) : false,
  )
  // Bases selected in an ALIGNMENT window are a selection too, for the modules that only need bases (BLAST).
  // The selection lives in the panel's React state; the registry tells the bar when it changes.
  const [, bumpAlignSelection] = useReducer((x: number) => x + 1, 0)
  useEffect(() => subscribeAlignSelection(bumpAlignSelection), [])
  const focusedAlignSelection = focusedKind === 'align-reads' && focusedId ? alignSelectionOf(toolPayloads.current[focusedId]) : null

  // FB-21: redo on the FOCUSED window, for the app-wide Ctrl+Y. A sequence window uses OVE's native
  // VE_REDO (the action its own key dispatches); a design window uses the handle it published via
  // registerDesignUndo. The bar's Undo and Redo buttons, which also ran through here, left the bar
  // on 2026-11-19 (the keys remain).
  const focusedIsDesign = focusedKind === 'design'
  const doRedo = () => {
    if (!focusedId) return
    if (focusedIsDesign) designUndoApi.current[focusedId]?.redo()
    else store.dispatch({ type: 'VE_REDO', meta: { editorName: focusedId } })
  }
  doRedoRef.current = doRedo

  const warnNoWindow = () => window.toastr?.warning('No construct is open.', 'Nothing to save')

  // B9: ONE save path for any window. `as` = Save-As (user picks name/location) vs a quick save
  // under the current name; the kind (design vs sequence) picks the matching saver. `warnEmpty`
  // toasts on an empty sequence (Save / Save-As do; the unsaved-close path does NOT — closing an
  // empty doc shouldn't nag). Returns false ONLY when an empty sequence was skipped, so callers
  // markClean only after an actual save.
  /**
   * Write this window back to a `.sbd` (issue #126). Returns 'not-sbd' when the caller should carry
   * on to the GenBank path — which happens when the document holds a change the writer refuses,
   * when there is no native bridge (a `.sbd` must never take the blob-download fallback: a partly
   * decoded binary written by a fallback path is how a construct gets quietly corrupted), or when
   * the user asked for Save As and chose a name that is not a `.sbd`. A name chosen in this function's own dialog comes back with it
   * (`{ genbankPath }`), so the caller writes there instead of asking a second time (whole-app review, workspace-windows-07).
   */
  const saveSbdDoc = async (id: string, title: string, asNew: boolean, seq: ExportableSequence): Promise<'saved' | 'cancelled' | 'not-sbd' | { genbankPath: string }> => {
    const state = sbdDocs.current[id]
    if (!state || !seq) return 'not-sbd'
    const nb = nativeSave()
    if (!nb || typeof nb.writeFileBytes !== 'function') return 'not-sbd'

    let written: ReturnType<typeof sbdSaveBytes>
    try {
      written = sbdSaveBytes(state, seq)
    } catch (err) {
      // Refused BY NAME — the message lists the changes that would have been dropped. Falling
      // through to GenBank is the right offer: it keeps every one of them.
      window.toastr?.warning((err as Error).message, 'Cannot save as .sbd')
      return 'not-sbd'
    }

    const remembered = seqSaveTarget.current[id]
    const known = !asNew && remembered && isNativeTarget(remembered) && isSbdPath(remembered.nativePath) ? remembered.nativePath : null
    let path = known
    if (!path) {
      const chosen = await nb.saveDialog(suggestedSbdName(title))
      if (!chosen) return 'cancelled'
      // The dialog lets any name through, and a `.sbd` name is what makes this the right writer.
      // Anything else is the user asking for a different format, so hand it to the GenBank path.
      if (!isSbdPath(chosen)) return { genbankPath: chosen }
      path = chosen
    }

    // A file that cannot be written (held open by another program, read-only, drive gone) makes the native write REJECT; it does not
    // return `written: false`. Uncaught, the rejection left no message at all, and "Save" in the unsaved-changes dialog seemed to do
    // nothing (whole-app review 22.11.2026). The reason is shown, as the GenBank paths show theirs.
    const target = path
    const wrote = await writeOrReason(() => saveBytesNative(target, written.buffer))
    const res = wrote.ok ? wrote.value : null
    if (!res?.written) {
      window.toastr?.error(wrote.ok ? 'The file could not be written.' : wrote.reason, 'Save failed')
      return 'cancelled'
    }
    // The written bytes are what the NEXT save patches, and `after` is what it diffs against —
    // otherwise the second save would try to apply the first one's changes a second time.
    sbdDocs.current[id] = written.next
    seqSaveTarget.current[id] = { nativePath: path }
    docSourcePath.current[id] = path
    docOpenKey.current[id] = identityOfPath(path)
    patch(id, { title: path.split(/[\\/]/).pop() || title })
    // the window is marked clean by saveSettled, with the content written (writtenContent), not here with the content it holds now
    const what = written.unchanged ? 'No changes; the file was written unchanged.' : written.applied.join('; ')
    window.toastr?.success(what, res.backup ? 'Saved (original kept as .original.bak)' : 'Saved')
    return 'saved'
  }

  /**
   * Write this window to `path` as a `.sbd`, by whichever route the document allows.
   *
   * TWO ROUTES, and the difference matters: a window that CAME from a `.sbd` is written by patching
   * that file (every undecoded byte of the original travels through untouched, which is the whole
   * strategy — issue #126). A window that did not is built from the SEED shipped with the app, a
   * real SeqBuilder file driven to this construct with the same three operations SeqBuilder has
   * already accepted (issue #136). The patch route is preferred wherever it exists, because keeping
   * the user's own file is always closer to the truth than rebuilding it.
   *
   * A refusal is by NAME — the message lists what could not be written — and the file is not
   * touched. Silence here would mean a construct saved without the change the user just made.
   */
  const writeSbdToPath = async (id: string, title: string, path: string, seq: ExportableSequence): Promise<boolean> => {
    if (!seq) return false
    const state = sbdDocs.current[id]
    let bytes: Uint8Array
    let note = ''
    // What the NEXT save patches. Taken over only once the file is on disk: a write that failed
    // must leave the window describing the file that is still there.
    let next: SbdDocState
    try {
      if (state) {
        const written = sbdSaveBytes(state, seq)
        bytes = written.buffer
        note = written.unchanged ? 'No changes; the file was written unchanged.' : written.applied.join('; ')
        next = written.next
      } else {
        const seed = await loadSbdSeed()
        if (!seed) {
          window.toastr?.error('This build cannot write .sbd files (bundled template missing).', 'Cannot save as .sbd')
          return false
        }
        const made = sbdBytesFromSeed(seed, seq, path)
        bytes = made.buffer
        note = `${made.wrote} annotation${made.wrote === 1 ? '' : 's'} written.${made.caveats.length ? ' ' + made.caveats.join(' ') : ''}`
        // The document is now a patch of the file just written, so the NEXT save edits it rather
        // than rebuilding from the seed again; `next` carries where each annotation's record is.
        next = made.next
      }
    } catch (err) {
      window.toastr?.warning((err as Error).message, 'Cannot save as .sbd')
      return false
    }
    // the native write rejects when the file cannot be written; see saveSbdDoc
    const wrote = await writeOrReason(() => saveBytesNative(path, bytes))
    const res = wrote.ok ? wrote.value : null
    if (!res?.written) {
      window.toastr?.error(wrote.ok ? 'The file could not be written.' : wrote.reason, 'Save failed')
      return false
    }
    sbdDocs.current[id] = next
    seqSaveTarget.current[id] = { nativePath: path }
    docSourcePath.current[id] = path
    docOpenKey.current[id] = identityOfPath(path)
    patch(id, { title: path.split(/[\\/]/).pop() || title })
    window.toastr?.success(note, res.backup ? 'Saved (original kept as .original.bak)' : 'Saved')
    return true
  }

  // A window that is a document of its own saves its text as the file of its kind (workspace/toolDocuments.ts): an alignment as `.seqaln`, Custom cloning as `.seqcloning`, Golden Gate as
  // `.seqgoldengate`. Plain Save writes to the file it came from or was last saved as; otherwise, and on Save As, the dialog asks.
  const saveToolDocument = async (id: string, title: string, kind: string, as: boolean): Promise<boolean> => {
    const file = toolDocumentFileOfKind(kind)
    const doc = toolDocumentOf(toolPayloads.current[id])
    if (!file || !doc) return false
    const empty = doc.emptyReason()
    if (empty) {
      window.toastr?.warning(empty, 'Nothing to save')
      return false
    }
    // a plan that is still being made is waited for: the file holds the plan of the parts as they are, never of the parts before the last change
    await doc.settled?.()
    const text = doc.serialize()
    const nb = nativeSave()
    const target = toolDocSaveTarget.current[id]
    const suggested = file.suggestedName(title, doc.suggestedBaseName?.() ?? null)
    const extension = new RegExp(`\\.${file.ext}$`, 'i')
    try {
      if (nb) {
        const path = !as && target ? target : await nb.saveDialog(suggested, [file.ext])
        if (!path) return false
        await nb.writeFile(path, text)
        toolDocSaveTarget.current[id] = path
        docOpenKey.current[id] = identityOfPath(path)
        patch(id, { title: (path.split(/[\\/]/).pop() ?? title).replace(extension, '') })
        window.toastr?.success('Saved.', 'Save')
        return true
      }
      const res = await saveTextAs(text, {
        suggestedName: suggested,
        description: file.description,
        accept: { 'application/json': [`.${file.ext}`] },
        ensureExt: (name: string) => (extension.test(name) ? name : `${name}.${file.ext}`),
        askName: prompt,
      })
      return !!res
    } catch (err) {
      window.toastr?.error(fileErrorText(err, 'write'), 'Save failed')
      return false
    }
  }

  const saveDoc = async (id: string, opts: { as?: boolean; warnEmpty?: boolean } = {}): Promise<boolean> => {
    const doc = docs.find((d) => d.id === id)
    if (!doc) return false
    if (isToolDocumentKind(doc.kind)) return saveToolDocument(id, doc.title, doc.kind, !!opts.as)
    if (doc.kind === 'design') {
      // FB-38: route through the design window's own Save API so Save-As can rename the design
      // (updating the window title immediately). Fall back to the raw savers if the handle
      // isn't registered yet.
      // True only when a file was written: a cancelled dialog must leave the window open and dirty.
      return saveDesignWindow(designSaveApi.current[id], designs.current[id], !!opts.as, prompt)
    }
    const seq = liveSeq(id)
    if (!seq?.sequence) {
      if (opts.warnEmpty) window.toastr?.warning('The sequence is empty.', 'Nothing to save')
      return false
    }
    // Every writer below builds its text or bytes from THIS object, so this is what a save that succeeds has written (c1-04).
    writtenContent.current[id] = contentSnapshot(seq)
    // issue #126: a window opened from a `.sbd` saves back to `.sbd` — by patching the file it came
    // from, never by re-serialising. It is tried FIRST and falls through to GenBank when the file
    // holds a change this build cannot write, because a refusal that names the change is the whole
    // point of the layer underneath.
    //
    // Only for a PLAIN save. Save As now asks ONE dialog offering both formats (below), so routing
    // it here first would ask twice — once in `.sbd` and once in GenBank — for one Save As.
    // Write GenBank to a path the user has chosen, and make the window that file's window.
    const writeGenbankAt = async (chosen: string): Promise<boolean> => {
      const nbw = nativeSave()
      if (!nbw) return false
      const text = genbankTextOf(seq)
      try {
        await nbw.writeFile(chosen, text)
      } catch (err) {
        window.toastr?.error(fileErrorText(err, 'write'), 'Save failed')
        return false
      }
      seqSaveTarget.current[id] = { nativePath: chosen }
      docOpenKey.current[id] = identityOfPath(chosen)
      docSourcePath.current[id] = chosen
      // A GenBank window is no longer a patch of a `.sbd`: the next plain Save must write the file
      // it was just saved as, not the SeqBuilder file it came from.
      delete sbdDocs.current[id]
      patch(id, { title: (chosen.split(/[\\/]/).pop() ?? doc.title).replace(/\.(gb|gbk|genbank)$/i, '') })
      window.toastr?.success('Saved.', 'Save')
      return true
    }
    let sbdRefused = false
    if (!opts.as && sbdDocs.current[id]) {
      const done = await saveSbdDoc(id, doc.title, false, seq)
      if (typeof done === 'object') return await writeGenbankAt(done.genbankPath)
      if (done !== 'not-sbd') return done === 'saved'
      sbdRefused = true
    }
    // issue #33: plain Save writes to the remembered target in ONE click; Save-As (or a first Save with
    // no known target) prompts, then remembers where it went so the next Save is one-click too.
    //
    // A remembered `.sbd` path is NOT a target for GenBank text. After one successful `.sbd` save the
    // path stays remembered, and a later save the `.sbd` writer refuses (an added feature, a changed
    // note) arrives here: it has to ask for a GenBank location, never write into the `.sbd`.
    const remembered = seqSaveTarget.current[id]
    const target = remembered && isNativeTarget(remembered) && isBinaryConstructPath(remembered.nativePath) ? undefined : remembered
    if (!opts.as && target) {
      if (await saveGenbankTo(seq, target)) return true
      // target unwritable (moved/renamed drive) → fall through to a fresh Save-As
    }
    // A plain Save that has to ask for a location is SURPRISING — the user pressed Ctrl+S expecting
    // it to write back to the file they opened. It happens on purpose when the source is not a
    // GenBank we may rewrite (a .sbd, .dna or .fasta): silently overwriting a SeqBuilder file with
    // GenBank text would corrupt it. Say that, rather than just producing a picker out of nowhere.
    const src = docSourcePath.current[id]
    if (!opts.as && !target && src && !isGenbankPath(src)) {
      const ext = (src.split('.').pop() ?? '').toLowerCase()
      window.toastr?.info(
        `.${ext} files are not overwritten; the construct is saved as GenBank. Later saves write to the chosen file.`,
        'Save as GenBank',
      )
    }
    // SAVE AS, on a machine with the native dialog: ONE dialog that offers BOTH formats, and the
    // extension the user ends up with decides the writer (issue #136 — "SAVE as doesnt allow to
    // save as .sbd!!!!"). The type dropdown used to be derived from the suggested name alone, so a
    // GenBank construct simply had no `.sbd` row to choose.
    //
    // `.sbd` leads for a window that came from one; GenBank leads otherwise, because that is the
    // format this app is lossless in and the one most files here are.
    const nb = nativeSave()
    if (nb) {
      // After the `.sbd` writer refused this very save, GenBank leads: offering `.sbd` first would
      // send the user straight back into the refusal.
      const fromSbd = !sbdRefused && (!!sbdDocs.current[id] || isSbdPath(docSourcePath.current[id] ?? ''))
      const suggestion = fromSbd ? suggestedSbdName(doc.title) : suggestedFileName(seq, doc.title)
      const chosen = await nb.saveDialog(suggestion, fromSbd ? ['sbd', 'gb', 'gbk'] : ['gb', 'gbk', 'sbd'])
      if (!chosen) return false
      if (isSbdPath(chosen)) return await writeSbdToPath(id, doc.title, chosen, seq)
      return await writeGenbankAt(chosen)
    }
    // Offer the name of THIS window (the file the user opened / last saved it as), not the LOCUS.
    const res = await saveAsGenbank(seq, prompt, doc.title)
    if (!res) return false // user cancelled the picker
    if (res.target) seqSaveTarget.current[id] = res.target
    // Save-As makes this window the window for a DIFFERENT file — carry the identity over, or
    // opening the file just written would pass the duplicate guard and make a second window
    // (issue #99), while the file it used to hold could never be reopened.
    if (res.target && isNativeTarget(res.target)) {
      docOpenKey.current[id] = identityOfPath(res.target.nativePath)
      docSourcePath.current[id] = res.target.nativePath
    }
    // issue #29: renaming on Save-As updates the window title live.
    patch(id, { title: res.name.replace(/\.(gb|gbk|genbank)$/i, '') })
    return true
  }

  // Save (^S equivalent) / Save-As the focused window. saveDoc is async (native write / file
  // picker) — mark clean AFTER it resolves so a renamed/newly-saved title is the clean baseline.
  //
  // Every caller saves through `saveSettled`: a save that rejects (a write error no path below caught) is reported and counts as "not
  // saved", so what waits for it always runs; before, the rejection went nowhere and the unsaved-changes dialog stayed open without
  // effect (whole-app review 22.11.2026). After a save that succeeded the window may hold ANOTHER file (Save As, the first save of a new
  // sequence): the per-construct enzyme memory is told, or it would go on storing this window's enzymes under the file it was loaded from.
  //
  // A save that succeeded marks the window clean HERE, with the content it wrote (markSaved, c1-04); the callers do not mark it again.
  const saveSettled = async (id: string, opts: { as?: boolean; warnEmpty?: boolean }): Promise<boolean> => {
    delete writtenContent.current[id]
    const ok = await settledSave(saveDoc(id, opts), (reason) => window.toastr?.error(reason, 'Save failed'))
    // Only where the file has a path: a window without one (a browser file handle) keeps the key it was loaded under.
    const path = docSourcePath.current[id]
    if (ok && path && docsRef.current.find((d) => d.id === id)?.kind === 'sequence') rekeyEditorConstruct(id, constructKey(path, ''), store)
    if (ok) markSaved(id)
    else delete writtenContent.current[id]
    return ok
  }
  const doSave = () => {
    if (!focusedId || !focusedDoc) return warnNoWindow()
    void saveSettled(focusedId, { warnEmpty: true })
  }
  const doSaveAs = () => {
    if (!focusedId || !focusedDoc) return warnNoWindow()
    void saveSettled(focusedId, { as: true, warnEmpty: true })
  }
  saveKeyRef.current = (e) => {
    const which = saveShortcutFor(e, focusedKind)
    if (!which) return false
    if (which === 'saveAs') doSaveAs()
    else doSave()
    return true
  }
  // The Save button inside an assembly or design window (ui/SaveWindowButton.tsx) saves the window in front through this one path, the same `doSave` as the top bar and the key above.
  const saveActiveWindowRef = useRef<() => void>(() => {})
  saveActiveWindowRef.current = doSave
  useEffect(() => {
    const onSave = () => saveActiveWindowRef.current()
    window.addEventListener(SAVE_ACTIVE_WINDOW_EVENT, onSave)
    return () => window.removeEventListener(SAVE_ACTIVE_WINDOW_EVENT, onSave)
  }, [])
  // FB-20: export a design as a GenBank N-skeleton AND open it right away in a new
  // sequence window. Called from the design window's own Export button (not the top bar).
  // Keeps "Export" producing a real .gb file, then routes the same bytes through the
  // standard open path so the construct is immediately live in the editor.
  // B4 (Designer review 29.11.2026): the window is the written FILE's window (one window per file, issue #99). Exporting again to
  // the same file replaces its window instead of adding a second one with the same name; a window holding unsaved changes is
  // replaced only after a confirm (#11), otherwise it is raised and kept.
  const exportAndOpenDesign = async (design: Design) => {
    if (exportUnavailableReason(design) !== null) return
    const out = await exportDesignGenbankAs(design, prompt)
    if (!out) return // cancelled, or the write failed (reported by the save path)
    const file = new File([out.text], out.name, { type: 'text/plain' })
    if (out.path) {
      const key = identityOfPath(out.path)
      const existing = Object.keys(docOpenKey.current).find((id) => docOpenKey.current[id] === key)
      if (existing) {
        if (isDirty(existing)) {
          const title = docsRef.current.find((d) => d.id === existing)?.title ?? out.name
          const ok = await confirm({
            title: 'Replace window',
            message: (
              <>
                <strong>{title}</strong> has unsaved changes. Replace it with the exported file?
              </>
            ),
            confirmLabel: 'Replace',
            danger: true,
          })
          if (!ok) {
            focus(existing)
            return
          }
        }
        forceClose(existing)
      }
      openInNewWindow(file, { path: out.path })
      return
    }
    openInNewWindow(file) // a download (no native dialog): the app does not know where the file went
  }

  // FB-21: a design window (de)registers its undo/redo handle for the global bar.
  const registerDesignUndo = (id: string, api: UndoApi | null) => {
    if (api) designUndoApi.current[id] = api
    else delete designUndoApi.current[id]
    bumpBar()
  }

  // Actually remove a window (no dirty check). Refocuses the last remaining window.
  const forceClose = (id: string) => {
    forgetDirty(id)
    // Stop watching this window's enzyme selection (issue #68). Whatever it held is already
    // remembered against its construct; leaving it registered would keep diffing a dead editor.
    unregisterEditor(id)
    delete designs.current[id]
    delete toolPayloads.current[id]
    delete toolDocSaveTarget.current[id]
    delete seqSaveTarget.current[id]
    // Erase the file identity too, or the construct could never be opened again after closing its
    // window — the duplicate guard (issue #99) reads this map, not the window list.
    delete docOpenKey.current[id]
    delete docSourcePath.current[id]
    delete sbdDocs.current[id]
    // No refocusing here (issue #133): focus is the top of the visible stack, so removing a window
    // moves it to whatever the user now SEES. This used to refocus by ARRAY POSITION — the last
    // window created, not the one in front — which is how closing the front construct left the top
    // bar (and Save) pointed at a construct hidden behind it. The expression itself is pinned
    // negatively in useDocWindows.test.ts, so it is deliberately not quoted here.
    setDocs((ds) => ds.filter((d) => d.id !== id))
    // Release the window's OVE editor state (issue #151). The slice used to stay in the store after
    // the window was gone, holding the whole construct and everything OVE derived from it, so a
    // closed genome kept ~50 MB alive for the rest of the session. Cleared after the unmount (the
    // timeout), so no mounted component ever renders against the reset slice. The editors MOUNTED IN
    // this window go with it (`<id>-…`: the `-enzsel` preview of a construct window, the embedded
    // Sequence View of a tool window). The views of tool windows that were started FROM this window
    // and are still open are not among them: their names begin with their own window's id
    // (enzymes/embeddedViewHost.ts; whole-app review 22.11.2026: closing the construct emptied them).
    // Its cached cut sites go too, unless another open window shows the very same sequence.
    const closingSeq = (liveSeq(id) as { sequence?: string } | undefined)?.sequence
    setTimeout(() => {
      releaseEditorState(id)
      const stillShown = getEditorNames().some((n) => (liveSeq(n) as { sequence?: string } | undefined)?.sequence === closingSeq)
      if (!stillShown) {
        forgetCutsitesOf(closingSeq)
        // a scan still running for this construct must not put its answer back into the cache after the close
        forgetUniverseScanOf(closingSeq)
      }
    }, 0)
  }

  // Close request from the window's ✕: guard unsaved edits with a confirm dialog.
  // Only a window that CAN be saved is ever guarded (issue #97) — a tool result has no file behind
  // it, so offering to save it would name work that does not exist.
  const requestClose = (id: string) => {
    const guarded = docs.find((d) => d.id === id)
    if (guarded && canBeSaved(guarded.kind) && isDirty(id)) {
      const doc = guarded
      setClosing({ id, title: doc?.title ?? 'this document' })
    } else {
      forceClose(id)
    }
  }

  // "Save" in the unsaved-close dialog: write the file, then close. No empty-toast (closing an
  // empty doc shouldn't nag).
  const saveAndClose = () => {
    if (!closing) return
    const id = closing.id
    // A save may be async (native write / file picker) — wait before closing so we never close
    // mid-write, and DON'T close if the user cancelled a Save-As (that would lose the edits).
    const doc = docs.find((d) => d.id === id)
    const isEmptySeq = doc?.kind === 'sequence' && !liveSeq(id)?.sequence
    void saveSettled(id, { warnEmpty: false }).then((ok) => {
      setClosing(null)
      if (ok || isEmptySeq) {
        // a save that succeeded has marked the window clean with what it wrote (saveSettled); an empty sequence had nothing to write
        if (!ok) markClean(id)
        forceClose(id)
      }
    })
  }

  // Drag-drop to OPEN files → each dropped file opens in its own new window. We own
  // the whole file-drag lifecycle in the CAPTURE phase so OVE's per-editor dropzone
  // never activates (its stuck-overlay bug, author 2026-07-12); non-file drags pass
  // through untouched. Ported from the pre-MDI EditorShell, where this regressed.
  useEffect(() => {
    const el = canvasRef.current
    if (!el) return
    // A window may handle files itself (the alignment window takes reads, issue #113). Capturing
    // the event here would make that impossible, so a claimed drop is left alone entirely — not
    // preventDefault'ed either, or the inner handler would get an event the browser has already
    // been told to ignore.
    const suppress = (e: DragEvent) => {
      if (!isFileDrag(e) || claimsFileDrop(e.target)) return
      e.preventDefault()
      e.stopPropagation()
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'
    }
    const onDrop = (e: DragEvent) => {
      if (!isFileDrag(e) || claimsFileDrop(e.target)) return
      e.preventDefault()
      e.stopPropagation()
      const files = e.dataTransfer?.files
      if (!files) return
      for (const f of Array.from(files)) {
        // Issue #218: dropping a folder directly onto the window adds it as a plasmid folder
        // immediately, without waiting for Windows' native folder picker.
        const folderPath = droppedFolderPathOf(f)
        if (folderPath) {
          void addFolderPathToSet(folderPath).then(({ added, folder }) => {
            if (added) window.toastr?.success(`Added plasmid folder "${folder.name}".`, 'Folder added')
            else window.toastr?.info(`Folder "${folder.name}" is already in the list.`, 'Folder already added')
          })
          continue
        }
        openAnyFile(f)
      }
    }
    el.addEventListener('dragenter', suppress, true)
    el.addEventListener('dragover', suppress, true)
    el.addEventListener('dragleave', suppress, true)
    el.addEventListener('drop', onDrop, true)
    return () => {
      el.removeEventListener('dragenter', suppress, true)
      el.removeEventListener('dragover', suppress, true)
      el.removeEventListener('dragleave', suppress, true)
      el.removeEventListener('drop', onDrop, true)
    }
    // Mount-scoped listeners: openAnyFile only reads refs and state setters, so the closure
    // captured here stays correct for the workspace's whole life.
  }, [])

  // The bar's registry and context, built HERE because two consumers read them: the top bar (and
  // its Tools menu and help) and the start screen's module list. One list, one context.
  // UI prototype N1: the construct the bar's modules act on, also while a module window is in front (constructForModules.ts).
  const constructId = constructForModules(focusedId, docs, toolStartedOn.current, lastConstructRef.current)
  const constructInFront = focusedKind === 'sequence'
  // Save is greyed out, with the reason, while the window in front holds nothing a file could keep (an assembly without parts): a disabled control says why (the project rules, issue #197)
  const saveBlockedReason = focusedId && focusedKind && isToolDocumentKind(focusedKind) ? (toolDocumentOf(toolPayloads.current[focusedId])?.emptyReason() ?? null) : null
  const barCtx: BarItemCtx = {
    focusedId,
    focusedKind,
    focusedTitle: focusedDoc?.title ?? 'sequence',
    constructId,
    // A dialog or popup of the construct window needs that window in front: raise it first, then act once the focus has landed.
    withConstruct: (fn) => {
      if (constructInFront || !constructId) return fn()
      focus(constructId)
      window.setTimeout(fn, 0)
    },
    // N6: the Tools row "Open a construct" does what the Ctrl paths do: the bar's field, else the file picker.
    openConstruct: () => {
      if (!focusQuickOpen()) openPicker()
    },
    // A module window opens on top in any case, so the construct is passed by id rather than raised.
    runTool: (t) => void (constructInFront || !constructId || t.needsDoc === false ? runTool(t) : runTool(t, { id: constructId })),
    // The Enzymes dialog and Annotate primers act on the FOCUSED construct: raise it in the same update, the dialog renders for it.
    openEnzymes: () => {
      if (!constructInFront && constructId) focus(constructId)
      setEnzymesOpen(true)
    },
    openAnnotatePrimers: () => {
      if (!constructInFront && constructId) focus(constructId)
      setAnnotateOpen(true)
    },
    newDesign,
    queueItem: (item) => {
      setQueuedItem(item)
      // With the start page on screen its own line says what happens next; otherwise the top-bar
      // field takes the caret and a toast says it.
      if (docsRef.current.length > 0) {
        if (!focusQuickOpen()) openPicker()
        window.toastr?.info(`${item.label} starts once a construct is opened.`, item.label)
      }
    },
    hasSelection: barHasSelection,
    hasBaseSelection: barHasSelection || !!focusedAlignSelection,
    blastSelection: () => {
      if (focusedAlignSelection) blastQueryAtNcbi(focusedAlignSelection.query, focusedAlignSelection.bases, focusedAlignSelection.title, 'The selection')
      else if (focusedId) void blastSelectionAtNcbi(focusedId, focusedDoc?.title || 'sequence')
    },
  }
  barCtxRef.current = barCtx

  return (
    <QuickOpenProvider onOpen={(file, opts) => openFileAtRange(file, opts)}>
    <div className="bp3-dark app-dark" style={{ display: 'flex', flexDirection: 'column', height: '100vh' }}>
      {/* ONE shared top bar (SeqBuilder-style) — extracted into <TopBar> and rebuilt to a fixed
          height with a user-pinned tool zone. Spec: docs/plans/SeqEditor_TopBar-Redesign_Spec.md.
          Every control still acts on the FOCUSED window; TopBar wraps the pinned zone in its
          EditorNameContext. */}
      <TopBar
        {...barCtx}
        items={barItems}
        newSequence={newSequence}
        openPicker={openPicker}
        doSave={doSave}
        doSaveAs={doSaveAs}
        saveBlockedReason={saveBlockedReason}
        openAnyFile={openAnyFile}
        openFeedback={() => setFeedbackOpen(true)}
      />
      <input ref={fileInput} type="file" accept={OPEN_ACCEPT} multiple style={{ display: 'none' }} onChange={onPick} />

      {/* issue #55: open-constructs bar — one pill per window, the overview you lose once windows
          overlap or get minimized. Click brings one to the front (restoring it if minimized),
          double-click maximizes it straight away (NOT a toggle — the request is "maximize
          directly"). The focused pill is highlighted, minimized ones dimmed but still there,
          because the pill is how you get them back. The icon says what kind of window it is.
          Replaces the bare "N windows" counter, which said how many there were but not which,
          and could not get you to any of them. */}
      {docs.length > 0 && (
        <div className="app-window-bar">
          {docs.map((d) => (
            <button
              key={d.id}
              type="button"
              className={`app-window-pill ${DOC_KIND_ICON[d.kind] ?? DOC_KIND_ICON.tool}${focusedId === d.id ? ' is-active' : ''}${d.minimized ? ' is-min' : ''}`}
              title={`${d.title}${dirtyIds.has(d.id) ? ' (unsaved changes)' : ''}${d.minimized ? ' (minimized)' : ''}. Click to bring to the front, double-click to maximize, middle-click to close`}
              onClick={() => focus(d.id)}
              // Middle-click closes, as on a browser tab. Through requestClose: unsaved edits still ask first.
              // The press itself is swallowed so Windows does not start its autoscroll cursor.
              onMouseDown={(e) => {
                if (e.button === 1) e.preventDefault()
              }}
              onAuxClick={(e) => {
                if (e.button !== 1) return
                e.preventDefault()
                requestClose(d.id)
              }}
              onDoubleClick={() => {
                patch(d.id, { maximized: true })
                focus(d.id)
              }}
            >
              <span className="app-window-pill__name">{d.title}</span>
              {dirtyIds.has(d.id) && <span className="app-dirty-dot" aria-label="Unsaved changes">●</span>}
            </button>
          ))}
        </div>
      )}

      {/* FB-28: in-app feedback → GitHub issue (no external browser). */}
      <FeedbackDialog open={feedbackOpen} onClose={() => { setFeedbackOpen(false); setFeedbackDraft(null) }} construct={focusedDoc?.title} draft={feedbackDraft} />



      {/* Enzyme setup dialog — shared, acts on the focused SEQUENCE window (its provider). */}
      {focusedId && focusedKind === 'sequence' && (
        <EditorNameContext.Provider value={focusedId}>
          <EnzymePanel open={enzymesOpen} onClose={() => setEnzymesOpen(false)} title={focusedDoc?.title} />
          <AnnotatePrimersDialog open={annotateOpen} onClose={() => setAnnotateOpen(false)} />
        </EditorNameContext.Provider>
      )}

      {/* The tour layer and the welcome tour: mounted once, whatever is open (the welcome tour starts on the empty start screen). */}
      <TourHost />

      <div ref={canvasRef} style={{ flex: 1, minHeight: 0, position: 'relative', overflow: 'hidden', background: '#0e1116' }}>
        {docs.length === 0 && (
          <WorkspaceEmptyState
            items={barItems}
            ctx={barCtx}
            onOpenFile={openPicker}
            onNewSequence={newSequence}
            queued={queuedItem}
            onQueue={setQueuedItem}
            onClearQueue={() => setQueuedItem(null)}
          />
        )}
        {docs.map((d) => (
          <DocWindow
            key={d.id}
            title={d.title}
            geometry={d.geometry}
            z={d.z}
            focused={focusedId === d.id}
            minimized={d.minimized}
            maximized={d.maximized}
            onGeometry={(g) => patch(d.id, { geometry: g })}
            onFocus={() => focus(d.id)}
            onToggleMinimize={() => toggleMinimize(d.id)}
            onToggleMaximize={() => toggleMaximize(d.id)}
            onClose={() => requestClose(d.id)}
            hidden={pickingPrimer && hiddenWhilePicking(d.kind)}
            covered={coveredIds.has(d.id)}
            dirty={dirtyIds.has(d.id)}
          >
            {/* Which window an embedded Sequence View is mounted in: its editor name begins with this id (enzymes/embeddedViewHost.ts), so
                each tool window has its own view state, released when THIS window closes and not when the construct it came from does. */}
            <EmbeddedViewHostContext.Provider value={d.id}>
            <ErrorBoundary what={d.title || 'This window'}>
            {d.kind === 'design' ? (
              <TourScope toolId="designer">
              <DesignEditor
                initialDesign={designs.current[d.id]}
                onChange={(design) => {
                  designs.current[d.id] = design
                  if (design.title !== d.title) patch(d.id, { title: design.title })
                }}
                onExportGenbank={exportAndOpenDesign}
                startsInRename={() => designsToName.current.delete(d.id)}
                onUndoApi={(api) => registerDesignUndo(d.id, api)}
                onSaveApi={(api) => {
                  if (api) designSaveApi.current[d.id] = api
                  else delete designSaveApi.current[d.id]
                }}
              />
              </TourScope>
            ) : d.kind === 'sequence' ? (
              <EditorNameContext.Provider value={d.id}>
                <DocPane focused={focusedId === d.id} minimized={d.minimized} maximized={d.maximized} title={d.title} onSaved={() => markClean(d.id)} onSave={doSave} onSaveAs={doSaveAs} sourcePath={docSourcePath.current[d.id]} />
              </EditorNameContext.Provider>
            ) : d.kind === FASTQ_READS_KIND ? (
              // The reads of a FASTQ file: a window kind of its own, opened by a file and not by a tool.
              <FastqReadsView payload={toolPayloads.current[d.id] as FastqReadsPayload} api={toolResultApi} />
            ) : (
              // A TOOL result window — dispatched to its tool's renderer via the registry, wrapped
              // so the window grows to fit its content on open (FitToContent).
              <FitToContent onFit={(dw, dh) => fitToolWindow(d.id, dw, dh)}>
                {(() => {
                  const tool = toolByResultKind(d.kind)
                  // TourScope: a module that has a tour shows it by itself at its first opening (src/tour/); the wrapper has no box of its own
                  return tool ? (
                    <TourScope toolId={tool.id}>{tool.renderResult(toolPayloads.current[d.id], toolResultApi)}</TourScope>
                  ) : (
                    <div style={{ padding: 16, color: '#e8ecf2' }}>Unknown tool window.</div>
                  )
                })()}
              </FitToContent>
            )}
            </ErrorBoundary>
            </EmbeddedViewHostContext.Provider>
          </DocWindow>
        ))}
      </div>

      {/* "Pick from map" mode banner: the tool window is hidden, so this tells the user what to do. */}
      {pickingPrimer && (
        <div
          style={{
            position: 'fixed', top: 12, left: '50%', transform: 'translateX(-50%)', zIndex: 100000,
            background: 'rgba(127,178,229,0.95)', color: '#0d1014', padding: '8px 10px 8px 16px', borderRadius: 20,
            fontSize: 13, fontWeight: 600, boxShadow: '0 6px 20px rgba(0,0,0,0.5)',
            display: 'flex', alignItems: 'center', gap: 12,
          }}
        >
          <span>Click a primer on the map to add it · Esc to cancel</span>
          <button
            type="button"
            onClick={() => cancelPickPrimer()}
            style={{ border: 'none', background: 'rgba(13,16,20,0.85)', color: '#e8ecf2', borderRadius: 14, padding: '3px 12px', fontWeight: 600, cursor: 'pointer' }}
          >
            Done
          </button>
        </div>
      )}

      {/* Unsaved-close guard: Save writes then closes, Discard closes, Cancel keeps. */}
      <ConfirmDialog
        open={closing != null}
        title="Unsaved changes"
        message={
          <>
            <strong>{closing?.title}</strong> {closing && isNeverSaved(closing.id) ? 'has not been saved.' : 'has unsaved changes.'} Save before closing?
            {/* a never-saved product has no earlier state to list changes against (issue #167) */}
            {closing && !isNeverSaved(closing.id) && <ChangeList lines={describeChanges(baselineOf(closing.id) ?? null, snapshotFor(closing.id))} />}
          </>
        }
        actions={[
          { label: 'Save', intent: 'primary', autoFocus: true, onClick: saveAndClose },
          {
            label: 'Discard',
            intent: 'danger',
            onClick: () => {
              const id = closing?.id
              setClosing(null)
              if (id) forceClose(id)
            },
          },
          { label: 'Cancel', onClick: () => setClosing(null) },
        ]}
        onCancel={() => setClosing(null)}
      />
      {pendingDialog && (
        <div
          role="status"
          data-testid="pending-dialog-pill"
          style={{
            position: 'fixed',
            left: '50%',
            bottom: 20,
            transform: 'translateX(-50%)',
            zIndex: 100000,
            padding: '7px 14px',
            borderRadius: 999,
            background: '#1c2432',
            border: '1px solid #3c4d66',
            color: '#e5edf7',
            fontSize: 12.5,
            boxShadow: '0 8px 24px rgba(0,0,0,0.45)',
            pointerEvents: 'none',
          }}
        >
          {waitingDialogMessage(pendingDialog)}
        </div>
      )}
    </div>
    </QuickOpenProvider>
  )
}

// --- issue #55 window bar --------------------------------------------------------------------------
// Blueprint icon per document kind, so a pill says WHAT it is before you read the name. Tool
// windows share one icon (the registry can grow without touching this map). The pill's own look
// lives in index.css (.app-window-bar / .app-window-pill).
const DOC_KIND_ICON: Record<string, string> = {
  sequence: 'bp3-icon-document',
  design: 'bp3-icon-add-to-artifact',
  tool: 'bp3-icon-derive-column',
}

