// Which junction the ring of the parts shows at the moment (the seam that is picked, or pointed at for a moment), by the place of the part it follows, and a request to bring the row of that junction into view.
// Three things read it: the row of that junction in the plan (a light ground and a bar at its left edge: JunctionLines.tsx), its field in front of the title (the same field as the one on the ring), and the line that
// joins the field of the seam on the ring to the field in the plan (JunctionConnector.tsx). A store of its own and not state of the view: the plan is heavy (a sequence view per junction), and a row subscribes to
// ITS answer only, a boolean, so that a seam under the pointer re-renders one frame and not the plan.
import { useSyncExternalStore } from 'react'

let shown: number | null = null
let reveal: { afterPart: number; seq: number } | null = null
const listeners = new Set<() => void>()
const notify = () => listeners.forEach((l) => l())

export const getShownJunction = (): number | null => shown
export const subscribeShownJunction = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** The junction after the part at this place of the list is the one shown, or none (null). */
export function setShownJunction(afterPart: number | null) {
  if (shown === afterPart) return
  shown = afterPart
  notify()
}

/** Asks the row of the junction after this part to come into view (a seam was picked, not only pointed at). */
export function revealJunction(afterPart: number) {
  reveal = { afterPart, seq: (reveal?.seq ?? 0) + 1 }
  notify()
}

/** Whether the junction after the part `afterPart` is the shown one: a primitive, so that a row re-renders only when its own answer changes. */
export const useIsShownJunction = (afterPart: number | undefined): boolean =>
  useSyncExternalStore(
    subscribeShownJunction,
    () => afterPart !== undefined && shown === afterPart,
    () => false,
  )

/** The number of the request that asked the row of this junction to come into view; 0 where no request is for it (it changes only for the row the request is meant for). */
export const useRevealRequest = (afterPart: number | undefined): number =>
  useSyncExternalStore(
    subscribeShownJunction,
    () => (afterPart !== undefined && reveal?.afterPart === afterPart ? reveal.seq : 0),
    () => 0,
  )

/** The shown junction itself, for the one component that joins the two fields (the connector). */
export const useShownJunction = (): number | null =>
  useSyncExternalStore(subscribeShownJunction, getShownJunction, () => null)
