// "Add to assembly" opens the Custom cloning window whenever there is none, not only for the first part ever added: the list outlives the
// window and the session, so a part added to an old list used to join it in silence (reported 25.10.2026: then no assembly window opens).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../ove/selectors', () => ({
  getSlice: () => ({ sequenceData: { sequence: 'ACGT'.repeat(100), circular: true, features: {}, primers: {} } }),
}))

import { addRangeToAssembly } from './addToAssembly'
import { OPEN_CUSTOM_CLONING_EVENT, addAssemblyPart, getAssemblyParts, resetAssemblyPartsCache } from './assemblyParts'

describe('Add to assembly', () => {
  const store = new Map<string, string>()
  let sent: string[]
  beforeEach(() => {
    store.clear()
    sent = []
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) })
    vi.stubGlobal('window', { dispatchEvent: (e: Event) => void sent.push(e.type), toastr: { success: () => undefined, warning: () => undefined } })
    resetAssemblyPartsCache()
  })
  afterEach(() => vi.unstubAllGlobals())

  it('asks for the window with the first part', async () => {
    await addRangeToAssembly('doc-1', 'src', { start: 10, end: 80, name: 'a' })
    expect(sent).toContain(OPEN_CUSTOM_CLONING_EVENT)
  })

  it('asks for it again with every later part, so that a closed window opens', async () => {
    await addRangeToAssembly('doc-1', 'src', { start: 10, end: 80, name: 'a' })
    sent.length = 0
    await addRangeToAssembly('doc-1', 'src', { start: 100, end: 160, name: 'b' })
    expect(getAssemblyParts().map((p) => p.name)).toEqual(['a', 'b'])
    expect(sent).toContain(OPEN_CUSTOM_CLONING_EVENT)
  })

  it('asks for it when the list was kept from an earlier session (the case that was reported)', async () => {
    addAssemblyPart({ name: 'old', sequence: 'ACGTACGTACGTACGTACGT', source: 'earlier session' })
    resetAssemblyPartsCache()
    expect(getAssemblyParts()).toHaveLength(1)
    await addRangeToAssembly('doc-1', 'src', { start: 10, end: 80, name: 'new' })
    expect(sent).toContain(OPEN_CUSTOM_CLONING_EVENT)
  })

  it('does not ask for a window when nothing was added', async () => {
    await addRangeToAssembly('doc-1', 'src', { start: -1, end: -1 })
    expect(sent).toEqual([])
  })
})
