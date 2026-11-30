// Rename mode for something just created: the name field holds the focus and its whole default name is selected, so the
// first keystroke replaces the name. Enter keeps what is there, Escape keeps the default; those two belong to each field's own commit
// rule (the Designer block name commits on blur and on unmount, the design title on every keystroke), so only the start is shared here.
//
// ORDER MATTERS (measured for OVE's annotation dialog, editor/openAnnotationEditor.ts): selecting text in a field that does not hold the
// focus highlights it while typing goes elsewhere. So the focus is taken first, then the text is selected.

/** The part of an `<input>` rename mode needs; a plain object in a node test. */
export interface RenameField {
  focus(): void
  select(): void
  readonly ownerDocument?: { activeElement: unknown } | null
}

/** Put a just-created item's name field into rename mode: focus it, then select its whole name. A missing field does nothing. */
export function startRename(field: RenameField | null | undefined): void {
  if (!field) return
  if (field.ownerDocument?.activeElement !== field) field.focus()
  field.select()
}
