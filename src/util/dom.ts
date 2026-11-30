// Tiny shared DOM predicates. Kept out of components so keyboard handlers across the
// app (DocPane capture-keydown guards, DesignEditor focus/undo) agree on what counts
// as "the user is typing in a field" — previously each re-inlined the tagName regex
// with drifting element order.

/** True when `el` is a text-entry control (input/textarea/select or contentEditable),
 *  i.e. a keystroke there is text entry, not an app shortcut. Null-safe. */
export function isEditableTarget(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false
  return /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable
}

/**
 * True when `el` takes TEXT: a text-like input, a textarea, a select or contentEditable. Ctrl+Z and Ctrl+Y there belong to the field. A checkbox, a radio button, a colour or range input and a button are
 * focused by a click as well, but take no text, so a keystroke there is the window's: Ctrl+Z after a click on a checkbox undoes the click (the Designer's "Annotate block").
 */
export function isTextEntryTarget(el: EventTarget | null): boolean {
  if (!isEditableTarget(el)) return false
  const input = el as HTMLInputElement
  return !(input.tagName === 'INPUT' && /^(checkbox|radio|button|submit|reset|color|range|file|image)$/.test(input.type))
}
