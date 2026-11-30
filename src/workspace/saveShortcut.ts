// Ctrl+S / Ctrl+Shift+S for the windows whose keys OVE does not own.
//
// In a sequence window OVE binds Ctrl+S itself and calls the pane's onSave (the workspace's doSave).
// A design window has no OVE editor, so nothing answered the key there, while the help window
// (keyboardPaths.ts) promised "Ctrl+S: Save the active window" (Designer review 29.11.2026, B1).
// The workspace's capture listener asks this function and then runs the SAME doSave / doSaveAs the
// top-bar Save and File > Save as use: one save path, no second one for the key.

/** The window kinds whose Ctrl+S the workspace answers (a sequence window's belongs to OVE). The Custom cloning and Golden Gate windows joined with their files (2026-11-29). */
export const WORKSPACE_SAVE_KEY_KINDS: ReadonlySet<string> = new Set(['design', 'custom-cloning', 'golden-gate'])

export interface SaveKeyEvent {
  key: string
  ctrlKey: boolean
  metaKey: boolean
  altKey: boolean
  shiftKey: boolean
}

/** 'save' for Ctrl+S, 'saveAs' for Ctrl+Shift+S, null when the key is not a save key for this window. */
export function saveShortcutFor(e: SaveKeyEvent, focusedKind: string | null | undefined): 'save' | 'saveAs' | null {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return null
  if (e.key.toLowerCase() !== 's') return null
  if (!focusedKind || !WORKSPACE_SAVE_KEY_KINDS.has(focusedKind)) return null
  return e.shiftKey ? 'saveAs' : 'save'
}
