// FB-18 Designer — interactive component (Phases 1–2). A horizontal, scrolling track
// of named coloured boxes: click to select, double-click (or the inspector) to rename,
// drag a box's right edge to resize its (purely visual) length, "+" affordances between
// boxes and at both ends to insert, drag a box body to reorder, delete via the inspector.
// Undo/redo (Ctrl+Z / Ctrl+Y, and toolbar buttons) over the whole design. Self-contained:
// local state over the pure model in designModel.ts — NO OVE, NO redux.
//
// History: a past/present/future stack held in a ref (so imperative drag handlers read
// the live present without stale closures) with a render tick. Discrete edits push a new
// entry; continuous edits (resize drag, text typing, colour picker) COALESCE by a key so
// one gesture = one undo step.
import { Suspense, lazy, useEffect, useReducer, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react'
import { useDragGesture } from '../util/useDragGesture'
import {
  insertBox,
  removeBox,
  resizeBox,
  renameBox,
  updateBox,
  reorderBox,
  setTitle,
  colorForIndex,
  widthForLength,
  resizeLengthByPixels,
  dropIndexForRows,
  insertionToReorderIndex,
  designTypeOptions,
  committableName,
  isFreshDesign,
  blockTooltip,
  fillBox,
  clearBoxPart,
  setAnnotateAllBlocks,
  unmarkedFlagsOfBlocks,
  RESIZE_TOOLTIP,
  DEFAULT_PX_PER_UNIT,
} from './designModel'
import type { Design, DesignBox } from './designTypes'
import { EXPORT_TOOLTIP, exportUnavailableReason, saveDesignAsOutcome, saveDesignOutcome, type DesignSaveApi, type DesignSaveOutcome, type DesignSaveTarget } from './designFile'
import { blockSourceLine } from './blockPart'
import { AnnotateAllButton, AnnotateSwitch } from '../ui/AnnotateSwitch'
import SaveWindowButton from '../ui/SaveWindowButton'
import { useRememberAnnotateSetting } from '../ui/rememberedAnnotateSetting'
import { ANNOTATE_BLOCKS_KEY, createNewDesign } from './rememberedAnnotateBlocks'
import { annotateStateOf } from '../ui/annotateState'
import ResizeGrip from '../ui/ResizeGrip'
import { readSequenceViewWish, sequenceViewHeight, writeSequenceViewWish } from './designerSequenceViewSize'
import { pressIsOnScrollbar } from '../ui/pressIsOnScrollbar'
import DesignOverviewBar from './DesignOverviewBar'
import {
  OVERVIEW_BAR_TOOLTIP,
  WRAP_BLOCKS_TOOLTIP,
  overviewBarWords,
  readOverviewBar,
  readWrapBlocks,
  wrapBlocksWords,
  writeOverviewBar,
  writeWrapBlocks,
} from './designerViewSettings'
import { cancelWaiting, getWaitingBlock, registerDesignTarget, subscribeDesignTargets, waitForSequence } from './designBlockTargets'
import { SEND_TOOLTIP, handoverBlocker, handoverRefusal, partsInAssembly, sendDesignToAssembly } from './designToAssembly'
import { useConfirm } from '../workspace/confirmService'
import { usePrompt } from '../workspace/promptService'
import { isEditableTarget, isTextEntryTarget } from '../util/dom'
import { startRename } from '../ui/startRename'
import { readableText } from '../util/color'
import {
  initHistory,
  pushHistory,
  undoHistory,
  redoHistory,
  discardPresent,
  canUndo as histCanUndo,
  canRedo as histCanRedo,
  type HistoryState,
} from '../util/history'

// Imperative undo/redo handle a design window publishes UP to the workspace, so the
// GLOBAL top-bar undo/redo buttons (FB-21) can drive THIS design's history. `undo`/`redo`
// read live state via a ref, so the snapshotted closures never go stale.
export interface UndoApi {
  undo: () => void
  redo: () => void
  canUndo: boolean
  canRedo: boolean
}

// FB-38: Save / Save-As handles published UP to the workspace so the GLOBAL top-bar
// Save / Save-As buttons drive THIS design — and, crucially, saveAs sets the design's title
// INSIDE the editor (its source of truth), so the window title updates immediately (no need
// to close + reopen). Read live state via histRef, so the snapshot never goes stale.
// Both resolve to whether a file was written (designFile.DesignSaveApi): the workspace closes a
// window and marks it clean only on true.
export type SaveApi = DesignSaveApi

interface DesignEditorProps {
  // Seed content (e.g. a loaded .seqdesign). Omitted → a fresh one-box design.
  initialDesign?: Design
  // Notified after every edit (incl. undo/redo) — lets a host track dirty state.
  onChange?: (design: Design) => void
  // FB-20: export this design as a GenBank skeleton (the host also opens it in the editor).
  onExportGenbank?: (design: Design) => void
  // FB-21: publish this window's undo/redo up to the global bar. Called on mount and on
  // every history change with a fresh handle; called with null on unmount to deregister.
  onUndoApi?: (api: UndoApi | null) => void
  // FB-38: publish this window's Save / Save-As up to the global bar (mount → handle,
  // unmount → null).
  onSaveApi?: (api: SaveApi | null) => void
  // Asked once, on mount: does this window hold a design just created (File > New design), whose title starts in rename mode
  //? A design read from a file has its name already and takes the keyboard on its root instead.
  startsInRename?: () => boolean
}

type HistState = HistoryState<Design>

// The sequence of the selected block, in the real OVE Sequence View: loaded when a block that holds a sequence is first selected (OVE's store and stylesheet stay out of the module graph of the window until then).
const BlockSequenceView = lazy(() => import('./BlockSequenceView'))

/** The tooltip of the divider between the strip of blocks and the sequence view. */
export const SEQUENCE_VIEW_GRIP_TOOLTIP = 'Drag to change the size of the sequence view'

const BOX_HEIGHT = 64
const TRACK_PAD = 24
const DRAG_THRESHOLD = 5 // px of movement before a box-press becomes a reorder drag

export default function DesignEditor({ initialDesign, onChange, onExportGenbank, onUndoApi, onSaveApi, startsInRename }: DesignEditorProps) {
  const startDrag = useDragGesture()
  const prompt = usePrompt()
  const histRef = useRef<HistState | null>(null)
  if (histRef.current === null) {
    histRef.current = initHistory(initialDesign ?? createNewDesign())
  }
  const hist = histRef.current
  const design = hist.present
  // The setting "Annotate blocks" is remembered for the designs made next (rememberedAnnotateBlocks.ts): every change of it in this window is (the button, and undo or redo of it), never the setting
  // a design has when it opens (ui/rememberedAnnotateSetting.ts).
  useRememberAnnotateSetting(ANNOTATE_BLOCKS_KEY, design.annotateBlocks !== false)

  const [, forceRender] = useReducer((c: number) => c + 1, 0)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  // Live reorder-drag view (for drop feedback); null when not dragging.
  const [drag, setDrag] = useState<{ id: string; insertion: number } | null>(null)
  const [pxPerUnit] = useState(DEFAULT_PX_PER_UNIT) // fixed in v1; a zoom knob later
  // How the blocks are laid out (07.12.2026): wrapped into rows or in one row that scrolls sideways, and the overview bar of all blocks above them. Settings of the view, remembered for every window.
  const [wrap, setWrapState] = useState(readWrapBlocks)
  const [overview, setOverviewState] = useState(readOverviewBar)
  const setWrap = (on: boolean) => {
    setWrapState(on)
    writeWrapBlocks(on)
  }
  const setOverview = (on: boolean) => {
    setOverviewState(on)
    writeOverviewBar(on)
  }
  const trackRef = useRef<HTMLDivElement>(null)
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange
  const onUndoApiRef = useRef(onUndoApi)
  onUndoApiRef.current = onUndoApi
  const onSaveApiRef = useRef(onSaveApi)
  onSaveApiRef.current = onSaveApi
  // FB-38: the file this design was last saved to (via Save-As or a prior Save). Plain Save writes
  // here with NO prompt; that's what distinguishes it from Save-As. Null until saved this session.
  const fileHandleRef = useRef<DesignSaveTarget | null>(null)
  const confirm = useConfirm()
  const lastKey = useRef<string | null>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const titleRef = useRef<HTMLInputElement>(null)
  const boxRefs = useRef<Map<string, HTMLDivElement>>(new Map())
  // The height of the sequence view under the blocks: a wish (remembered between sessions) within what the window leaves; the window is measured, the view follows its size.
  const [windowHeight, setWindowHeight] = useState(0)
  const [viewWish, setViewWish] = useState<number | null>(readSequenceViewWish)
  const viewGesture = useRef({ from: 0, last: 0 })
  // Issue #219: this window is known to the sequence windows (their right-click menus offer its blocks) and may hold the ONE block that waits for a
  // sequence from another window. `edit` reads the history through refs, so the function registered once on mount stays right for the window's life.
  const [targetKey, setTargetKey] = useState<string | null>(null)
  const waitingBlock = useSyncExternalStore(subscribeDesignTargets, getWaitingBlock)
  const waitingId = waitingBlock && waitingBlock.key === targetKey ? waitingBlock.blockId : null

  const setHist = (next: HistState) => {
    histRef.current = next
    forceRender()
    onChangeRef.current?.(next.present)
  }

  // The ONLY write path. `coalesceKey` merges consecutive same-key edits into one undo
  // step (e.g. every pixel of one resize drag). A different key, or none, starts a new
  // entry. Every edit clears the redo future.
  const edit = (next: Design, coalesceKey?: string) => {
    const h = histRef.current!
    // No change is no edit: recording it would add an empty undo step and empty the redo stack (a
    // rename committed for a block that an undo had just removed did exactly that).
    if (next === h.present) return
    const coalesce = coalesceKey != null && coalesceKey === lastKey.current && h.past.length > 0
    lastKey.current = coalesceKey ?? null
    setHist(pushHistory(h, next, coalesce))
  }

  const undo = () => {
    const h = histRef.current!
    if (!histCanUndo(h)) return
    lastKey.current = null
    setHist(undoHistory(h))
  }
  const redo = () => {
    const h = histRef.current!
    if (!histCanRedo(h)) return
    lastKey.current = null
    setHist(redoHistory(h))
  }

  const selected = design.boxes.find((b) => b.id === selectedId) ?? null

  useEffect(() => {
    const reg = registerDesignTarget({
      design: () => histRef.current!.present,
      fill: (blockId, part) => {
        const before = histRef.current!.present
        const next = fillBox(before, blockId, part)
        if (next === before) return false // the block is gone
        edit(next)
        return true
      },
    })
    setTargetKey(reg.key)
    return reg.unregister
  }, [])
  useEffect(() => {
    const el = rootRef.current
    if (!el) return
    const measure = () => setWindowHeight(el.clientHeight)
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  // A block that waits and is gone (deleted, or taken away by an undo) waits no more.
  useEffect(() => {
    if (waitingId && !design.boxes.some((b) => b.id === waitingId)) cancelWaiting()
  }, [waitingId, design])

  // Resize the box's right edge: convert TOTAL pixel delta from gesture start back into
  // abstract units (pure helper), coalesced into one undo step. `lastKey` is reset at
  // mousedown so a fresh drag never merges into a previous resize of the same box.
  const startResize = (e: React.MouseEvent, box: DesignBox) => {
    e.preventDefault()
    e.stopPropagation()
    setSelectedId(box.id)
    lastKey.current = null
    const startLength = box.length
    const key = `resize:${box.id}`
    startDrag(e, {
      onMove: (dx) => {
        const length = resizeLengthByPixels(startLength, dx, pxPerUnit)
        edit(resizeBox(histRef.current!.present, box.id, length), key)
      },
    })
  }

  // Press a box: select immediately; if the pointer then moves past the threshold it
  // becomes a reorder drag (otherwise it stays a plain click, so double-click-rename and
  // selection still work). Uses live box rects → the pure dropIndexForRects for the target.
  const startBoxPress = (e: React.MouseEvent, index: number, box: DesignBox) => {
    e.stopPropagation()
    setSelectedId(box.id)
    focusRoot()
    let dragging = false
    let insertion = index
    startDrag(e, {
      onMove: (dx, dy, ev) => {
        if (!dragging && Math.hypot(dx, dy) < DRAG_THRESHOLD) return
        dragging = true
        const boxes = histRef.current!.present.boxes
        // The drop target is the gap under the pointer among the blocks where they really are (the
        // insert handles between them included), so the live rects and the event x are compared.
        const rects = boxes.map((b) => boxRefs.current.get(b.id)?.getBoundingClientRect()).filter((r): r is DOMRect => !!r)
        // the strip may stand in several rows (Wrap blocks): the pointer's row is found first
        insertion = dropIndexForRows(rects, ev.clientX, ev.clientY)
        setDrag({ id: box.id, insertion })
      },
      onEnd: () => {
        if (dragging) {
          const to = insertionToReorderIndex(index, insertion)
          edit(reorderBox(histRef.current!.present, index, to))
        }
        setDrag(null)
      },
    })
  }

  // A new block starts in rename mode: its default name is selected in the block, so typing names it at once.
  const doInsert = (index: number) => {
    const next = insertBox(design, index)
    edit(next)
    const added = next.boxes[Math.min(index, next.boxes.length - 1)].id
    setSelectedId(added)
    setEditingId(added)
  }
  const doDelete = async (id: string) => {
    // A project rule: destructive actions confirm first (even though delete is undoable).
    const box = histRef.current!.present.boxes.find((b) => b.id === id)
    // A block that is not in the current design (it went with an undo) cannot be deleted; asking about "this block" and pushing an
    // unchanged design would only clear the redo stack (whole-app review, search-reads-designer-03).
    if (!box) return
    const ok = await confirm({
      title: 'Delete block',
      message: (
        <>
          Delete <strong>{box?.name?.trim() || 'this block'}</strong>? Ctrl+Z restores it.
        </>
      ),
      confirmLabel: 'Delete',
      danger: true,
    })
    if (!ok) {
      rootRef.current?.focus()
      return
    }
    edit(removeBox(histRef.current!.present, id))
    if (selectedId === id) setSelectedId(null)
    if (editingId === id) setEditingId(null)
    // The inspector (holding the clicked Delete button) unmounts, so focus would fall to
    // <body> and keyboard undo/redo would stop reaching us — pull focus back to the root.
    rootRef.current?.focus()
  }

  // Issue #219: the whole design goes to Custom cloning as its parts, or nothing does. Where the list holds parts already, they are replaced (ask first, #11).
  const doSend = async () => {
    const current = histRef.current!.present
    const refusal = handoverRefusal(current)
    if (refusal !== null) {
      window.toastr?.warning(refusal, 'Custom cloning')
      return
    }
    const held = partsInAssembly()
    if (held > 0) {
      const ok = await confirm({
        title: 'Replace parts',
        message: (
          <>
            Custom cloning holds {held} part{held === 1 ? '' : 's'}. Replace {held === 1 ? 'it' : 'them'} with the {current.boxes.length} block{current.boxes.length === 1 ? '' : 's'} of{' '}
            <strong>{current.title.trim() || 'this design'}</strong>?
          </>
        ),
        confirmLabel: 'Replace',
        danger: true,
      })
      if (!ok) {
        rootRef.current?.focus()
        return
      }
    }
    sendDesignToAssembly(histRef.current!.present)
  }
  // Removing a sequence is undone with Ctrl+Z like a delete, and asks first like one (#11).
  const doRemoveSequence = async (id: string) => {
    const box = histRef.current!.present.boxes.find((b) => b.id === id)
    if (!box?.part) return
    const ok = await confirm({
      title: 'Remove sequence',
      message: (
        <>
          Remove the sequence of <strong>{box.name.trim() || 'this block'}</strong>? Ctrl+Z restores it.
        </>
      ),
      confirmLabel: 'Remove',
      danger: true,
    })
    if (ok) edit(clearBoxPart(histRef.current!.present, id))
    rootRef.current?.focus()
  }

  // Take keyboard focus when this design window mounts so Ctrl+Z/Y works immediately. A new design starts with its title in rename
  // mode instead: "Untitled design" is selected, typing replaces it, Enter keeps it and Escape returns to it.
  useEffect(() => {
    if (startsInRename?.()) startRename(titleRef.current)
    else rootRef.current?.focus()
  }, [])

  // Enter or Escape in the title field hands the keyboard back to the design. Escape also takes back what was typed since the field
  // was entered: the title is written on every keystroke as one coalesced undo step (key 'title', reset on focus), and that step is
  // discarded, not undone, so it does not come back with Ctrl+Y.
  const onTitleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== 'Enter' && e.key !== 'Escape') return
    e.preventDefault()
    if (e.key === 'Escape' && lastKey.current === 'title') {
      lastKey.current = null
      setHist(discardPresent(histRef.current!))
    }
    rootRef.current?.focus()
  }

  const focusRoot = () => {
    // Give the root keyboard focus (for Ctrl+Z/Y) without stealing it from a field.
    if (isTextEntryTarget(document.activeElement)) return
    rootRef.current?.focus()
  }

  const onKeyDown = (e: React.KeyboardEvent) => {
    // Issue #219: Escape in this window ends the wait of its block (the block shows the wait; the same as its Cancel button).
    if (e.key === 'Escape' && waitingId && !isTextEntryTarget(document.activeElement)) {
      e.preventDefault()
      cancelWaiting()
      return
    }
    // FB-41 / a project rule: Delete (or Backspace) removes the SELECTED box — same as the
    // inspector's Delete button, still behind the confirm. Skipped while typing
    // in a field so Backspace edits text there instead of deleting the box.
    // `selected`, not `selectedId`: the selection follows undo and redo, a block that an undo took away is not selected.
    if ((e.key === 'Delete' || e.key === 'Backspace') && selected && !isEditableTarget(document.activeElement)) {
      e.preventDefault()
      void doDelete(selected.id)
      return
    }
    if (!(e.ctrlKey || e.metaKey)) return
    // In a text field (the block-name field, the inspector) Ctrl+Z and Ctrl+Y belong to the field:
    // they undo the typing. Taken here, Ctrl+Z after "insert a block, type its name" removed the block.
    if (isTextEntryTarget(e.target)) return
    const k = e.key.toLowerCase()
    if (k === 'z' && !e.shiftKey) {
      e.preventDefault()
      undo()
    } else if ((k === 'z' && e.shiftKey) || k === 'y') {
      e.preventDefault()
      redo()
    }
  }

  const canUndo = histCanUndo(hist)
  const canRedo = histCanRedo(hist)
  const exportReason = exportUnavailableReason(design)
  const fresh = isFreshDesign(design)
  // Issue #219 and a project rule: the blue is the one next step. With every block holding a sequence that is the hand-over to Custom cloning; before, Export GenBank.
  const sendBlocker = handoverBlocker(design)
  const allFilled = design.boxes.length > 0 && sendBlocker === null

  // FB-21: publish undo/redo up to the global bar. Re-runs when availability flips (and
  // on mount) so the top-bar buttons enable/disable correctly; the undo/redo closures act
  // on live state via histRef, so a stale snapshot is harmless. Deregister on unmount.
  useEffect(() => {
    onUndoApiRef.current?.({ undo, redo, canUndo, canRedo })
    // Deps are deliberately only the availability flags: undo/redo are re-created every render
    // but act on live state through histRef, so re-publishing them on identity change is noise.
  }, [canUndo, canRedo])
  useEffect(() => () => onUndoApiRef.current?.(null), [])

  // FB-38: Save writes the .seqdesign under the current name; Save-As lets the user pick a
  // name and then RENAMES the design in-editor to it (via the normal edit path → onChange →
  // the window title updates immediately). Both read live state through histRef, so publishing
  // the handle once on mount is safe. Deregister on unmount.
  // Save-As ALWAYS prompts for a new location; it remembers the picked handle (so a later plain
  // Save writes there silently) and renames the design to the chosen name (window title updates).
  // What a save leaves behind in the window: the remembered target and, after a dialog, the name.
  // Returns whether a file was written; a cancelled dialog or a failed write changes nothing.
  const afterSave = (out: DesignSaveOutcome): boolean => {
    if (!out.written) return false
    fileHandleRef.current = out.handle
    if (out.baseName && out.baseName !== histRef.current!.present.title) {
      edit(setTitle(histRef.current!.present, out.baseName))
    }
    return true
  }
  const doSaveAsNow = async (): Promise<boolean> => afterSave(await saveDesignAsOutcome(histRef.current!.present, prompt))
  // Plain Save writes to the remembered handle with NO prompt. The FIRST save this session (no
  // handle yet), or a handle that cannot be written any more, asks once like Save-As.
  const doSaveNow = async (): Promise<boolean> => {
    const out = await saveDesignOutcome(histRef.current!.present, fileHandleRef.current, prompt)
    if (!out.written) fileHandleRef.current = null // nothing written: the old target was unusable, or there was none
    return afterSave(out)
  }
  useEffect(() => {
    onSaveApiRef.current?.({ save: doSaveNow, saveAs: doSaveAsNow })
    return () => onSaveApiRef.current?.(null)
    // Mount/unmount only, deliberately: the two closures read refs and live state, so the first
    // pair stays correct for the window's whole life. Re-publishing them would only churn.
  }, [])

  // FB-23: while reordering, the two "+" gaps flanking the dragged box (its own index
  // and index+1) both map to "stay put" (reorderBox no-ops), so highlighting them as
  // drop targets is misleading. A gap is a valid target only when releasing there would
  // actually move the box.
  const dragFromIndex = drag ? design.boxes.findIndex((b) => b.id === drag.id) : -1
  const dropActive = (insertion: number) =>
    drag != null && drag.insertion === insertion && insertion !== dragFromIndex && insertion !== dragFromIndex + 1

  return (
    <div ref={rootRef} tabIndex={0} onKeyDown={onKeyDown} onMouseDown={focusRoot} style={rootStyle}>
      {/* Title bar + undo/redo */}
      <div style={titleBarStyle}>
        <input
          ref={titleRef}
          className="field-bare design-title-field"
          value={design.title}
          onChange={(e) => edit(setTitle(design, e.target.value), 'title')}
          onFocus={() => (lastKey.current = null)}
          onKeyDown={onTitleKeyDown}
          placeholder="Design title"
          style={titleInputStyle}
          aria-label="Design title"
        />
        {/* FB-20: per-design Export lives HERE (not the global bar). FB-21: undo/redo
            moved OUT to the global top bar (they apply to every window). Ctrl+Z/Y still
            work inside this window via onKeyDown. */}
        {/* How the blocks are laid out (his choice of 07.12.2026): two switches of the view, normal buttons that say their state in words and stand pressed while on (#54); never blue, they are no required step. */}
        <button
          type="button"
          className={`bp3-button bp3-small${wrap ? ' bp3-active' : ''}`}
          data-wrap-blocks={wrap ? 'on' : 'off'}
          aria-pressed={wrap}
          title={WRAP_BLOCKS_TOOLTIP}
          style={{ whiteSpace: 'nowrap', minWidth: '9.5em' }}
          onClick={() => setWrap(!wrap)}
        >
          {wrapBlocksWords(wrap)}
        </button>
        <button
          type="button"
          className={`bp3-button bp3-small${overview ? ' bp3-active' : ''}`}
          data-overview-bar={overview ? 'on' : 'off'}
          aria-pressed={overview}
          title={OVERVIEW_BAR_TOOLTIP}
          style={{ whiteSpace: 'nowrap', minWidth: '7.5em' }}
          onClick={() => setOverview(!overview)}
        >
          {overviewBarWords(overview)}
        </button>
        {/* One button for the name annotation of every block, beside the hand-over (his wish of 29.11.2026); the switch of a single block in its edit row is the exception. With no block that holds a sequence it shows the setting the next one follows. */}
        <AnnotateAllButton thing="blocks" state={annotateStateOf(unmarkedFlagsOfBlocks(design), design.annotateBlocks !== false)} onSet={(on) => edit(setAnnotateAllBlocks(design, on))} />
        {/* Issue #219: the design as the parts of Custom cloning. Not greyed out while blocks miss a sequence: the press says which. */}
        <button
          type="button"
          onClick={() => void doSend()}
          disabled={design.boxes.length === 0}
          title={sendBlocker ?? SEND_TOOLTIP}
          className={`bp3-button bp3-small bp3-icon-send-to${allFilled ? ' bp3-intent-primary' : ''}`}
          data-tour="designer-send"
          style={{ whiteSpace: 'nowrap' }}
        >
          Send to Custom cloning
        </button>
        {onExportGenbank && (
          // UI prototype F10 / R61 (28.11.2026): the export carries the result out of the window, so it is a real button beside the title
          // (#50, #54). Blue (#61) once the design holds more than the untouched first block (Designer review 29.11.2026, finding 5):
          // before that the one next step is Add block.
          <button
            type="button"
            onClick={() => {
              if (exportReason === null) onExportGenbank(design)
            }}
            disabled={exportReason !== null}
            title={exportReason ?? EXPORT_TOOLTIP}
            className={`bp3-button bp3-small bp3-icon-export${exportReason === null && !fresh && !allFilled ? ' bp3-intent-primary' : ''}`}
            data-tour="designer-export"
            style={{ whiteSpace: 'nowrap' }}
          >
            Export GenBank
          </button>
        )}
        {/* Save is a button of the window, not only of the top bar (his wish of 01.12.2026: a new user does not know that a design can be saved); the same save as the top bar and Ctrl+S */}
        <SaveWindowButton what="design" />
        <span style={{ opacity: 0.6, fontSize: 12, marginLeft: 4 }}>
          {design.boxes.length} block{design.boxes.length === 1 ? '' : 's'}
        </span>
      </div>

      {/* The overview bar: all blocks to scale, the frame marks those in view, a click goes to a block. A switch of the view, on by default. */}
      {overview && design.boxes.length > 0 && (
        <DesignOverviewBar boxes={design.boxes} selectedId={selectedId} wrap={wrap} pxPerUnit={pxPerUnit} trackRef={trackRef} boxRefs={boxRefs} />
      )}
      {/* The scrolling track. N7 (UI prototype 28.11.2026): while a block is selected the track takes only its own height, so the
          block's edit row stands directly under the blocks instead of at the bottom edge of the window (~950 px away). */}
      {/* A press on the strip's own scrollbar is no click on the background: it must not deselect, because the strip then grows to the whole window and takes its scrollbar with it (ui/pressIsOnScrollbar.ts) */}
      <div
        ref={trackRef}
        style={selected ? { ...trackScrollStyle, flex: '0 1 auto' } : trackScrollStyle}
        onMouseDown={(e) => {
          if (!pressIsOnScrollbar(e, e.currentTarget)) setSelectedId(null)
        }}
      >
        <div data-tour="designer-blocks" data-tour-fit="children" style={wrap ? { ...trackRowStyle, ...trackRowWrappedStyle } : trackRowStyle} onMouseDown={(e) => e.stopPropagation()}>
          {design.boxes.length > 0 && <InsertHandle onClick={() => doInsert(0)} title="Insert block at the start" active={dropActive(0)} />}
          {design.boxes.map((box, i) => (
            <div key={box.id} style={{ display: 'flex', alignItems: 'center' }}>
              <BoxView
                box={box}
                index={i}
                pxPerUnit={pxPerUnit}
                selected={box.id === selectedId}
                editing={box.id === editingId}
                dimmed={drag?.id === box.id}
                waiting={box.id === waitingId}
                onCancelWaiting={cancelWaiting}
                registerRef={(el) => {
                  if (el) boxRefs.current.set(box.id, el)
                  else boxRefs.current.delete(box.id)
                }}
                onPress={(e) => startBoxPress(e, i, box)}
                onStartEdit={() => setEditingId(box.id)}
                onRename={(name) => edit(renameBox(histRef.current!.present, box.id, name))}
                onEndEdit={() => setEditingId(null)}
                onKeyboardDone={() => rootRef.current?.focus()}
                onStartResize={(e) => startResize(e, box)}
              />
              {i < design.boxes.length - 1 ? (
                <InsertHandle onClick={() => doInsert(i + 1)} title="Insert block here" active={dropActive(i + 1)} />
              ) : (
                // after the last block the gap is only the drop target of a reorder; adding at the end is the button below
                <DropGap active={dropActive(i + 1)} />
              )}
            </div>
          ))}
          {/* Findings 1 and 5 of the Designer review (29.11.2026): adding a block is a real button with a verb label at the end of
              the row, where the new block appears (#59), and the window's blue step while the design is fresh (#61). */}
          <button
            type="button"
            className={`bp3-button bp3-icon-add${fresh ? ' bp3-intent-primary' : ''}`}
            data-tour="designer-add"
            onClick={() => doInsert(design.boxes.length)}
            style={{ marginLeft: design.boxes.length > 0 ? 6 : 0, flex: '0 0 auto' }}
          >
            Add block
          </button>
          {/* The one sentence a newcomer needs on a page that is otherwise a single blue block
              (UX review 09.10., S4-10). Gone once the sketch has a few blocks. */}
          {design.boxes.length <= 2 && (
            <div style={{ opacity: 0.55, fontSize: 12.5, padding: '14px 12px 0', maxWidth: 560, lineHeight: 1.5 }}>
              {/* with no block there is nothing to click and no "+" (Designer review 29.11.2026, finding 9) */}
              {design.boxes.length === 0 ? 'Construct sketch from named blocks.' : 'Construct sketch from named blocks. Click a block to edit it; + inserts a block.'}
            </div>
          )}
        </div>
      </div>

      {/* Inspector for the selected box */}
      {selected && (
        <Inspector
          box={selected}
          index={design.boxes.findIndex((b) => b.id === selected.id)}
          onPatch={(patch, key) => edit(updateBox(histRef.current!.present, selected.id, patch), key)}
          onDelete={() => doDelete(selected.id)}
          waiting={selected.id === waitingId}
          onWait={() => targetKey && waitForSequence(targetKey, selected.id)}
          onCancelWaiting={cancelWaiting}
          onRemoveSequence={() => void doRemoveSequence(selected.id)}
        />
      )}
      {/* the rest of the window under the edit row: a click there deselects, as a click on the empty track does */}
      {selected && <div style={{ flex: 1 }} onMouseDown={() => setSelectedId(null)} />}
      {/* Issue #219: the selected block that holds a sequence shows it in the lower part of the window, in the real Sequence View with the annotations of the part; a block without a sequence shows nothing here.
          The divider above it is dragged (the app's one grip, ui/ResizeGrip.tsx, laid across the width) and the height is remembered. */}
      {selected?.part && (
        <div data-block-sequence-pane style={{ flex: '0 0 auto', position: 'relative', height: sequenceViewHeight(viewWish, windowHeight), borderTop: '1px solid rgba(255,255,255,0.08)' }}>
          <ResizeGrip
            title={SEQUENCE_VIEW_GRIP_TOOLTIP}
            onStart={() => {
              const from = sequenceViewHeight(viewWish, windowHeight)
              viewGesture.current = { from, last: from }
            }}
            onResize={(_dx, dy) => {
              // dragging the divider up makes the view taller
              const next = sequenceViewHeight(viewGesture.current.from - dy, windowHeight)
              viewGesture.current.last = next
              setViewWish(next)
            }}
            onEnd={() => writeSequenceViewWish(viewGesture.current.last)}
            style={{ left: 0, right: 0, top: -5, bottom: 'auto', width: 'auto', height: 10, zIndex: 3, cursor: 'ns-resize', background: 'linear-gradient(to bottom, transparent 4px, rgba(255,255,255,0.22) 4px 6px, transparent 6px)' }}
          />
          <Suspense fallback={null}>
            <BlockSequenceView box={selected} height={sequenceViewHeight(viewWish, windowHeight)} />
          </Suspense>
        </div>
      )}
    </div>
  )
}

// ---- a single box ----

function BoxView({
  box,
  index,
  pxPerUnit,
  selected,
  editing,
  dimmed,
  waiting,
  onCancelWaiting,
  registerRef,
  onPress,
  onStartEdit,
  onRename,
  onEndEdit,
  onKeyboardDone,
  onStartResize,
}: {
  box: DesignBox
  index: number
  pxPerUnit: number
  selected: boolean
  editing: boolean
  dimmed: boolean
  /** The block waits for a sequence from another window (issue #219). */
  waiting: boolean
  onCancelWaiting: () => void
  registerRef: (el: HTMLDivElement | null) => void
  onPress: (e: React.MouseEvent) => void
  onStartEdit: () => void
  onRename: (name: string) => void
  onEndEdit: () => void
  onKeyboardDone: () => void
  onStartResize: (e: React.MouseEvent) => void
}) {
  const width = Math.max(28, widthForLength(box.length, pxPerUnit))
  const fill = box.color ?? colorForIndex(index)
  const arrow = box.direction === 'forward' ? ' →' : box.direction === 'reverse' ? '← ' : ''
  return (
    <div
      ref={registerRef}
      onMouseDown={onPress}
      onDoubleClick={onStartEdit}
      title={blockTooltip(box, waiting)}
      style={{
        position: 'relative',
        width,
        height: BOX_HEIGHT,
        background: fill,
        color: readableText(fill),
        opacity: dimmed ? 0.4 : waiting ? 0.65 : 1,
        borderRadius: 4,
        // a block that waits is outlined with a dashed line (its text says so too: colour alone carries nothing)
        border: waiting ? '2px dashed #ffffff' : selected ? '2px solid #ffffff' : '2px solid rgba(0,0,0,0.25)',
        boxShadow: selected ? '0 0 0 2px #4a90d9' : 'none',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
        cursor: editing ? 'text' : 'grab',
        userSelect: 'none',
        boxSizing: 'border-box',
      }}
    >
      {editing ? (
        <BoxNameInput initial={box.name} onCommit={onRename} onEndEdit={onEndEdit} onKeyboardDone={onKeyboardDone} />
      ) : (
        <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', minWidth: 0, maxWidth: '100%', padding: '0 8px' }}>
          <span style={{ fontSize: 12, fontWeight: 600, whiteSpace: 'nowrap', textOverflow: 'ellipsis', overflow: 'hidden', maxWidth: '100%' }}>
            {arrow && box.direction === 'reverse' ? arrow : ''}
            {box.name}
            {arrow && box.direction === 'forward' ? arrow : ''}
          </span>
          {/* Designer review 29.11.2026, finding 6: the chosen type had no visible effect; it is the block's second line, the
              feature key it becomes on export. */}
          {box.type && (
            <span data-block-type style={{ fontSize: 10.5, opacity: 0.8, whiteSpace: 'nowrap', textOverflow: 'ellipsis', overflow: 'hidden', maxWidth: '100%' }}>
              {box.type}
            </span>
          )}
          {/* Issue #219: the third line says what the block waits for, or where its sequence came from (the real length is in the tooltip only). */}
          {waiting ? (
            <span data-block-waiting style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 10.5, whiteSpace: 'nowrap', maxWidth: '100%' }}>
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>Waiting</span>
              <button
                type="button"
                className="bp3-button bp3-small"
                aria-label="Cancel waiting"
                title="Stop waiting for a sequence (Escape)"
                onMouseDown={(e) => e.stopPropagation()}
                onClick={onCancelWaiting}
                style={{ minHeight: 18, minWidth: 18, padding: '0 5px', fontSize: 13, lineHeight: 1, flex: '0 0 auto' }}
              >
                ×
              </button>
            </span>
          ) : (
            box.part && (
              <span data-block-source style={{ fontSize: 10, opacity: 0.8, whiteSpace: 'nowrap', textOverflow: 'ellipsis', overflow: 'hidden', maxWidth: '100%' }}>
                {blockSourceLine(box.part)}
              </span>
            )
          )}
        </span>
      )}
      {/* Right-edge resize grip */}
      <div
        onMouseDown={onStartResize}
        title={RESIZE_TOOLTIP}
        style={{ position: 'absolute', right: 0, top: 0, width: 8, height: '100%', cursor: 'ew-resize', background: 'rgba(0,0,0,0.18)' }}
      />
    </div>
  )
}

// The inline box-name field.
//
// issue #125 — "the text doesn't get saved, it only gets saved when pressing enter". The commit
// must NOT depend on a blur arriving, because it does not arrive: pressing a sibling box starts a
// reorder gesture, and `beginDragGesture` calls `preventDefault()` on that mousedown, which
// suppresses the browser's focus change. The input therefore still holds focus when React unmounts
// it a moment later (the double-click moves `editingId` to the other box), and the focusout that
// finally fires reaches a DETACHED node — where React's delegated onBlur never runs, so the typed
// text goes with it. Measured in the running app, event by event; the gate is
// dev/harness/design-box-rename-commit.cjs (VERDICT B).
//
// So the value is also kept in a ref and committed from the unmount cleanup. `settled` makes the
// two paths idempotent, and is what keeps ESCAPE a cancel: it marks the edit finished WITHOUT a
// commit, so the cleanup has nothing left to write.
//
// The unmount path deliberately does NOT call `onEndEdit`: by then React is already setting
// `editingId` to the box that was clicked, and clearing it here would take the new edit with it.
function BoxNameInput({
  initial,
  onCommit,
  onEndEdit,
  onKeyboardDone,
}: {
  initial: string
  onCommit: (name: string) => void
  onEndEdit: () => void
  // Enter or Escape ended the edit: the keyboard goes back to the design (Ctrl+Z, Delete), not to <body>.
  onKeyboardDone: () => void
}) {
  // The typed value. A ref, not state: the field stays UNCONTROLLED (`defaultValue`), so tracking
  // it costs no re-render per keystroke. `null` = never edited, which must not overwrite the name.
  const typed = useRef<string | null>(null)
  const settled = useRef(false)
  const commit = (value: string | null) => {
    if (settled.current) return
    settled.current = true
    if (value != null) onCommit(committableName(value.trim()) ?? initial)
  }
  useEffect(() => () => commit(typed.current), [])
  // FB-22 and a project rule: the field opens in rename mode, focused with the whole name selected, so a double-click (or a new
  // block) + typing replaces the name directly, no manual clearing first.
  const field = useRef<HTMLInputElement>(null)
  useEffect(() => startRename(field.current), [])
  return (
    <input
      ref={field}
      className="field-bare"
      defaultValue={initial}
      onChange={(e) => {
        typed.current = e.target.value
      }}
      onBlur={(e) => {
        commit(e.target.value)
        onEndEdit()
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          ;(e.target as HTMLInputElement).blur()
          onKeyboardDone()
        }
        if (e.key === 'Escape') {
          settled.current = true // cancel: nothing is written, here or on unmount
          onEndEdit()
          onKeyboardDone()
        }
      }}
      onMouseDown={(e) => e.stopPropagation()}
      style={{ width: '90%', font: '12px system-ui', textAlign: 'center', border: 'none', borderRadius: 2, padding: '2px 3px' }}
      aria-label="Block name"
    />
  )
}

// ---- the "+" affordance between/around boxes (also the reorder drop indicator) ----
// Designer review 29.11.2026, finding 10: the "+" was an unstyled glyph; it is the app's one button look, small.
// While a dragged block hovers over this gap, the gap is drawn as the blue drop bar instead.

function InsertHandle({ onClick, title, active }: { onClick: () => void; title: string; active?: boolean }) {
  if (active) return <div aria-hidden style={{ width: 6, height: BOX_HEIGHT, margin: '0 2px', borderRadius: 4, background: '#4a90d9', flex: '0 0 auto' }} />
  return (
    <button
      type="button"
      className="bp3-button bp3-small"
      title={title}
      aria-label={title}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={onClick}
      style={{ margin: '0 3px', minWidth: 24, padding: '0 6px', flex: '0 0 auto' }}
    >
      +
    </button>
  )
}

// The edit row's Name field. While the field is being typed in it shows what is typed (an empty field included); the BLOCK takes
// only a real name (committableName), so emptying the field never leaves a nameless block, and leaving the field shows the name
// in force again: the same fallback as the in-block rename (Designer review 29.11.2026, B5). The block holds the last name typed
// at every moment, so no blur has to arrive for it to be kept (the lesson of issue #125).
function InspectorNameInput({ name, onName }: { name: string; onName: (name: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <input
      value={draft ?? name}
      onFocus={() => setDraft(name)}
      onChange={(e) => {
        setDraft(e.target.value)
        const next = committableName(e.target.value)
        if (next !== null) onName(next)
      }}
      onBlur={() => setDraft(null)}
      style={inputStyle}
    />
  )
}

// The gap after the last block: no "+" (the Add block button follows), but still the place a dragged block can be dropped.
function DropGap({ active }: { active: boolean }) {
  return (
    <div
      aria-hidden
      style={{ width: active ? 6 : 8, height: BOX_HEIGHT, margin: '0 2px', borderRadius: 4, background: active ? '#4a90d9' : 'transparent', flex: '0 0 auto' }}
    />
  )
}

// ---- the inspector panel ----

function Inspector({
  box,
  index,
  onPatch,
  onDelete,
  waiting,
  onWait,
  onCancelWaiting,
  onRemoveSequence,
}: {
  box: DesignBox
  index: number
  onPatch: (patch: Partial<DesignBox>, coalesceKey?: string) => void
  onDelete: () => void
  waiting: boolean
  onWait: () => void
  onCancelWaiting: () => void
  onRemoveSequence: () => void
}) {
  const swatch = box.color ?? colorForIndex(index)
  return (
    <div style={inspectorStyle}>
      <label style={fieldStyle}>
        <span style={labelStyle}>Name</span>
        <InspectorNameInput key={box.id} name={box.name} onName={(name) => onPatch({ name }, `name:${box.id}`)} />
      </label>
      <label style={fieldStyle}>
        <span style={labelStyle}>Type</span>
        {/* FB-19: dropdown ordered by how often a type comes up (common first, near the
            pointer; scroll for rarer ones) — not alphabetical. A custom/legacy value is
            kept selectable via designTypeOptions(). */}
        <select
          value={box.type ?? ''}
          onChange={(e) => onPatch({ type: e.target.value || undefined }, `type:${box.id}`)}
          style={inputStyle}
          aria-label="Block type"
        >
          <option value="">(unset)</option>
          {designTypeOptions(box.type).map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
      </label>
      <label style={fieldStyle}>
        <span style={labelStyle}>Orientation</span>
        <select value={box.direction ?? 'none'} onChange={(e) => onPatch({ direction: e.target.value as DesignBox['direction'] })} style={inputStyle}>
          <option value="none">none</option>
          <option value="forward">forward →</option>
          <option value="reverse">← reverse</option>
        </select>
      </label>
      <label style={fieldStyle}>
        <span style={labelStyle}>Colour</span>
        <input
          type="color"
          value={swatch}
          onChange={(e) => onPatch({ color: e.target.value }, `color:${box.id}`)}
          style={{ ...inputStyle, padding: 0, height: 26, width: 44 }}
        />
      </label>
      {/* Issue #219: the block gets its sequence from a map in another window (right-click there), or while it waits, from the next Add to Custom cloning. */}
      <div style={fieldStyle}>
        <span style={labelStyle}>Sequence</span>
        <span style={{ display: 'flex', gap: 6 }}>
          {waiting ? (
            <button type="button" className="bp3-button" onClick={onCancelWaiting} title="Stop waiting for a sequence (Escape)">
              Cancel waiting
            </button>
          ) : (
            <button type="button" className="bp3-button" onClick={onWait} title="The next Add to Custom cloning in a sequence window fills this block">
              Get sequence from another window
            </button>
          )}
          {box.part && (
            <button type="button" className="bp3-button bp3-icon-remove" onClick={onRemoveSequence} title="Remove the sequence of this block; Ctrl+Z restores it">
              Remove sequence
            </button>
          )}
        </span>
      </div>
      {/* A block that holds a sequence: whether the block itself is written as a feature named after it (export and Custom cloning). Off where the sequence already carries its own annotation. */}
      {box.part && (
        <label style={fieldStyle} title="Writes this block as a feature named after it into the exported map and the product of Custom cloning. Off where the sequence already carries its own annotation.">
          <span style={labelStyle}>Annotation</span>
          <AnnotateSwitch thing="block" checked={!box.unmarked} onChange={(on) => onPatch({ unmarked: on ? undefined : true })} style={{ height: 26 }} />
        </label>
      )}
      <label style={{ ...fieldStyle, flex: 1, minWidth: 160 }}>
        <span style={labelStyle}>Note</span>
        <input value={box.note ?? ''} onChange={(e) => onPatch({ note: e.target.value || undefined }, `note:${box.id}`)} style={inputStyle} />
      </label>
      {/* finding 10: the app's one button look (#54), no red style of its own; the confirm that follows marks the danger */}
      <button type="button" className="bp3-button bp3-icon-trash" onClick={onDelete} title="Delete block; Ctrl+Z restores it">
        Delete
      </button>
    </div>
  )
}

// ---- styles ----

const rootStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  height: '100%',
  background: '#12151a',
  color: '#e8ecf2',
  font: '13px system-ui, sans-serif',
  outline: 'none',
}
const titleBarStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 6,
  padding: '8px 12px',
  borderBottom: '1px solid rgba(255,255,255,0.08)',
}
// The frame is drawn by `.design-title-field` in index.css: invisible at rest, a field frame on hover and focus (finding 11).
const titleInputStyle: CSSProperties = {
  flex: 1,
  background: 'transparent',
  borderRadius: 4,
  color: '#e8ecf2',
  font: '600 15px system-ui',
  padding: '4px 6px',
}
const trackScrollStyle: CSSProperties = { flex: 1, minHeight: 0, overflowX: 'auto', overflowY: 'auto', padding: TRACK_PAD }
const trackRowStyle: CSSProperties = { display: 'flex', alignItems: 'center', minHeight: BOX_HEIGHT, width: 'max-content' }
/** Wrap blocks: the row takes the width of the strip and breaks into rows instead of scrolling sideways. */
const trackRowWrappedStyle: CSSProperties = { width: '100%', flexWrap: 'wrap', rowGap: 12 }
const inspectorStyle: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'flex-end',
  gap: 12,
  padding: '10px 12px',
  borderTop: '1px solid rgba(255,255,255,0.08)',
  background: '#171b22',
}
const fieldStyle: CSSProperties = { display: 'flex', flexDirection: 'column', gap: 3 }
const labelStyle: CSSProperties = { fontSize: 11, opacity: 0.6 }
const inputStyle: CSSProperties = {
  background: '#0e1116',
  border: '1px solid rgba(255,255,255,0.14)',
  borderRadius: 4,
  color: '#e8ecf2',
  font: '13px system-ui',
  padding: '4px 6px',
}
