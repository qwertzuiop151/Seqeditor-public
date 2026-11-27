// The list of parts at its edges (assemblyParts.ts): the last part cannot be moved down and the first cannot be moved up, the largest source that is kept as a PCR template is kept and one base more is
// not, and a restart keeps the counter ahead of every id there is. Found by the mutation test of the Custom cloning core (stage 2, level D): each of these edges moved by one was seen by no unit test.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MAX_TEMPLATE_BASES, addAssemblyPart, getAssemblyParts, moveAssemblyPart, removeAssemblyPart, renameAssemblyPart, resetAssemblyPartsCache, sourceKey, uniqueName } from './assemblyParts'

describe('the list of parts at its edges', () => {
  const store = new Map<string, string>()
  beforeEach(() => {
    store.clear()
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) })
    resetAssemblyPartsCache()
  })
  afterEach(() => vi.unstubAllGlobals())

  it('the last part moved down, and the first moved up, stay where they are: the list is not changed', () => {
    const a = addAssemblyPart({ name: 'a', sequence: 'ACGT', source: '' })
    const b = addAssemblyPart({ name: 'b', sequence: 'ACGT', source: '' })
    moveAssemblyPart(b.id, 1)
    moveAssemblyPart(a.id, -1)
    expect(getAssemblyParts().map((p) => p.name)).toEqual(['a', 'b'])
    expect(getAssemblyParts()).toHaveLength(2)
  })

  it('the largest source is kept as the template of a part, one base more is not', () => {
    const big = (n: number) => ({ sequence: 'A'.repeat(n), circular: true, start: 0 })
    expect(addAssemblyPart({ name: 'at the limit', sequence: 'ACGT', source: '', template: big(MAX_TEMPLATE_BASES) }).template?.sequence.length).toBe(MAX_TEMPLATE_BASES)
    expect(addAssemblyPart({ name: 'over the limit', sequence: 'ACGT', source: '', template: big(MAX_TEMPLATE_BASES + 1) }).template).toBeUndefined()
  })

  it('a linear source and a circular one of the same bases are two sources: the key of a circular one is the key it always had', () => {
    const bases = 'ACGTTGCAAGGCTT'
    expect(sourceKey(bases)).toBe(sourceKey(bases, true))
    expect(sourceKey(bases, false)).toBe(`${sourceKey(bases, true)}:linear`)
    expect(sourceKey(bases)).toMatch(/^14:[0-9a-z]+$/)
  })

  it('the second part of a name is called "(2)", and renaming a part to its own name changes nothing', () => {
    expect(uniqueName('x', ['x'])).toBe('x (2)')
    const a = addAssemblyPart({ name: 'a', sequence: 'ACGT', source: '' })
    renameAssemblyPart(a.id, 'a')
    expect(getAssemblyParts().map((p) => p.name)).toEqual(['a'])
  })

  it('removing a part keeps the others, and after a restart a new part gets an id no stored part has', () => {
    const a = addAssemblyPart({ name: 'a', sequence: 'ACGT', source: '' })
    const b = addAssemblyPart({ name: 'b', sequence: 'ACGT', source: '' })
    const c = addAssemblyPart({ name: 'c', sequence: 'ACGT', source: '' })
    removeAssemblyPart(b.id)
    expect(getAssemblyParts().map((p) => p.name)).toEqual(['a', 'c'])
    resetAssemblyPartsCache()
    const d = addAssemblyPart({ name: 'd', sequence: 'ACGT', source: '' })
    expect(new Set([a.id, c.id, d.id]).size).toBe(3)
  })
})
