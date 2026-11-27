// One seam for "put the caret in the Quick-open field", so anything on the canvas can hand the
// user over to it without prop-drilling a ref through TopBar.
//
// QuickOpen registers its input while mounted and clears the registration on unmount, because it
// renders NOTHING where the File System Access API and the Electron backend are both unavailable —
// a caller must be able to tell that the field does not exist and offer something else instead of
// appearing to do nothing.

/** Returns whether it actually reached a field — the input may not be in the DOM yet. */
let focusFn: (() => boolean) | null = null

/** Called by QuickOpen: pass a focuser while the field is rendered, null on unmount. */
export function registerQuickOpenFocus(fn: (() => boolean) | null): void {
  focusFn = fn
}

/** Focus the Quick-open field. Returns false when there is no field, so callers can fall back. */
export function focusQuickOpen(): boolean {
  return focusFn ? focusFn() : false
}
