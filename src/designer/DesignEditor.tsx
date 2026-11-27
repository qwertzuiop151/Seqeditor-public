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
import { useEffect, useReducer, useRef, useState, type CSSProperties } from 'react'
import { useDragGesture } from '../util/useDragGesture'
import {
  createEmptyDesign,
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
  dropIndexForRects,
  insertionToReorderIndex,
  designTypeOptions,
  DEFAULT_PX_PER_UNIT,
} from './designModel'
import type { Design, DesignBox } from './designTypes'
import { saveDesignAsOutcome, saveDesignOutcome, type DesignSaveApi, type DesignSaveOutcome, type DesignSaveTarget } from './designFile'
import { useConfirm } from '../workspace/confirmService'
import { usePrompt } from '../workspace/promptService'
import { isEditableTarget } from '../util/dom'
import { readableText } from '../util/color'
import {
  initHistory,
  pushHistory,
  undoHistory,
  redoHistory,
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
}

type HistState = HistoryState<Design>

const BOX_HEIGHT = 64
const TRACK_PAD = 24
const DRAG_THRESHOLD = 5 // px of movement before a box-press becomes a reorder drag

export default function DesignEditor({ initialDesign, onChange, onExportGenbank, onUndoApi, onSaveApi }: DesignEditorProps) {
  const startDrag = useDragGesture()
  const prompt = usePrompt()
  const histRef = useRef<HistState | null>(null)
  if (histRef.current === null) {
    histRef.current = initHistory(initialDesign ?? createEmptyDesign())
  }
  const hist = histRef.current
  const design = hist.present

  const [, forceRender] = useReducer((c: number) => c + 1, 0)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  // Live reorder-drag view (for drop feedback); null when not dragging.
  const [drag, setDrag] = useState<{ id: string; insertion: number } | null>(null)
  const [pxPerUnit] = useState(DEFAULT_PX_PER_UNIT) // fixed in v1; a zoom knob later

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
  const boxRefs = useRef<Map<string, HTMLDivElement>>(new Map())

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
      onMove: (dx, _dy, ev) => {
        if (!dragging && Math.abs(dx) < DRAG_THRESHOLD) return
        dragging = true
        const boxes = histRef.current!.present.boxes
        // The drop target is the gap under the pointer among the blocks where they really are (the
        // insert handles between them included), so the live rects and the event x are compared.
        const rects = boxes.map((b) => boxRefs.current.get(b.id)?.getBoundingClientRect()).filter((r): r is DOMRect => !!r)
        insertion = dropIndexForRects(rects, ev.clientX)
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

  const doInsert = (index: number) => {
    const next = insertBox(design, index)
    edit(next)
    setSelectedId(next.boxes[Math.min(index, next.boxes.length - 1)].id)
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

  // Take keyboard focus when this design window mounts so Ctrl+Z/Y works immediately.
  useEffect(() => {
    rootRef.current?.focus()
  }, [])

  const focusRoot = () => {
    // Give the root keyboard focus (for Ctrl+Z/Y) without stealing it from a field.
    if (isEditableTarget(document.activeElement)) return
    rootRef.current?.focus()
  }

  const onKeyDown = (e: React.KeyboardEvent) => {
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
    if (isEditableTarget(e.target)) return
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
    <div ref={rootRef} tabIndex={0} onKeyDown={onKeyDown} style={rootStyle}>
      {/* Title bar + undo/redo */}
      <div style={titleBarStyle}>
        <input
          className="field-bare"
          value={design.title}
          onChange={(e) => edit(setTitle(design, e.target.value), 'title')}
          onFocus={() => (lastKey.current = null)}
          placeholder="Design title"
          style={titleInputStyle}
          aria-label="Design title"
        />
        {/* FB-20: per-design Export lives HERE (not the global bar). FB-21: undo/redo
            moved OUT to the global top bar (they apply to every window). Ctrl+Z/Y still
            work inside this window via onKeyDown. */}
        {onExportGenbank && (
          <button
            type="button"
            onClick={() => onExportGenbank(design)}
            title="Export as a GenBank construct with placeholder bases (N)"
            style={exportBtnStyle}
          >
            Export GenBank
          </button>
        )}
        <span style={{ opacity: 0.6, fontSize: 12, marginLeft: 4 }}>
          {design.boxes.length} block{design.boxes.length === 1 ? '' : 's'}
        </span>
      </div>

      {/* The scrolling track */}
      <div style={trackScrollStyle} onMouseDown={() => setSelectedId(null)}>
        <div style={trackRowStyle} onMouseDown={(e) => e.stopPropagation()}>
          <InsertHandle onClick={() => doInsert(0)} title="Insert block at the start" active={dropActive(0)} />
          {design.boxes.map((box, i) => (
            <div key={box.id} style={{ display: 'flex', alignItems: 'center' }}>
              <BoxView
                box={box}
                index={i}
                pxPerUnit={pxPerUnit}
                selected={box.id === selectedId}
                editing={box.id === editingId}
                dimmed={drag?.id === box.id}
                registerRef={(el) => {
                  if (el) boxRefs.current.set(box.id, el)
                  else boxRefs.current.delete(box.id)
                }}
                onPress={(e) => startBoxPress(e, i, box)}
                onStartEdit={() => setEditingId(box.id)}
                onRename={(name) => edit(renameBox(histRef.current!.present, box.id, name))}
                onEndEdit={() => setEditingId(null)}
                onStartResize={(e) => startResize(e, box)}
              />
              <InsertHandle onClick={() => doInsert(i + 1)} title="Insert block here" active={dropActive(i + 1)} />
            </div>
          ))}
          {/* The one sentence a newcomer needs on a page that is otherwise a single blue block
              (UX review 09.10., S4-10). Gone once the sketch has a few blocks. */}
          {design.boxes.length <= 2 && (
            <div style={{ opacity: 0.55, fontSize: 12.5, padding: '14px 12px 0', maxWidth: 560, lineHeight: 1.5 }}>
              Construct sketch from named blocks. Click a block to edit it; + inserts a block.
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
        />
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
  registerRef,
  onPress,
  onStartEdit,
  onRename,
  onEndEdit,
  onStartResize,
}: {
  box: DesignBox
  index: number
  pxPerUnit: number
  selected: boolean
  editing: boolean
  dimmed: boolean
  registerRef: (el: HTMLDivElement | null) => void
  onPress: (e: React.MouseEvent) => void
  onStartEdit: () => void
  onRename: (name: string) => void
  onEndEdit: () => void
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
      title={box.name}
      style={{
        position: 'relative',
        width,
        height: BOX_HEIGHT,
        background: fill,
        color: readableText(fill),
        opacity: dimmed ? 0.4 : 1,
        borderRadius: 4,
        border: selected ? '2px solid #ffffff' : '2px solid rgba(0,0,0,0.25)',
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
        <BoxNameInput initial={box.name} onCommit={onRename} onEndEdit={onEndEdit} />
      ) : (
        <span style={{ padding: '0 8px', fontSize: 12, fontWeight: 600, whiteSpace: 'nowrap', textOverflow: 'ellipsis', overflow: 'hidden' }}>
          {arrow && box.direction === 'reverse' ? arrow : ''}
          {box.name}
          {arrow && box.direction === 'forward' ? arrow : ''}
        </span>
      )}
      {/* Right-edge resize grip */}
      <div
        onMouseDown={onStartResize}
        title="Drag to resize"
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
}: {
  initial: string
  onCommit: (name: string) => void
  onEndEdit: () => void
}) {
  // The typed value. A ref, not state: the field stays UNCONTROLLED (`defaultValue`), so tracking
  // it costs no re-render per keystroke. `null` = never edited, which must not overwrite the name.
  const typed = useRef<string | null>(null)
  const settled = useRef(false)
  const commit = (value: string | null) => {
    if (settled.current) return
    settled.current = true
    if (value != null) onCommit(value.trim() || initial)
  }
  useEffect(() => () => commit(typed.current), [])
  return (
    <input
      className="field-bare"
      autoFocus
      defaultValue={initial}
      // FB-22: preselect the whole name so a double-click + type replaces it directly,
      // no manual clearing first.
      onFocus={(e) => e.target.select()}
      onChange={(e) => {
        typed.current = e.target.value
      }}
      onBlur={(e) => {
        commit(e.target.value)
        onEndEdit()
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
        if (e.key === 'Escape') {
          settled.current = true // cancel: nothing is written, here or on unmount
          onEndEdit()
        }
      }}
      onMouseDown={(e) => e.stopPropagation()}
      style={{ width: '90%', font: '12px system-ui', textAlign: 'center', border: 'none', borderRadius: 2, padding: '2px 3px' }}
      aria-label="Block name"
    />
  )
}

// ---- the "+" affordance between/around boxes (also the reorder drop indicator) ----

function InsertHandle({ onClick, title, active }: { onClick: () => void; title: string; active?: boolean }) {
  return (
    <button
      type="button"
      title={title}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={onClick}
      style={{
        width: active ? 6 : 20,
        height: BOX_HEIGHT,
        margin: '0 2px',
        border: 'none',
        borderRadius: 4,
        background: active ? '#4a90d9' : 'transparent',
        color: '#9fb2c8',
        cursor: 'pointer',
        fontSize: 18,
        lineHeight: 1,
        flex: '0 0 auto',
        transition: 'width 80ms, background 80ms',
      }}
      onMouseEnter={(e) => {
        if (!active) e.currentTarget.style.background = 'rgba(255,255,255,0.08)'
      }}
      onMouseLeave={(e) => {
        if (!active) e.currentTarget.style.background = 'transparent'
      }}
    >
      {active ? '' : '+'}
    </button>
  )
}

// ---- the inspector panel ----

function Inspector({
  box,
  index,
  onPatch,
  onDelete,
}: {
  box: DesignBox
  index: number
  onPatch: (patch: Partial<DesignBox>, coalesceKey?: string) => void
  onDelete: () => void
}) {
  const swatch = box.color ?? colorForIndex(index)
  return (
    <div style={inspectorStyle}>
      <label style={fieldStyle}>
        <span style={labelStyle}>Name</span>
        <input value={box.name} onChange={(e) => onPatch({ name: e.target.value }, `name:${box.id}`)} style={inputStyle} />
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
      <label style={{ ...fieldStyle, flex: 1, minWidth: 160 }}>
        <span style={labelStyle}>Note</span>
        <input value={box.note ?? ''} onChange={(e) => onPatch({ note: e.target.value || undefined }, `note:${box.id}`)} style={inputStyle} />
      </label>
      <button type="button" onClick={onDelete} style={deleteBtnStyle} title="Delete block">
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
const titleInputStyle: CSSProperties = {
  flex: 1,
  background: 'transparent',
  border: '1px solid transparent',
  borderRadius: 4,
  color: '#e8ecf2',
  font: '600 15px system-ui',
  padding: '4px 6px',
}
const trackScrollStyle: CSSProperties = { flex: 1, minHeight: 0, overflowX: 'auto', overflowY: 'auto', padding: TRACK_PAD }
const trackRowStyle: CSSProperties = { display: 'flex', alignItems: 'center', minHeight: BOX_HEIGHT, width: 'max-content' }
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
const deleteBtnStyle: CSSProperties = {
  background: '#5a2530',
  border: '1px solid #8a3546',
  borderRadius: 4,
  color: '#ffd9df',
  cursor: 'pointer',
  font: '13px system-ui',
  padding: '5px 12px',
}
const exportBtnStyle: CSSProperties = {
  height: 26,
  padding: '0 10px',
  border: '1px solid rgba(255,255,255,0.14)',
  borderRadius: 4,
  background: '#0e1116',
  color: '#e8ecf2',
  cursor: 'pointer',
  font: '12px system-ui',
  whiteSpace: 'nowrap',
}
