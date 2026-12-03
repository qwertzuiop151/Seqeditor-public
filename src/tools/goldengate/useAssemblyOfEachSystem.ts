// What the user has put together in the Modular cloning window is the assembly OF ONE OVERHANG SYSTEM: the parts chosen under GreenGate fit the overhangs of GreenGate and mean nothing under
// GreenBraid, so each system holds its own chosen parts and its own product name (issue #226, 03.12.2026). Before, the window held ONE list that went with the user through every change of the
// system; the parts that did not belong to the new system stayed chosen and were listed under its ring. Choosing a system again brings back what was chosen under it.
//
// The assemblies are kept by the id of the system, in the window's state: a system edited in the window keeps its id and so its assembly; a window opened from a file starts with the
// assembly of the file under the id of the file's system.
import { useCallback, useState } from 'react'
import type { ChosenPart } from './chosenParts'

/** What the window holds for one system. */
export interface AssemblyOfASystem {
  parts: ChosenPart[]
  productName: string
}

const NOTHING: AssemblyOfASystem = { parts: [], productName: '' }

type Update<T> = T | ((was: T) => T)
const resolve = <T,>(update: Update<T>, was: T): T => (typeof update === 'function' ? (update as (w: T) => T)(was) : update)

/** The chosen parts and the product name of the system `systemId`, and their setters; every other system keeps what it holds. `opening` is the assembly the window opens with, under `systemId`. */
export function useAssemblyOfEachSystem(systemId: string, opening: AssemblyOfASystem) {
  const [bySystem, setBySystem] = useState<Record<string, AssemblyOfASystem>>(() => ({ [systemId]: opening }))
  const here = bySystem[systemId] ?? NOTHING
  const setSelected = useCallback(
    (update: Update<ChosenPart[]>) =>
      setBySystem((all) => {
        const was = all[systemId] ?? NOTHING
        const parts = resolve(update, was.parts)
        return parts === was.parts ? all : { ...all, [systemId]: { ...was, parts } }
      }),
    [systemId],
  )
  const setProductName = useCallback(
    (update: Update<string>) =>
      setBySystem((all) => {
        const was = all[systemId] ?? NOTHING
        const productName = resolve(update, was.productName)
        return productName === was.productName ? all : { ...all, [systemId]: { ...was, productName } }
      }),
    [systemId],
  )
  return { selected: here.parts, setSelected, productName: here.productName, setProductName }
}
