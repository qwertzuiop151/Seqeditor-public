// Every keyboard path the app has, in ONE list — the thing that did not exist until now.
//
// Measured 2026-08-31 (dev/ux-inventory/module-surface-inventory.mjs, finding F7): five shortcuts
// were named across scattered tooltips and one File-menu hint, and no single place listed any of
// them. That is worse here than in most apps, because this one has no menu bar (`showMenuBar={false}`,
// issue #28) — Ctrl+F is not the FAST way to reach Find, it is the ONLY way.
//
// The list is data rather than markup so it can be asserted on: `keyboardPaths.test.ts` checks that
// nothing here collides with a shortcut that was deliberately taken out of the interface
// (`editor/removedHotkeys.ts`), which is how "Ctrl+E reverse-complements and quietly drops your
// features" survived for months.
//
// A KEY THAT IS NAMED HERE MUST ACTUALLY WORK. The bar's Redo button claimed "Ctrl+Y" while OVE
// binds redo to `mod+shift+z` and nothing bound Ctrl+Y at all — an advertised shortcut that did
// nothing, which is the same defect as an unadvertised one wearing the opposite mask. Ctrl+Y is now
// bound by us (Workspace) so the claim is true; both spellings are listed because Windows expects
// the first and OVE ships the second.

export interface KeyboardPath {
  /** As printed, e.g. "Ctrl+Shift+Z". */
  keys: string
  /** What it does, in the user's words (no implementation detail, no "you"). */
  what: string
}

export interface KeyboardGroup {
  title: string
  paths: KeyboardPath[]
}

export const KEYBOARD_PATHS: KeyboardGroup[] = [
  {
    title: 'Modules and windows',
    paths: [
      { keys: 'Ctrl+Shift+P', what: 'Module search; Enter runs the first match' },
      { keys: 'F1', what: 'This window' },
      { keys: 'Ctrl+N', what: 'New sequence' },
      { keys: 'Ctrl+S', what: 'Save the active window' },
      { keys: 'Ctrl+Shift+S', what: 'Save as…' },
      { keys: 'Esc', what: 'Close the active dialog' },
    ],
  },
  {
    title: 'Sequence',
    paths: [
      { keys: 'Ctrl+F', what: 'Find in the active construct' },
      { keys: 'Ctrl+A', what: 'Select the entire sequence' },
      { keys: 'Ctrl+I', what: 'Invert the selection' },
      { keys: 'Ctrl+G', what: 'Go to position' },
      { keys: 'Ctrl+K', what: 'Create a feature from the selection' },
      { keys: 'Ctrl+B', what: 'Move the origin of a circular construct to the caret' },
      { keys: 'Delete', what: 'Delete the selected annotation (with confirmation)' },
    ],
  },
  {
    title: 'Editing',
    paths: [
      { keys: 'Ctrl+C / Ctrl+X / Ctrl+V', what: 'Copy, cut, paste (primers only partly selected are not copied)' },
      { keys: 'Ctrl+Z', what: 'Undo' },
      { keys: 'Ctrl+Y  or  Ctrl+Shift+Z', what: 'Redo' },
    ],
  },
  {
    title: 'Maps',
    paths: [
      { keys: 'Ctrl+scroll', what: 'Zoom the circular or linear map' },
      { keys: 'Shift+scroll', what: 'Scroll an alignment horizontally' },
    ],
  },
]

/** Flat view, for the guard and for anything that needs to look a key up. */
export function allKeyboardPaths(): KeyboardPath[] {
  return KEYBOARD_PATHS.flatMap((g) => g.paths)
}
