// Multi-window (BL-01) — the editor pane inside one DocWindow: an OVE <Editor> scoped
// to this window's editor (via EditorNameContext), plus the custom maps (panelMap),
// the AT/GC status strip, and the shared hover tooltip. Mirrors EditorShell's <Editor>
// config but per-document. The shared top bar (Open/Save on the focused window) lives in
// Workspace; per-window editing uses OVE's own View/Tools menus + right-click + hotkeys.
import { useEffect, useMemo, useRef, useState } from 'react'
import { NO_ANNOTATION_LIMITS } from '../editor/noAnnotationLimits'
import { Editor } from '@teselagen/ove'
import { getSeqData, getSlice } from '../ove/selectors'
import { useEnzymeUniverse } from '../enzymes/useEnzymeUniverse'
import { useEditorName } from '../editor/editorNameContext'
import { focusedToolList, menuFilter, OPEN_FIND_EVENT } from '../editor/toolbar'
import FindPopup from '../editor/FindPopup'
import WindowTabRowActions from './WindowTabRowActions'
import { useQuickOpenApi } from './QuickOpen'
import { folderKey } from '../io/useFolderSet'
import { listFolderFiles, nativeFolderRef } from '../io/quickOpen'
import { dismissFolderOffer, folderToOffer, readDismissedFolders } from './singleFileFolderOffer'
import store from '../ove/store'
import { useOveSelector } from '../ove/useOveSelector'
import { applyFilter, readFilter } from '../enzymes/enzymeFilterController'
import { lastChosenSelection } from '../enzymes/enzymeSelectionStore'
import { isEditableTarget } from '../util/dom'
import { useCaptureKeydown } from '../util/useCaptureKeydown'
import { customPanelMap } from '../map/panelMap'
import { pickPrimerFromOveAnnotation, primerFromOveAnnotation } from '../map/primerPickMode'
import { PCR_PRIMERS_FOR_REGION_EVENT, PCR_PRIMERS_MENU_LABEL, PCR_WITH_PRIMER_EVENT, RANGE_TOOL_MENU_ITEMS, RUN_TOOL_ON_RANGE_EVENT } from './topBarEvents'
import { setMapSelection } from '../map/selection'
import { addRangeToAssembly, addRangeToBlock, replacePartMenuItems, replaceRangeInAssembly } from '../tools/cloning/addToAssembly'
import { addToMenuItems } from '../designer/designBlockMenu'
import { REMOVE_SITE_MENU_LABEL, SILENT_MUTATIONS_TOOL_ID, siteRemovalTarget, type RightClickedCutsite } from '../tools/silent/cutSiteQuickPath'
import { frameFeaturesOf } from '../util/readingFrame'
import { createPrimerFromSelection, renamePrimer } from '../editor/primerActions'
import { openAnnotationEditor } from '../editor/openAnnotationEditor'
import { reverseComplementSelectionEdit, selectAll } from '../editor/editActions'
import { removeAnnotationById, clearSelectedAnnotations, type SeqBucket } from '../editor/annotationEdits'
import { menuCmd, menuText } from '../editor/oveMenu'
import { saveGenbank, saveAsGenbank } from '../io/saveGenbank'
import { blastSelectionAtNcbi, blastRangeAtNcbi } from '../io/blastAtNcbi'
import { applyAppearanceScheme } from '../editor/appearance'
import type { ExportableSequence } from '../io/exportSequence'
import SelectionStatusBar from '../seqview/SelectionStatusBar'
import SelectionDragTooltip from '../map/SelectionDragTooltip'
import { installReadingAnchor, type ReadingAnchor } from '../seqview/scrollAnchor'
import SequenceMapTooltip from '../seqview/SequenceMapTooltip'
import EnzymesInSelectionDialog from '../enzymes/EnzymesInSelectionDialog'
import { OPEN_ENZYMES_EVENT, OPEN_ENZYMES_HERE_EVENT } from '../enzymes/enzymeEvents'
import { useConfirm, type ConfirmFn } from './confirmService'
import { usePrompt } from './promptService'
import { withoutNativeNewPrimer } from '../editor/nativeCreateMenu'
import { aminoAcidNumbersShown, setAminoAcidNumbers } from '../seqview/oveTranslation'

const liveSeq = getSeqData

/**
 * The tabs OVE's Properties panel shows, in order.
 *
 * 'general' leads on purpose: it holds the circular/linear switch for the DOCUMENT, which is the
 * root issues #74 and #66 both traced back to (a plasmid whose file says `linear`). Everything else
 * in the app could only work around that per tool.
 *
 * 'genbank' shows the record as it will be written — worth having in a program whose release gate
 * is a lossless round-trip.
 *
 * NOTE on 'primers': its rows are useful (name, bases, size, strand). The tab USED to carry a
 * "Simulate PCR" button opening OVE's own PCR tool -- a second answer to a question src/tools/pcr
 * already answers against the user's reference implementation. It was cut from the bundle by patch
 * on 2026-07-27 ("i would deactivate it anyway, we have a better script"), so there is nothing left
 * to re-point; verified against the installed 0.8.42 bundle on 2026-08-26. Kept as a note because
 * the previous wording read as a live duplicate and was reported as one by the modularity audit.
 */
const PROPERTIES_TABS = ['general', 'features', 'primers', 'orfs', 'genbank']

type MenuItem = { text?: string; cmd?: string; onClick?: (...args: unknown[]) => void; submenu?: unknown[] }

// BL-24: OVE's native reverse-complement-of-a-selection (cmd `reverseComplementSelection`)
// silently DROPS features that cross the selected region's boundary (violates a project
// rule). Detect it — as OVE's bare command string or as a resolved menu object — so
// we can strip it from the selection right-click menu and offer the feature-preserving
// replacement (reverseComplementSelectionEdit) instead.
function isNativeRevcompSelection(item: unknown): boolean {
  if (menuCmd(item) === 'reverseComplementSelection') return true
  const t = menuText(item)
  return typeof t === 'string' && /^reverse complement selection$/i.test(t)
}

// OVE's "Remove Duplicates" (features / parts / primers) dedupes by NAME, and in this lab distinct
// annotations share names, so it deletes real ones. It was taken out of OVE's Tools
// menu on 2026-07-14, but the annotation right-click menus carry it too — the feature menu inside a
// submenu (UX review 09.10.2026).
function isNativeRemoveDuplicates(item: unknown): boolean {
  const c = menuCmd(item)
  if (typeof c === 'string' && c.startsWith('showRemoveDuplicatesDialog')) return true
  const t = menuText(item)
  return typeof t === 'string' && /^remove duplicates?/i.test(t)
}

// What every annotation right-click menu must not offer, removed at any depth: the lossy native
// reverse complement (BL-24), "Remove Duplicates", and OVE's own Create > New Primer (27.09.). The
// selection menu applied this; the feature, primer and part menus did not (UX review 09.10.2026).
function withoutUnsafeNativeItems(items: unknown[]): unknown[] {
  const kept = items
    .filter((it) => !isNativeRevcompSelection(it) && !isNativeRemoveDuplicates(it))
    .map((it) => {
      const sub = (it as MenuItem | null)?.submenu
      return Array.isArray(sub) ? { ...(it as MenuItem), submenu: withoutUnsafeNativeItems(sub) } : it
    })
  const ev = (items as unknown as { _event?: unknown })._event
  if (ev !== undefined) (kept as unknown as { _event?: unknown })._event = ev
  return withoutNativeNewPrimer(kept)
}


// Wrap the "Delete …" item in an OVE feature/primer/part right-click menu so it FIRST
// asks for confirmation (author 2026-07-14: no irreversible delete without an "Are you
// sure?"). OVE builds that item from a command (no plain onClick), so we can't just
// wrap it — we REPLACE it with our own onClick: on confirm, delete the right-clicked
// annotation ourselves via updateEditor. `doDelete` is bound to the specific annotation
// by the caller (from the right-click opts). Recurses into submenus.
function guardDeletes(
  items: unknown[],
  confirm: ConfirmFn,
  kind: string,
  doDelete: () => void,
  name?: string,
): unknown[] {
  // issue #65: name the element in the confirmation ("This removes the feature \"CDS xyz\".") so the
  // user knows exactly what they're deleting — mirrors the keyboard-Delete confirm.
  const named = name ? `${kind} "${name}"` : kind
  const confirmThenDelete = () => {
    void confirm({
      title: `Delete ${kind}?`,
      message: `This removes the ${named}.`,
      confirmLabel: 'Delete',
      danger: true,
    }).then((ok) => {
      if (ok) doDelete()
    })
  }
  return items.map((raw) => {
    // OVE menu items are COMMAND-NAME STRINGS (e.g. 'deleteFeature', 'deletePrimer').
    // Replace the delete command with our own confirm-first item.
    if (typeof raw === 'string' && /^delete/i.test(raw)) {
      return { text: `Delete ${named}`, onClick: confirmThenDelete }
    }
    if (!raw || typeof raw !== 'object') return raw
    const item = raw as MenuItem
    if (Array.isArray(item.submenu)) {
      return { ...item, submenu: guardDeletes(item.submenu, confirm, kind, doDelete, name) }
    }
    // Object items whose text/cmd is a delete (defensive; strings are the real path).
    const label = item.text ?? item.cmd
    if (typeof label === 'string' && /delete/i.test(label)) {
      const { cmd: _cmd, ...rest } = item
      void _cmd
      return { ...rest, text: `Delete ${named}`, onClick: confirmThenDelete }
    }
    return item
  })
}

export default function DocPane({
  focused = false,
  minimized = false,
  maximized = false,
  title = 'sequence',
  onSaved,
  onSave,
  onSaveAs,
  sourcePath,
}: {
  focused?: boolean
  /** The absolute path the construct was opened from, if any (UI prototype e: its folder may be offered as a plasmid folder). */
  sourcePath?: string
  /** The window's title (the construct's filename) — used to label outgoing work, e.g. the NCBI
   *  BLAST job so its results page says which construct and range it came from (issue #53). */
  title?: string
  // The window's minimize/maximize state — the only two transitions that re-wrap the sequence and
  // therefore need the scroll position restored (user 2026-07-23: NOT on every free resize).
  minimized?: boolean
  maximized?: boolean
  onSaved?: () => void
  // issue #33: OVE's Ctrl+S / Save-As route UP to the Workspace so save uses the remembered target
  // (one-click, no picker) and Save-As can rename the window. Fall back to a local export.
  onSave?: () => void
  onSaveAs?: () => void
}) {
  const editorName = useEditorName()
  const confirm = useConfirm()
  const promptText = usePrompt()
  // UI prototype F2: the window's enzyme set is empty, so no cut site is drawn (the same reading as the hint in the display options).
  const noEnzymes = useOveSelector(() => readFilter(store, editorName).length === 0)
  // D1: the set chosen last for any construct, offered (never applied) while this window has none; read again when the window comes to front.
  const lastSet = useMemo(() => (noEnzymes ? lastChosenSelection() : null), [noEnzymes, focused])
  // UI prototype e: a single file opened from a folder that is not a plasmid folder yet offers exactly that folder (singleFileFolderOffer.ts).
  const qo = useQuickOpenApi()
  const [offerTick, setOfferTick] = useState(0)
  const folderPaths = (qo?.folders ?? []).map(folderKey)
  const folderPathsKey = folderPaths.join('\u0000')
  const offer = useMemo(
    () => (qo?.supported && qo.restored ? folderToOffer(sourcePath, folderPaths, readDismissedFolders()) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [qo?.supported, qo?.restored, sourcePath, folderPathsKey, offerTick],
  )
  const [offerCount, setOfferCount] = useState<{ dir: string; n: number } | null>(null)
  useEffect(() => {
    if (!offer) return
    let live = true
    void listFolderFiles(nativeFolderRef(offer.dir)).then((s) => { if (live) setOfferCount({ dir: offer.dir, n: s.files.length }) }, () => undefined)
    return () => {
      live = false
    }
  }, [offer?.dir])

  // issue #34/issue #64: create a primer, then open OVE's OWN annotation dialog on it — the same popup a
  // double-click on an existing primer gives (strand, range, GC content, 3' stability), with the
  // default name preselected so the real name is just typed. Shared by the Forward / Reverse
  // selection-menu items. Falls back to the plain rename prompt when that dialog can't be reached
  // (the Sequence Map isn't rendered, so the annotation has no OVE node to double-click).
  const createPrimerThenRename = async (start: number, end: number, forward: boolean) => {
    const created = createPrimerFromSelection(start, end, forward, editorName)
    if (!created) return
    if (await openAnnotationEditor(created.id, editorName)) return
    const name = await promptText({
      title: 'Name primer',
      initialValue: created.name,
      confirmLabel: 'Rename',
      placeholder: 'Primer name',
    })
    if (name != null) renamePrimer(created.id, name, editorName)
  }
  // issue #53 (extended 2026-07-25, user: "everything selectable should be blastable, features too"):
  // the same BLAST action the selection menu offers, for an ANNOTATION's own range. Prepended to
  // the feature / primer / part menus so it sits above OVE's own items.
  const withBlastItem = (items: unknown[], opts: { annotation?: { name?: string; start?: number; end?: number } }, kind: string) => {
    const a = opts?.annotation
    if (!a || a.start == null || a.start < 0 || a.end == null || a.end < 0) return items
    const { start, end } = a
    const label = a.name || kind
    return [{ text: 'BLAST at NCBI', onClick: () => void blastRangeAtNcbi(editorName, start, end, label, title) }, '--', ...items]
  }
  // A primer's menu (either bucket) opens the PCR specificity check with this primer already in the
  // reaction (2026-10-11: it saves a few clicks). A non-primer feature gets
  // nothing; the item would have no primer to hand over.
  const withPcrItem = (items: unknown[], opts: { annotation?: { id?: string; type?: string; name?: string; start?: number; end?: number } }) => {
    const primer = primerFromOveAnnotation(opts?.annotation, editorName)
    if (!primer) return items
    const open = () => window.dispatchEvent(new CustomEvent(PCR_WITH_PRIMER_EVENT, { detail: { editorName, primer } }))
    return [{ text: 'PCR specificity check with this primer', onClick: open }, ...items]
  }

  // "PCR primers for this region": the range to be amplified goes to the Workspace, which runs the module on this window (PCR_PRIMERS_FOR_REGION_EVENT).
  const findPrimersFor = (region: { start: number; end: number }) =>
    window.dispatchEvent(new CustomEvent(PCR_PRIMERS_FOR_REGION_EVENT, { detail: { editorName, region } }))
  const withRegionPrimersItem = (items: unknown[], opts: { annotation?: { start?: number; end?: number } }) => {
    const a = opts?.annotation
    if (!a || a.start == null || a.end == null || a.start < 0) return items
    const { start, end } = a
    return [{ text: PCR_PRIMERS_MENU_LABEL, onClick: () => findPrimersFor({ start, end }) }, ...items]
  }
  // Codon optimization and Silent mutations on a range (UI prototype P10): the range is selected first (the one write path, map/selection.ts), and the Workspace runs the tool on the window it is selected in.
  const runToolOn = (toolId: string, range: { start: number; end: number }) => {
    setMapSelection(range.start, range.end, editorName)
    window.dispatchEvent(new CustomEvent(RUN_TOOL_ON_RANGE_EVENT, { detail: { editorName, toolId } }))
  }
  const rangeToolItems = (range: { start: number; end: number }) => RANGE_TOOL_MENU_ITEMS.map((m) => ({ text: m.text, onClick: () => runToolOn(m.toolId, range) }))
  const withRangeToolItems = (items: unknown[], opts: { annotation?: { start?: number; end?: number } }) => {
    const a = opts?.annotation
    if (!a || a.start == null || a.end == null || a.start < 0) return items
    return [...rangeToolItems({ start: a.start, end: a.end }), ...items]
  }
  // The right-click menu of a CUT SITE (OVE's own has the one entry "View Cut Site Properties"): where the whole recognition site lies in a coding region, an entry that removes it by a silent mutation, the quick path to
  // Silent mutations with that site chosen (tools/silent/cutSiteQuickPath.ts). The recognition site is selected first (the one write path, map/selection.ts) and the Workspace starts the tool with the enzyme as its seed.
  const withSilentSiteItem = (items: unknown[], opts: { annotation?: RightClickedCutsite }) => {
    const sd = getSeqData(editorName)
    const target = siteRemovalTarget(frameFeaturesOf(sd?.features as Record<string, unknown> | undefined), opts?.annotation, sd?.sequence?.length ?? 0)
    if (!target) return items
    const { range, seed } = target
    const run = () => {
      setMapSelection(range.start, range.end, editorName)
      window.dispatchEvent(new CustomEvent(RUN_TOOL_ON_RANGE_EVENT, { detail: { editorName, toolId: SILENT_MUTATIONS_TOOL_ID, seed } }))
    }
    return [{ text: REMOVE_SITE_MENU_LABEL, onClick: run }, ...items]
  }

  // "Add to Custom cloning": a feature, primer or part is taken as its own range, named as it is on the map. Beside it "Add to Designer block" offers the blocks of the open
  // Designer windows (issue #219); the entry itself says where the range goes while a block waits for a sequence. Built when the menu opens, so it is current.
  const addToItems = (range: { start: number; end: number; name?: string }) => [
    ...addToMenuItems(
      (memberId) => void addRangeToAssembly(editorName, title, range, memberId),
      (designKey, blockId) => void addRangeToBlock(editorName, title, range, designKey, blockId),
    ),
    ...replacePartMenuItems((partId, memberId) => void replaceRangeInAssembly(editorName, title, range, partId, memberId)),
  ]
  const withAssemblyItem = (items: unknown[], opts: { annotation?: { name?: string; start?: number; end?: number } }) => {
    const a = opts?.annotation
    if (!a || a.start == null || a.end == null || a.start < 0) return items
    const { start, end, name } = a
    return [...addToItems({ start, end, name }), ...items]
  }

  const rootRef = useRef<HTMLDivElement>(null)
  const [findOpen, setFindOpen] = useState(false)
  const [findReset, setFindReset] = useState(0)
  // issue #47: the range whose in-selection enzyme cuts are shown (null = dialog closed).
  const [enzymesRange, setEnzymesRange] = useState<{ start: number; end: number } | null>(null)

  // FB-6d: feed OVE the enzymes as a controlled prop so newly-added ones show their cut sites
  // immediately (OVE's localStorage-memoised selector doesn't recompute mid-session on its own).
  // The WHOLE universe, not just the user's hand-built enzymes, re-passed as a fresh reference when
  // the custom-enzyme store changes so OVE's getAdditionalEnzymesSelector recomputes. It used to
  // pass getCustomEnzymes() alone, which left OVE's Sequence Map computing cut sites from its own
  // 267 defaults while our maps used 353 — the 86 lab-kit enzymes were drawn in the circular/linear
  // maps and invisible in the Sequence Map. Measured: with EcoRI + AgeI selected, the circular map
  // drew both, the Sequence Map only EcoRI.
  //
  // The state and the subscription live in the hook since issue #119, because the preview editor
  // needs the identical set and had grown its own, smaller answer.
  const additionalEnzymes = useEnzymeUniverse()

  // FB-17: the keyboard Delete/Backspace key deletes the SELECTED feature/primer with no
  // warning (OVE's native behaviour), while right-click → Delete is guarded by a confirm.
  // Minimize→restore and maximize→restore re-wrap the sequence to a new width, so the same scroll
  // offset lands on a different base and the place you were reading (or the search hit you jumped
  // to) ends up off-screen. Restore the reading position on exactly those two transitions — NOT on
  // every free resize (user 2026-07-23: the continuous "keep it centred" felt busy).
  // The anchor remembers the centred base invisibly (scroll listener); restore() fires only here.
  const anchorRef = useRef<ReadingAnchor | null>(null)
  useEffect(() => {
    const root = rootRef.current
    if (!root) return
    const ctl = installReadingAnchor(editorName, root)
    anchorRef.current = ctl
    return () => {
      ctl.dispose()
      anchorRef.current = null
    }
  }, [editorName])
  const firstToggle = useRef(true)
  useEffect(() => {
    if (firstToggle.current) {
      firstToggle.current = false // the initial mount is not a toggle — nothing to restore yet
      return
    }
    anchorRef.current?.restore()
  }, [minimized, maximized])

  // Intercept the keystroke at window-capture (before OVE's hotkey handler) when an
  // annotation is selected in THIS editor, and route it through the same confirm-then-delete
  // path (which is undoable via FB-1). A keystroke with no annotation selected falls through
  // to OVE untouched (normal base editing).
  useCaptureKeydown((e) => {
    if (e.key !== 'Delete' && e.key !== 'Backspace') return
    const root = rootRef.current
    if (!root || !(e.target instanceof Node) || !root.contains(e.target)) return
    if (isEditableTarget(e.target)) return
    const slice = getSlice(editorName) as {
      selectedAnnotations?: { idMap?: Record<string, { id: string; name?: string; annotationTypePlural?: string }>; idStack?: string[] }
      sequenceData?: Record<string, Record<string, unknown> | undefined>
      selectionLayer?: { start: number; end: number }
      caretPosition?: number
    }
    const sel = slice.selectedAnnotations
    const idMap = sel?.idMap ?? {}
    const bucketOf = (id: string): SeqBucket => (idMap[id]?.annotationTypePlural as SeqBucket) ?? 'features'
    // issue #26: only consider annotations that STILL exist. A just-deleted feature can linger in the
    // stale `selectedAnnotations`, which made a second Delete re-offer the already-deleted one.
    const sd = slice.sequenceData
    const ids = (sel?.idStack ?? []).filter((id) => !!sd?.[bucketOf(id)]?.[id])
    // issue #26 (corrected): a whole FEATURE is deleted ONLY when the feature was CLICKED — which OVE
    // marks by setting the base selection to exactly that feature's [start,end]. If instead the
    // user drag-selected a base RANGE (that merely overlaps or sits inside features), Delete must
    // remove the SEQUENCE (OVE natively shortens/splits the features), never prompt to delete a
    // feature. So: feature-delete only when there's no base range, or the range == a selected
    // feature's bounds; otherwise fall through to OVE's base delete.
    // issue #90 (the reproducible sighting of the long-intermittent #77): a CARET means the user is
    // typing in the SEQUENCE, so the keystroke belongs to the bases even though an annotation is
    // still flagged as selected. Clicking into the bases moves the caret and collapses
    // selectionLayer to -1..-1, but OVE does NOT clear `selectedAnnotations` — measured live
    // (dev/harness/delete-guard-caret.cjs): caretPosition 1, selectionLayer -1..-1, idStack ['g1'].
    // Caret and range are exclusive (clicking an annotation always sets a range and caret -1), so a
    // caret >= 0 alongside a selected annotation is ALWAYS the stale case, never a real intent.
    const range = slice.selectionLayer
    const hasCaret = (slice.caretPosition ?? -1) >= 0
    const hasRange = !!range && range.start >= 0 && range.end >= 0
    const matchesFeature =
      hasRange &&
      ids.some((id) => {
        const a = sd?.[bucketOf(id)]?.[id] as { start?: number; end?: number } | undefined
        return !!a && a.start === range!.start && a.end === range!.end
      })
    const featureIntent = ids.length > 0 && !hasCaret && (!hasRange || matchesFeature)
    if (!featureIntent) {
      // Base-range delete (or nothing selected): clear any lingering annotation selection so
      // OVE's native Delete removes the BASES (not a feature), then let the keystroke fall
      // through to OVE untouched.
      if (ids.length > 0) clearSelectedAnnotations(editorName)
      return
    }
    // Whole feature(s) selected via click → block OVE's silent delete, then confirm first.
    e.preventDefault()
    e.stopImmediatePropagation()
    const first = idMap[ids[0]]
    const kind = first?.annotationTypePlural === 'primers' ? 'primer' : first?.annotationTypePlural === 'parts' ? 'part' : 'feature'
    const label = ids.length > 1 ? `${ids.length} ${kind}s` : `the ${kind}${first?.name ? ` "${first.name}"` : ''}`
    void confirm({ title: `Delete ${kind}${ids.length > 1 ? 's' : ''}?`, message: `This removes ${label}.`, confirmLabel: 'Delete', danger: true }).then((ok) => {
      if (!ok) return
      for (const id of ids) removeAnnotationById(editorName, bucketOf(id), id)
      clearSelectedAnnotations(editorName) // issue #26: don't leave the deleted ids selected
    })
  })

  // FB-29: Ctrl/Cmd+F opens our own <FindPopup> (OVE's toolbar find bar is gone). Intercept
  // at window-capture — BEFORE OVE's blueprint useHotkeys (React onKeyDown, bubble) and its
  // Combokeys node listener — so OVE never toggles its (now bar-less) find state. Only the
  // FOCUSED window reacts (each window mounts its own listener); Edit → Find fires the same
  // open via OPEN_FIND_EVENT, dispatched from the focused window's menu.
  useCaptureKeydown((e) => {
    if ((e.key === 'f' || e.key === 'F') && (e.ctrlKey || e.metaKey) && !e.altKey) {
      if (!focused) return
      e.preventDefault()
      e.stopImmediatePropagation()
      // a second Ctrl+F starts a new search (issue #158)
      if (findOpen) setFindReset((n) => n + 1)
      else setFindOpen(true)
    }
  })
  useEffect(() => {
    const onOpenFind = () => {
      if (focused) setFindOpen(true)
    }
    window.addEventListener(OPEN_FIND_EVENT, onOpenFind)
    return () => {
      window.removeEventListener(OPEN_FIND_EVENT, onOpenFind)
    }
  }, [focused])

  // issue #118 — "Enzymes cutting here" opened from the module bar/menu instead of the right-click
  // menu. Same dialog, same state: the range is the window's CURRENT selection, so there is one
  // definition of "here" whichever way it was reached. Only the focused pane answers.
  useEffect(() => {
    const onOpenEnzymesHere = () => {
      if (!focused) return
      const slice = getSlice(editorName) as { selectionLayer?: { start: number; end: number } } | undefined
      const sel = slice?.selectionLayer
      // The condition the message names is the one that is tested: a range, not a
      // caret. OVE holds -1/-1 for "no range", and start > end is a valid origin-spanning selection.
      if (!sel || sel.start < 0 || sel.end < 0) {
        window.toastr?.warning(
          'Select a region first.',
          'Nothing selected',
        )
        return
      }
      setEnzymesRange({ start: sel.start, end: sel.end })
    }
    window.addEventListener(OPEN_ENZYMES_HERE_EVENT, onOpenEnzymesHere)
    return () => {
      window.removeEventListener(OPEN_ENZYMES_HERE_EVENT, onOpenEnzymesHere)
    }
  }, [focused, editorName])

  // issue #39: the map-selector tab strip (Sequence/Circular/Linear) appears to "vanish" after Ctrl+C/X/V.
  // Proven via the dev watchdog (elementFromPoint + rect + ancestor chain): it does NOT unmount and
  // does NOT collapse — OVE's triggerClipboardCommand (focus hidden `input.clipboard` → refocus the
  // interaction wrapper) makes the browser SCROLL the map panel's scroll-container down by the tab
  // strip's height (~34px) a beat (~200ms) AFTER the op, so the strip (a normal header row at the top
  // of that container) scrolls up out of the clipped pane and hides behind the row above it. It's
  // still in the DOM (rectTop 79→45, occludedBy a SPAN). Earlier reassert-panelsShown / 1px-nudge /
  // editor-remount all failed because none of them was a render/mount problem. Real fix: after a
  // clipboard op, keep the tab strip's scroll parent pinned to the top over a short window (the
  // unwanted scroll fires late, hence the rAF loop rather than a single reset).
  // issue #57 UPDATE: the DURABLE root fix now lives in CSS — `.veEditor .reflex-layout > .reflex-element
  // { overflow: clip }` removes the scrollport entirely, so NO action (not just Ctrl+C) can scroll
  // the strip out. This keydown pin is kept as a one-release belt-and-suspenders (a no-op once the
  // box can't scroll); it can be deleted once the CSS fix is verified live.
  const pinTabStripScroll = () => {
    const strip = rootRef.current?.querySelector('.ve-draggable-tabs')
    if (!strip) return
    let el = strip.parentElement as HTMLElement | null
    while (el && el !== rootRef.current) {
      if (el.scrollTop !== 0) el.scrollTop = 0
      el = el.parentElement as HTMLElement | null
    }
  }
  useCaptureKeydown((e) => {
    if (!focused) return
    const k = e.key.toLowerCase()
    if ((k === 'c' || k === 'x' || k === 'v') && (e.ctrlKey || e.metaKey) && !e.altKey) {
      if (e.target instanceof Node && isEditableTarget(e.target)) return
      const t0 = performance.now()
      const tick = () => {
        pinTabStripScroll()
        if (performance.now() - t0 < 1200) requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
    }
  })

  // issue #23: Ctrl/Cmd+A should select-all in the FOCUSED window only. OVE's native select-all
  // hotkey fires for every mounted editor in the shared store, so with two windows open it
  // marked the sequence in BOTH. Intercept at capture, scope select-all to the focused editor,
  // and stop OVE's handlers. Typing in an input keeps the normal "select all text" (skip when
  // the target is editable).
  useCaptureKeydown((e) => {
    if ((e.key === 'a' || e.key === 'A') && (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey) {
      if (!focused) return
      if (e.target instanceof Node && isEditableTarget(e.target)) return
      e.preventDefault()
      e.stopImmediatePropagation()
      // selectAll routes through the single selection writer, which also focuses the editor —
      // without that, OVE's element-scoped typing binding never fires and the marked sequence
      // can't be typed over (the reported Ctrl+A bug; see map/selection.ts, a project rule).
      selectAll(editorName)
    }
  })

  const save = (fn: (seq: ExportableSequence) => unknown) => {
    const seq = liveSeq(editorName)
    if (!seq?.sequence) {
      window.toastr?.warning('The sequence is empty.', 'Nothing to save')
      return
    }
    void fn(seq)
    onSaved?.()
  }
  return (
    <div ref={rootRef} style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      <div style={{ flex: 1, minHeight: 0, position: 'relative' }}>
        <Editor
          editorName={editorName}
          additionalEnzymes={additionalEnzymes}
          // issue #147 — no cap on how many annotations / cut sites the Sequence Map draws.
          maxAnnotationsToDisplay={NO_ANNOTATION_LIMITS}
          // issue #88 — the three orientation states (one arrowhead / two / none). OVE supports
          // them NATIVELY behind this flag and we had simply never set it: it reads
          // `notes.direction` (the INSDC LEFT/RIGHT/BOTH vocabulary) into `arrowheadType`, draws
          // the glyph accordingly, writes it back on export, AND replaces the forward/reverse
          // checkbox in its own annotation dialog with a four-way choice. Checked before building
          // a patch — the custom maps needed new geometry, this needed one prop.
          allowMultipleFeatureDirections
          // issue #31/issue #32 (window-separation): OVE registers its command hotkeys (Ctrl+K new-feature,
          // Ctrl+A, Ctrl+F/G, Ctrl+Z, …) GLOBALLY on `document`, one handler per mounted editor,
          // so a keystroke fired in EVERY window's editor — background windows acted on their own
          // doc (wrong caret/selection). Our patch-package edit gates OVE's CommandHotkeyHandler on
          // this prop; only the FOCUSED window mounts it, so only it responds to those hotkeys.
          disableEditorHotkeys={!focused}
          // issue #28: OVE's native menu bar (only "Edit" remained) is REMOVED entirely — it was
          // redundant and took chrome space. Its still-wanted operations are reachable
          // elsewhere: Find via Ctrl+F (DocPane capture), revcomp/create-primer via the
          // selection right-click. menuFilter is kept wired for if the bar is ever reinstated.
          showMenuBar={false}
          ToolBarProps={{ toolList: focusedToolList }}
          menuFilter={menuFilter}
          // "Pick a primer from the map": OVE's native per-annotation click hook. It hands us the
          // EXACT annotation the user clicked (no DOM hit-testing, overlap-safe), and a truthy return
          // makes OVE skip its default selection change. Outside pick mode these return falsy, so
          // normal click behaviour is untouched. Primers reach us as `primers` (primer_bind) AND as
          // `features` typed PCR_primer — both buckets, hence both handlers.
          clickOverrides={{
            primerClicked: ({ annotation }: { annotation?: { id?: string; type?: string } }) =>
              pickPrimerFromOveAnnotation(annotation, editorName),
            featureClicked: ({ annotation }: { annotation?: { id?: string; type?: string } }) =>
              pickPrimerFromOveAnnotation(annotation, editorName),
          }}
          rightClickOverrides={{
            // OVE's Create > New Primer is removed from every menu that carries the Create submenu
            // (editor/nativeCreateMenu.ts); the background and search-hit menus have no other override.
            backgroundRightClicked: (items: unknown[]) => withoutNativeNewPrimer(items),
            searchLayerRightClicked: (items: unknown[]) => withoutNativeNewPrimer(items),
            // Amino-acid numbering: OVE's only switch was the View menu, which is off (#28). Offered on
            // the translation row itself; OVE's translation menu also carries the Create submenu.
            translationRightClicked: (items: unknown[]) => {
              const shown = aminoAcidNumbersShown(editorName)
              return [
                {
                  text: shown ? 'Hide Amino Acid Numbers' : 'Show Amino Acid Numbers',
                  onClick: () => setAminoAcidNumbers(!shown, editorName),
                },
                '--',
                ...withoutNativeNewPrimer(items),
              ]
            },
            selectionLayerRightClicked: (items: unknown[], opts: { annotation?: { start?: number; end?: number } }) => {
              // BL-24: remove OVE's feature-dropping revcomp-selection wherever it appears.
              // Also drops OVE's own Create > New Primer: ours (below) is the one route (27.09.).
              const safe = withoutUnsafeNativeItems(items)
              const sel = opts?.annotation
              if (!sel || sel.start == null || sel.start < 0 || sel.end == null) return safe
              const { start, end } = sel
              return [
                { text: 'Create Forward Primer', onClick: () => void createPrimerThenRename(start, end, true) },
                { text: 'Create Reverse Primer', onClick: () => void createPrimerThenRename(start, end, false) },
                // BL-24: feature-preserving reverse complement (src/io/revcompSelection.ts).
                { text: 'Reverse Complement Selection', onClick: () => reverseComplementSelectionEdit(editorName) },
                // issue #53: same action as the top-bar BLAST button, offered where the selection is.
                { text: 'BLAST at NCBI', onClick: () => void blastSelectionAtNcbi(editorName, title) },
                // issue #47: enzymes that cut inside the marked range, and where.
                { text: 'Enzymes cutting here…', onClick: () => setEnzymesRange({ start, end }) },
                // 03.11.2026: primer pairs from the oligo tables whose PCR product contains the range, each simulated.
                { text: PCR_PRIMERS_MENU_LABEL, onClick: () => findPrimersFor({ start, end }) },
                ...rangeToolItems({ start, end }),
                ...addToItems({ start, end }),
                '--',
                ...safe,
              ]
            },
            cutsiteRightClicked: (items: unknown[], opts: { annotation?: RightClickedCutsite }) => withSilentSiteItem(items, opts),
            // Destructive-delete guard: right-clicking a feature / primer / part and
            // choosing "Delete" pops a confirm first; on OK we delete the right-clicked
            // annotation ourselves via updateEditor (author 2026-07-14).
            featureRightClicked: (items: unknown[], opts: { annotation?: { id?: string; type?: string; name?: string; start?: number; end?: number } }) =>
              withRangeToolItems(withRegionPrimersItem(withAssemblyItem(withPcrItem(withBlastItem(
                guardDeletes(withoutUnsafeNativeItems(items), confirm, 'feature', () =>
                  removeAnnotationById(editorName, 'features', opts?.annotation?.id),
                  opts?.annotation?.name,
                ),
                opts,
                'feature',
              ), opts), opts), opts), opts),
            primerRightClicked: (items: unknown[], opts: { annotation?: { id?: string; type?: string; name?: string; start?: number; end?: number } }) =>
              withPcrItem(withBlastItem(
                guardDeletes(withoutUnsafeNativeItems(items), confirm, 'primer', () =>
                  removeAnnotationById(editorName, 'primers', opts?.annotation?.id),
                  opts?.annotation?.name,
                ),
                opts,
                'primer',
              ), opts),
            partRightClicked: (items: unknown[], opts: { annotation?: { id?: string; name?: string; start?: number; end?: number } }) =>
              withRangeToolItems(withRegionPrimersItem(withAssemblyItem(withBlastItem(
                guardDeletes(withoutUnsafeNativeItems(items), confirm, 'part', () =>
                  removeAnnotationById(editorName, 'parts', opts?.annotation?.id),
                  opts?.annotation?.name,
                ),
                opts,
                'part',
              ), opts), opts), opts),
          }}
          panelMap={customPanelMap}
          // Which tabs OVE's Properties panel shows. Three of its eight are deliberately dropped
          // (surveyed live on pDC128 — dev/harness/properties-panel-survey.cjs):
          //   • 'parts'    — this lab does not use parts; the tab is always empty.
          //   • 'cutsites' — duplicates the Enzymes panel, and it renders our internal
          //                  `__none_selected__` sentinel as if it were an enzyme name.
          //   • 'translations' — OVE's own PCR/translation surfaces overlap tools of ours that are
          //                  verified against the user's reference; two views of one thing is what
          //                  A project rule exists to prevent. (The Primers tab is kept, but see the
          //                  note on its "Simulate PCR" button in PROPERTIES_TABS below.)
          PropertiesProps={{ propertiesList: PROPERTIES_TABS }}
          StatusBarProps={{ showReadOnly: false }}
          onSave={() => (onSave ? onSave() : save(saveGenbank))}
          onSaveAs={() => (onSaveAs ? onSaveAs() : save(saveAsGenbank))}
          onImport={(seq: unknown) => {
            applyAppearanceScheme(seq as { features?: unknown; primers?: unknown })
            return seq
          }}
        />
        {/* FB-29: non-modal find bar, floats top-right over the editor (never covers it). */}
        <FindPopup open={findOpen} onClose={() => setFindOpen(false)} editorName={editorName} resetToken={findReset} />
        {/* UI prototype F1: Find visible in the window's tab row; opens the same popup as Ctrl+F. */}
        <WindowTabRowActions
          findOpen={findOpen}
          onFind={() => setFindOpen(true)}
          noEnzymes={noEnzymes}
          onChooseEnzymes={() => window.dispatchEvent(new Event(OPEN_ENZYMES_EVENT))}
          lastSet={lastSet}
          onApplyLastSet={() => lastSet && applyFilter(lastSet.map((e) => ({ ...e })), store, editorName)}
          folderOffer={offer ? { name: offer.name, count: offerCount?.dir === offer.dir ? offerCount.n : null } : null}
          onAddFolder={() => offer && void qo?.addFolderPath(offer.dir)}
          onNotNow={() => {
            if (!offer) return
            dismissFolderOffer(offer.dir)
            setOfferTick((n) => n + 1)
          }}
        />
        {/* issue #47: enzymes cutting inside the right-clicked selection. */}
        <EnzymesInSelectionDialog range={enzymesRange} docTitle={title} onClose={() => setEnzymesRange(null)} />
      </div>
      <SelectionStatusBar />
      <SequenceMapTooltip />
      <SelectionDragTooltip />
    </div>
  )
}
