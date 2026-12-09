// A request from anywhere in the Custom cloning window to pick a part on the ring: a click on the label of a part (PCR 2) in the title of a junction row, in the section Steps or in the heading of a junction card
// brings up the card of that part, the detail window that holds its full name. A module store like shownJunction.ts: the labels stand in the plan, the pick lives in the parts column. Part ids are unique across
// windows (assemblyList.ts), so a request is answered by the one window whose list holds the part.
import { useSyncExternalStore } from 'react'

let request: { partId: string; seq: number } | null = null
const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** Asks the window whose list holds the part to pick it (its card is shown under the ring). */
export function requestPickPart(partId: string) {
  request = { partId, seq: (request?.seq ?? 0) + 1 }
  listeners.forEach((l) => l())
}

/** The newest request, or null; `seq` changes with every request, also with one for the same part. */
export const usePickRequest = (): { partId: string; seq: number } | null =>
  useSyncExternalStore(
    subscribe,
    () => request,
    () => null,
  )
