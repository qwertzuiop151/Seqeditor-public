// Two parts taken from the same bases, one from a circular document and one from a linear one, keep their own flag across a restart (whole-app review stage 2, package 6: core EXTRA-1, cc2-08, cui1-11).
// The sources were stored once each under a key made of the bases alone, so the second part's flag replaced the first's: after the restart both read the topology of the LAST of them, a part across the origin
// of the circular one was refused ("the template of A does not carry the part at the given position"), and a part that does not cross it planned with a template that had lost its second binding site.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { addAssemblyPart, getAssemblyParts, resetAssemblyPartsCache, sourceKey } from './assemblyParts'
import { prepareParts } from './prepareParts'
import { ALL_SITES, randomDna } from './cloningTestSequences'

describe('parts of one source with different topology', () => {
  const store = new Map<string, string>()
  beforeEach(() => {
    store.clear()
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    })
    resetAssemblyPartsCache()
  })
  afterEach(() => vi.unstubAllGlobals())

  const src = randomDna(2000, 301, ALL_SITES)
  // A crosses the origin of the circular source, B lies inside the same bases read as a linear molecule
  const across = src.slice(1900) + src.slice(0, 100)

  it('each part has its own flag after a restart, and the template check passes for both', () => {
    addAssemblyPart({ name: 'A', sequence: across, source: 'x: 1901-100', template: { sequence: src, circular: true, start: 1900 } })
    addAssemblyPart({ name: 'B', sequence: src.slice(300, 500), source: 'x: 301-500', template: { sequence: src, circular: false, start: 300 } })
    const before = getAssemblyParts().map((p) => p.template?.circular)
    expect(before).toEqual([true, false])
    resetAssemblyPartsCache()
    const back = getAssemblyParts()
    expect(back.map((p) => p.template?.circular)).toEqual([true, false])
    expect(back.map((p) => p.template?.start)).toEqual([1900, 300])
    const check = prepareParts(back.map((p) => ({ id: p.id, name: p.name, sequence: p.sequence, template: p.template })))
    expect('failed' in check ? check.reason : '').toBe('')
  })

  it('the same bases are stored once for each topology, and once for parts of the same topology', () => {
    addAssemblyPart({ name: 'A', sequence: across, source: 'x', template: { sequence: src, circular: true, start: 1900 } })
    addAssemblyPart({ name: 'A2', sequence: src.slice(500, 600), source: 'x', template: { sequence: src, circular: true, start: 500 } })
    addAssemblyPart({ name: 'B', sequence: src.slice(300, 500), source: 'x', template: { sequence: src, circular: false, start: 300 } })
    const stash = JSON.parse(store.get('seqeditor.assembly.sources.v1') ?? '{}') as Record<string, { circular: boolean }>
    expect(Object.keys(stash).sort()).toEqual([sourceKey(src), sourceKey(src, false)].sort())
    expect(stash[sourceKey(src)].circular).toBe(true)
    expect(stash[sourceKey(src, false)].circular).toBe(false)
  })

  it('a source stored the way the version before stored it (one key of the bases, whatever its topology) is still read', () => {
    store.set('seqeditor.assembly.sources.v1', JSON.stringify({ [sourceKey(src)]: { sequence: src, circular: false } }))
    store.set('seqeditor.assembly.parts.v1', JSON.stringify([{ id: 'p1', name: 'B', sequence: src.slice(300, 500), source: 'x', tk: sourceKey(src), ts: 300, tc: false }]))
    resetAssemblyPartsCache()
    expect(getAssemblyParts()[0].template).toEqual({ sequence: src, circular: false, start: 300 })
  })

  it('a list saved by that version, where both parts shared the flag of the last one, reads each part with the flag it was added with', () => {
    store.set('seqeditor.assembly.sources.v1', JSON.stringify({ [sourceKey(src)]: { sequence: src, circular: false } }))
    store.set(
      'seqeditor.assembly.parts.v1',
      JSON.stringify([
        { id: 'p1', name: 'A', sequence: across, source: 'x', tk: sourceKey(src), ts: 1900, tc: true },
        { id: 'p2', name: 'B', sequence: src.slice(300, 500), source: 'x', tk: sourceKey(src), ts: 300, tc: false },
      ]),
    )
    resetAssemblyPartsCache()
    expect(getAssemblyParts().map((p) => p.template?.circular)).toEqual([true, false])
  })
})
