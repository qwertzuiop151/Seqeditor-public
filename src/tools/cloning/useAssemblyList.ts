// The list of parts of the Custom cloning window a component is in (issue #242): the window provides it, and every part of the window that reads or changes the parts takes it from here, so that two windows
// never share a list. A component rendered outside a window (a test of the column alone) acts on the list of the window used last, which is the old door's target (assemblyList.targetAssemblyList).
import { createContext, useContext } from 'react'
import { targetAssemblyList, type AssemblyList } from './assemblyList'

export const AssemblyListContext = createContext<AssemblyList | null>(null)

export function useAssemblyList(): AssemblyList {
  return useContext(AssemblyListContext) ?? targetAssemblyList()
}
