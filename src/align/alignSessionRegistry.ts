// Where the Workspace finds an open alignment window's session. The window registers a getter under
// its PAYLOAD object — the one object both sides hold (Workspace keeps it in `toolPayloads`, the view
// receives it as a prop) — so neither needs the other's ids. WeakMap: a closed window's entry goes
// with its payload.
//
// The Workspace also LISTENS for the registration: that is the moment the window's content exists
// (a reopened .seqaln has its reads, a new window is empty), and so the moment to record the clean
// baseline the close guard compares against.
import type { AlignSession } from './alignSession'

const getters = new WeakMap<object, () => AlignSession>()
let onRegister: ((payload: object) => void) | null = null

export function registerAlignSession(payload: object, get: () => AlignSession): () => void {
  getters.set(payload, get)
  onRegister?.(payload)
  return () => {
    if (getters.get(payload) === get) getters.delete(payload)
  }
}

export function alignSessionOf(payload: unknown): AlignSession | null {
  if (!payload || typeof payload !== 'object') return null
  return getters.get(payload)?.() ?? null
}

/** The Workspace's hook into registrations (one listener: there is one Workspace). */
export function onAlignSessionRegistered(fn: ((payload: object) => void) | null): void {
  onRegister = fn
}
