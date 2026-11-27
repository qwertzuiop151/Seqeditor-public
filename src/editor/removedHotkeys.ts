// OVE commands that were REMOVED from the interface but whose keyboard shortcut still fires.
//
// FOUND 2026-08-31, while picking a key for the module search — which is the only reason it was
// found at all. OVE binds hotkeys from its COMMAND table, not from its menus:
//
//   getCommandHotkeys(commands)        // every command that declares a `hotkey`
//   getCommandHotkeyHandlers(commands) // runs it unless isHidden / isDisabled
//
// Menu filtering therefore removes the ENTRY and leaves the KEY. And this app has no menu bar at
// all (`showMenuBar={false}`, issue #28), so for every OVE command the hotkey is now the ONLY way
// in — a surface nobody had looked at. Three of them are commands that were taken out on purpose:
//
//   Ctrl+E        reverseComplementSelection  — removed BL-24 because it SILENTLY DROPS every
//                                               feature crossing the selection boundary. That is
//                                               A project rule, and the feature-preserving
//                                               replacement is on the selection right-click.
//   Ctrl+Shift+P  simulatePCR                 — removed 2026-07-27 (a better
//                                               script exists). Our src/tools/pcr is verified against a
//                                               Biopython reference; two answers to one question is
//                                               what a project rule exists to prevent.
//   Ctrl+Shift+D  simulateDigestion           — removed with it; the digest modules replace it.
//
// Neither is hidden on a DNA construct: `simulatePCR.isHidden` is `isProtein(props)` and
// `reverseComplementSelection.isHidden` is `props.readOnly || isProtein(props)`. So on an ordinary
// plasmid, in the focused window, the key runs the command.
//
// WHY A CAPTURE-PHASE SWALLOW AND NOT A PATCH: the same seam Ctrl+F and Ctrl+A already use
// (`useCaptureKeydown` → `stopImmediatePropagation`). It needs no patch-package edit, so it cannot
// become a stale patch that `git pull` fails to reapply (issue #38), and it is testable as a pure
// predicate here.
//
// A REMOVED COMMAND IS NOT A FREE KEY — it is a key that must be taken deliberately. Ctrl+Shift+P
// is now the module search (see workspace/Workspace.tsx): claiming it both gives the app the
// conventional command-palette shortcut and closes this backdoor, which is the only reason to
// prefer it over an unused letter.

/** One shortcut that must not reach OVE, and what happened to the key. */
export interface RemovedHotkey {
  /** Human form, as the help window prints it. */
  keys: string
  /** OVE's command id. */
  cmd: string
  /** Why the command was taken out of the interface. */
  reason: string
  /**
   * What the key does NOW, when it was reclaimed rather than left dead.
   *
   * The distinction is not cosmetic and the guard depends on it: a dead key must appear nowhere in
   * the help window, while a reclaimed one MUST appear there — under its new job. Ctrl+Shift+P is
   * the case that forced the field into existence.
   */
  reclaimedBy?: string
}

export const REMOVED_HOTKEYS: RemovedHotkey[] = [
  {
    keys: 'Ctrl+E',
    cmd: 'reverseComplementSelection',
    reason:
      'drops features crossing the selection boundary; the feature-preserving reverse complement is on the selection right-click',
  },
  {
    keys: 'Ctrl+Shift+P',
    cmd: 'simulatePCR',
    reason: 'replaced by the PCR specificity module',
    reclaimedBy: 'the module search',
  },
  { keys: 'Ctrl+Shift+D', cmd: 'simulateDigestion', reason: 'replaced by the digest modules' },
]

/** The key part of a KeyboardEvent this module cares about. */
export interface KeyChord {
  key: string
  ctrlKey?: boolean
  metaKey?: boolean
  shiftKey?: boolean
  altKey?: boolean
}

/**
 * Does this keystroke belong to a command that was removed from the interface?
 *
 * Matched on `key` case-insensitively, because Shift changes it: Ctrl+Shift+P arrives as 'P'.
 * Alt is excluded rather than ignored — OVE binds `ctrl+option+…` for the font toggles and those
 * are live, wanted commands.
 */
export function isRemovedHotkey(e: KeyChord): boolean {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return false
  const k = e.key.toLowerCase()
  if (!e.shiftKey) return k === 'e'
  return k === 'p' || k === 'd'
}
