// The overhang systems of the Golden Gate window and the one chosen. Both live in the store of overhangSystems.ts (localStorage, announced by an event) and the window only FOLLOWS it:
// the chosen id is read from the store on every render and is never kept as a second copy in the window's state (it was: `useState(getSelectedSystemId)` beside the stored value, and
// every choice wrote both). Choosing a system is writing it there (`setSelectedSystemId`); whatever changes the store, this window included, is shown.
import { useEffect, useState, useSyncExternalStore } from 'react'
import { getAllSystems, getSelectedSystemId, subscribeToSystems, type OverhangSystem } from './overhangSystems'

export function useSystems(): { systems: OverhangSystem[]; systemId: string } {
  const [systems, setSystems] = useState(getAllSystems)
  useEffect(() => subscribeToSystems(() => setSystems(getAllSystems())), [])
  const systemId = useSyncExternalStore(subscribeToSystems, getSelectedSystemId)
  return { systems, systemId }
}
