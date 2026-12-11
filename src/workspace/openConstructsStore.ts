// Live registry of currently open sequence (construct) windows in the Workspace,
// so tool windows opened earlier (Slide map "+ Add construct", Digest plasmid picker)
// immediately see constructs opened, renamed, or closed afterwards.
import { useSyncExternalStore } from 'react'

export interface OpenConstructSummary {
  editorName: string
  title: string
}

let current: readonly OpenConstructSummary[] = []
const listeners = new Set<() => void>()

function sameList(a: readonly OpenConstructSummary[], b: readonly OpenConstructSummary[]): boolean {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) {
    if (a[i].editorName !== b[i].editorName || a[i].title !== b[i].title) return false
  }
  return true
}

export function setOpenConstructs(next: readonly OpenConstructSummary[]): void {
  if (sameList(current, next)) return
  current = next.slice()
  for (const fn of listeners) fn()
}

export function getOpenConstructs(): readonly OpenConstructSummary[] {
  return current
}

export function subscribeOpenConstructs(fn: () => void): () => void {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}

export function useOpenConstructs(): readonly OpenConstructSummary[] {
  return useSyncExternalStore(subscribeOpenConstructs, getOpenConstructs, getOpenConstructs)
}
