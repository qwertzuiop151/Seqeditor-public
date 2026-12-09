// The small pure rules of a tour run: the words on its card, which steps are there to show, and when a module's tour may start.
import type { TourDef, TourStep } from './tourTypes'

/** "2 of 5". */
export const stepCounter = (index: number, total: number): string => `${index + 1} of ${total}`

/** The blue button reads Next until the last step, where it reads Done. */
export const primaryLabel = (index: number, total: number): string => (index >= total - 1 ? 'Done' : 'Next')

/** "Skip tour" is offered on every step but the last (there, Done ends the tour). */
export const offersSkip = (index: number, total: number): boolean => index < total - 1

/** The steps whose element is on screen; a step without one is left out (a tour never stops at something that is not there). */
export function availableSteps(steps: readonly TourStep[], isThere: (anchor: string) => boolean): TourStep[] {
  return steps.filter((s) => isThere(s.anchor))
}

/** How long what is on screen must stay as it is before a tour counts its steps: a window draws its parts one after the other. */
export const SETTLE_MS = 500
/** The longest a tour waits for the rest of a window, where it waits for nothing in particular. */
export const SETTLE_CAP_MS = 3000

/**
 * Whether the tour of a module window may start now. `present` are the anchors of the tour that are on screen, `stableForMs` is how long that set has been the
 * same, `sinceFirstMs` how long ago the first of them appeared. A tour never starts before one of its elements is there; after that it starts when the window
 * has stopped changing, or, for a tour that waits for an element (`waitFor`), when that element is there (and has settled) or its time is up.
 */
export function readyToStart(def: TourDef, present: readonly string[], stableForMs: number, sinceFirstMs: number): boolean {
  if (present.length === 0) return false
  if (def.waitFor) {
    return present.includes(def.waitFor.anchor) ? stableForMs >= SETTLE_MS : sinceFirstMs >= def.waitFor.upToMs
  }
  return stableForMs >= SETTLE_MS || sinceFirstMs >= SETTLE_CAP_MS
}

/** The anchor word of a tour: its `prefix`, or its id. */
export const anchorPrefixOf = (def: TourDef): string => def.prefix ?? def.id
