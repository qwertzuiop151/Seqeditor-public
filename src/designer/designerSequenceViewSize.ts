// The height of the sequence view in the lower part of a Designer window, and how it is remembered (issue #219, 29.11.2026: the divider between the strip of blocks and the view is draggable, the
// size stays). A remembered height is a WISH; what is applied is the wish within what the CURRENT window leaves (ui/resizableBox.ts says why): the window keeps its title, its strip of blocks and the edit
// row, the view keeps a floor. With no wish the view takes the lower half. Pure apart from the two storage functions, so the rule is tested without a window.
import { readJSON, writeJSON } from '../util/localStore'

export const SEQUENCE_VIEW_HEIGHT_KEY = 'seqeditor.designer.sequenceViewHeight.v1'
/** The smallest height of the view: two rows of bases and their annotations. */
export const MIN_SEQUENCE_VIEW_HEIGHT = 120
/** What the window keeps above the view: its title, the strip of blocks and the edit row of the selected block. */
export const MIN_TOP_OF_THE_WINDOW = 230
/** The height used before the window has been measured (the first render). */
export const UNMEASURED_SEQUENCE_VIEW_HEIGHT = 300

/**
 * The height the view is drawn with in a window `windowHeight` px high: the wish (null: the lower half), at least the floor, at most what the window leaves under its top. The floor wins over the
 * ceiling: in a window too low for both the view keeps its floor. A window that is not measured yet (0) takes the wish as it is.
 */
export function sequenceViewHeight(wish: number | null, windowHeight: number): number {
  if (!windowHeight) return Math.round(wish ?? UNMEASURED_SEQUENCE_VIEW_HEIGHT)
  const ceiling = Math.max(MIN_SEQUENCE_VIEW_HEIGHT, windowHeight - MIN_TOP_OF_THE_WINDOW)
  const want = wish ?? windowHeight / 2
  return Math.round(Math.max(MIN_SEQUENCE_VIEW_HEIGHT, Math.min(ceiling, want)))
}

/** The remembered height, or null where none is remembered (or what is stored is no height). */
export function readSequenceViewWish(): number | null {
  const stored = readJSON<unknown>(SEQUENCE_VIEW_HEIGHT_KEY, null)
  return typeof stored === 'number' && Number.isFinite(stored) && stored > 0 ? stored : null
}

export function writeSequenceViewWish(height: number): void {
  writeJSON(SEQUENCE_VIEW_HEIGHT_KEY, Math.round(height))
}
