// Stands in for SeqAligner's Zustand store so its AlignmentPanel can run here UNCHANGED apart from
// this one import. Same hook name, same fields — a React context instead of a Zustand `create()`.
//
// This is the honest shape of the port's state question: the panel reads the store exactly once
// (`const { … } = useStore()`), so the coupling is a single seam, not a hundred call sites. What it
// does NOT answer is where those fields would live in SeqEditor for real — that is the window's
// own state, and it is a decision for the real implementation, not for a look-and-feel comparison.
import { createContext, useContext, type ReactNode } from 'react'
import type { Alignment, Sequence } from './types'

export interface AlignmentStore {
  alignments: Alignment[]
  activeAlignmentId: string | null
  sequences: Sequence[]
  setActiveAlignmentId: (id: string) => void
  removeAlignment: (id: string) => void
  setShowAlignmentPanel: (show: boolean) => void
}

const Ctx = createContext<AlignmentStore | null>(null)

export function AlignmentStoreProvider({ value, children }: { value: AlignmentStore; children: ReactNode }) {
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useStore(): AlignmentStore {
  const v = useContext(Ctx)
  if (!v) throw new Error('AlignmentStoreProvider missing')
  return v
}
