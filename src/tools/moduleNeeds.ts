// What a module acts on, and why it is greyed out — ONE declaration, both answers.
//
// 2026-08-31: at the moment it is rather random when things are greyed out, and
// the user cannot tell why, or which conditions would have to be met. Two
// separate things were missing, and they are separate on purpose:
//
//   `target` — WHAT the module works on, stated even when it is available: a construct, a selected
//              range, a coding region, several constructs, a folder. This is the sentence a user
//              needs BEFORE clicking, and no amount of enabling/disabling conveys it.
//   `gate`   — what must be true to launch it. This is the only thing that decides the greyed-out
//              state, and the reason text is derived from it HERE, so a module cannot be disabled
//              for a reason nobody wrote down (the message names the condition that
//              was actually tested).
//
// The two are deliberately not one field. A module can act on "two or more constructs" while
// needing only one open to launch (the comparator picks the rest inside its own window), and
// collapsing that into a single value would force one of the two statements to be a lie.
//
// The gate is coarse ON PURPOSE — a construct, a selection, nothing. Finer conditions that some
// modules really have (a coding region under the selection; at least three unambiguous bases) stay
// run-time refusals with their own wording: they need the annotations, they would have to be
// recomputed on every render of the menu, and a module the user can OPEN and be told "no CDS here"
// is more useful than one greyed out with no way to find out why. What the target line does is make
// that refusal predictable instead of surprising — "a selected range inside a coding region" says
// what to aim for before the click.

/** What must hold before a module can be launched. */
export type ModuleGate =
  /** Nothing — it can run with an empty workspace (it generates or searches folders). */
  | 'none'
  /** A focused sequence window. */
  | 'construct'
  /** A focused sequence window with a range selected in it. */
  | 'selection'

export interface ModuleNeeds {
  /**
   * A short noun phrase in the user's words, shown beside the module: "a construct",
   * "a selected range", "two or more constructs". Never our implementation, never
   * "you"/"your", and never a restatement of the module's own name.
   */
  target: string
  gate: ModuleGate
}

/** What the app can see about the focused window when a module is offered. */
export interface ModuleAvailability {
  /** A sequence window has focus. */
  hasConstruct: boolean
  /** That window has a RANGE selected (a bare caret is not a selection). */
  hasSelection: boolean
}

/**
 * Why this module cannot run right now, as a sentence, or null when it can.
 *
 * Phrased as the step that WOULD make it available, because "needs a selection" tells someone who
 * already knows the app nothing it did not know, while "Select a stretch of sequence first" is an
 * instruction. Unpersonal, as every other user-facing string here.
 */
export function moduleUnavailableReason(gate: ModuleGate, state: ModuleAvailability): string | null {
  if (gate === 'none') return null
  if (!state.hasConstruct) return 'Open a construct first'
  if (gate === 'selection' && !state.hasSelection) return 'Select a region first'
  return null
}

/**
 * The one line a row shows about its own preconditions: what it acts on, or — when it cannot run —
 * what is missing. Never both: an unavailable module's target is still visible in its tooltip, and
 * a row that says two things at once says neither.
 */
export function moduleNeedsLabel(needs: ModuleNeeds, reason: string | null): string {
  return reason ?? needs.target
}
