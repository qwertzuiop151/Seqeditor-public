// The list of parts a user collects: order, unique names, persistence.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { addAssemblyPart, clearAssemblyParts, getAssemblyParts, moveAssemblyPart, moveAssemblyPartTo, removeAssemblyPart, renameAssemblyPart, resetAssemblyPartsCache, reverseAssemblyPart, reversedPart, uniqueName } from './assemblyParts'
import { planCloning } from './planCloning'
import { ALL_SITES, randomDna } from './cloningTestSequences'
import { isFailure } from './cloningTypes'
import { revComp } from '../../util/dna'
import { memoryStorage } from '../../enzymes/localStorageMock'

describe('assembly parts', () => {
  const store = new Map<string, string>()
  beforeEach(() => {
    store.clear()
    vi.stubGlobal('localStorage', memoryStorage(store))
    resetAssemblyPartsCache()
  })
  afterEach(() => vi.unstubAllGlobals())

  it('keeps the order, makes names unique, upper-cases the bases', () => {
    addAssemblyPart({ name: 'GFP', sequence: 'acgt', source: 'x' })
    addAssemblyPart({ name: 'GFP', sequence: 'ggcc', source: 'x' })
    addAssemblyPart({ name: 'NOS', sequence: 'ttaa', source: 'y' })
    expect(getAssemblyParts().map((p) => p.name)).toEqual(['GFP', 'GFP (2)', 'NOS'])
    expect(getAssemblyParts()[0].sequence).toBe('ACGT')
  })

  it('moves a part to a place of the list (drag and drop on the ring): the place it has once it is there, nothing for a place that is none', () => {
    const ids = ['a', 'b', 'c', 'd'].map((name) => addAssemblyPart({ name, sequence: 'ACGT', source: '' }).id)
    const order = () => getAssemblyParts().map((p) => p.name).join('')
    moveAssemblyPartTo(ids[0], 2)
    expect(order()).toBe('bcad')
    moveAssemblyPartTo(ids[3], 0)
    expect(order()).toBe('dbca')
    moveAssemblyPartTo(ids[3], 0) // where it is
    moveAssemblyPartTo(ids[2], 9) // no such place
    moveAssemblyPartTo(ids[2], -1)
    moveAssemblyPartTo('unknown', 1)
    expect(order()).toBe('dbca')
  })

  it('moves a part one place, renames without clashing, removes, clears', () => {
    const a = addAssemblyPart({ name: 'a', sequence: 'ACGT', source: '' })
    const b = addAssemblyPart({ name: 'b', sequence: 'ACGT', source: '' })
    moveAssemblyPart(b.id, -1)
    expect(getAssemblyParts().map((p) => p.name)).toEqual(['b', 'a'])
    moveAssemblyPart(b.id, -1) // already first: nothing moves
    expect(getAssemblyParts().map((p) => p.name)).toEqual(['b', 'a'])
    renameAssemblyPart(a.id, 'b')
    expect(getAssemblyParts().map((p) => p.name)).toEqual(['b', 'b (2)'])
    removeAssemblyPart(b.id)
    expect(getAssemblyParts().map((p) => p.name)).toEqual(['b (2)'])
    clearAssemblyParts()
    expect(getAssemblyParts()).toEqual([])
  })

  it('survives a restart: the list is read back from storage, and new ids do not collide with stored ones', () => {
    addAssemblyPart({ name: 'a', sequence: 'ACGT', source: 'one' })
    addAssemblyPart({ name: 'b', sequence: 'GGCC', source: 'two' })
    resetAssemblyPartsCache()
    expect(getAssemblyParts().map((p) => `${p.name}:${p.source}`)).toEqual(['a:one', 'b:two'])
    const c = addAssemblyPart({ name: 'c', sequence: 'TTAA', source: '' })
    expect(new Set(getAssemblyParts().map((p) => p.id)).size).toBe(3)
    expect(c.id).not.toBe(getAssemblyParts()[0].id)
  })

  it('uniqueName counts up', () => {
    expect(uniqueName('x', ['x', 'x (2)'])).toBe('x (3)')
    expect(uniqueName('  ', [])).toBe('Part')
  })

  describe('turning a part round (reverse complement)', () => {
    const source = randomDna(900, 5, ALL_SITES)
    it('a part on a circular source: the bases and the template are the other strand, and the part still sits on its template', () => {
      for (const start of [100, 850]) {
        // 850 + 120 runs across the origin of the 900 bp source
        const bases = (source + source).slice(start, start + 120)
        const p = addAssemblyPart({ name: 'p', sequence: bases, source: 's', template: { sequence: source, circular: true, start } })
        const r = reversedPart(p)
        expect(r.sequence).toBe(revComp(bases))
        expect(r.reversed).toBe(true)
        const t = r.template!
        expect((t.sequence + t.sequence).slice(t.start, t.start + 120)).toBe(r.sequence)
        // twice gives the part back
        const back = reversedPart(r)
        expect(back.sequence).toBe(bases)
        expect(back.template).toEqual(p.template)
        expect(back.reversed).toBeUndefined()
      }
    })
    it('a part on a linear source', () => {
      const p = addAssemblyPart({ name: 'p', sequence: source.slice(200, 330), source: 's', template: { sequence: source, circular: false, start: 200 } })
      const r = reversedPart(p)
      expect(r.template!.sequence.slice(r.template!.start, r.template!.start + 130)).toBe(r.sequence)
      expect(r.template!.circular).toBe(false)
    })
    it('a part without a source', () => {
      const p = addAssemblyPart({ name: 'p', sequence: 'AACCGGTT', source: '' })
      expect(reversedPart(p).sequence).toBe('AACCGGTT'.split('').reverse().map((c) => ({ A: 'T', C: 'G', G: 'C', T: 'A' })[c]).join(''))
      expect(reversedPart(p).template).toBeUndefined()
    })
    it('is stored: the flag and the other strand survive a restart', () => {
      const p = addAssemblyPart({ name: 'p', sequence: source.slice(10, 150), source: 's', template: { sequence: source, circular: true, start: 10 } })
      reverseAssemblyPart(p.id)
      resetAssemblyPartsCache()
      const back = getAssemblyParts()[0]
      expect(back.reversed).toBe(true)
      expect(back.sequence).toBe(revComp(source.slice(10, 150)))
      expect((back.template!.sequence + back.template!.sequence).slice(back.template!.start, back.template!.start + 140)).toBe(back.sequence)
    })
    it('a plan for a turned part reads it in the new direction and still reproduces the construct', () => {
      const vector = randomDna(1200, 6, ALL_SITES)
      const gene = randomDna(600, 7, ALL_SITES)
      const src = randomDna(500, 8, []) + gene + randomDna(500, 9, [])
      const a = addAssemblyPart({ name: 'vector', sequence: vector, source: '', template: undefined })
      const b = addAssemblyPart({ name: 'gene', sequence: gene, source: 's', template: { sequence: src, circular: true, start: 500 } })
      reverseAssemblyPart(b.id)
      const parts = getAssemblyParts().map((x) => ({ id: x.id, name: x.name, sequence: x.sequence, template: x.template }))
      void a
      const plan = planCloning(parts, { chemistry: 'gibson', gibson: {} })
      expect(isFailure(plan)).toBe(false)
      if (!isFailure(plan)) {
        expect(plan.verification.circleEqualsTarget).toBe(true)
        expect(plan.target).toBe(vector + revComp(gene))
      }
    })
  })
})
