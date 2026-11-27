// A window can CLAIM file drops for itself (issue #113).
//
// The workspace takes every file drop on the canvas in the CAPTURE phase, and that is deliberate:
// OVE's per-editor dropzone otherwise activates and gets stuck in `isDragActive`. The side effect
// is that a drop can never reach a handler INSIDE a window — dropping .ab1 reads on the alignment
// window ran them through "open as a construct" instead of adding them as reads, which is what got
// reported.
//
// So a window that wants the files says so with one attribute, and the workspace reads that same
// attribute through this one predicate before deciding to swallow the event. One expression, two
// consumers — the alternative is a list of selectors kept in two places, which is how the next
// window that claims a drop gets silently ignored.
export const FILE_DROP_CLAIM = 'data-file-drop'

/** Does the drop land inside a window that handles files itself? */
export function claimsFileDrop(target: EventTarget | null): boolean {
  // Duck-typed rather than `instanceof Element`: this predicate decides whether a drop is swallowed,
  // and `Element` is not defined in the node test environment — an `instanceof` against a missing
  // global does not return false, it throws, inside a drag handler where nobody would see it.
  const el = target as Element | null
  return typeof el?.closest === 'function' && !!el.closest(`[${FILE_DROP_CLAIM}]`)
}

/** True for a drag carrying files — a text/annotation drag inside the app must pass through. */
export function isFileDrag(e: { dataTransfer?: DataTransfer | null }): boolean {
  return !!e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files')
}
