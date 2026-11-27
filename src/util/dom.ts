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
