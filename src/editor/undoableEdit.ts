// FB-1 — make our custom edits reversible with native Ctrl+Z / Ctrl+Y.
//
// OVE's `updateEditor` dispatches VECTOR_EDITOR_UPDATE with a default
// `meta.disregardUndo: true`, and its vectorEditorMiddleware only auto-records the
// pre-edit sequenceData onto the undo stack when disregardUndo is NOT set. So a raw
// `updateEditor(store, name, { sequenceData })` changes the sequence but BYPASSES the
// undo stack — the FB-1 bug (our reverse-complement, create-primer, and delete ops
// couldn't be undone).
//
// `updateEditor`'s 4th argument (`extraMeta`) is spread over that default meta, so
// passing this overrides `disregardUndo` back to false. The middleware then pushes the
// old { sequenceData, selectionLayer, caretPosition } onto the history `past` exactly
// as it does for OVE's own edits, and native veUndo/veRedo restore it. Pass this as the
// extraMeta for any custom sequenceData mutation that should be undoable.
export const UNDOABLE_EDIT = { disregardUndo: false } as const
