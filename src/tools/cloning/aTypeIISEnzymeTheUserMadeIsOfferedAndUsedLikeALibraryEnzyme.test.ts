// A Type IIS enzyme the user made in the enzyme manager is offered to Custom cloning and used by its planners like one of the library (whole-app review stage 2, package 6: extra finding E1 of the window check).
// The window built its list from the library AND the user's own enzymes on purpose, and then kept only the names that `enzymeGeometry` accepted, which looked the name up in the library alone: a custom enzyme
// with a valid site and a cut downstream of it was never offered, never chosen, never used, and nothing said so.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildEnzyme } from '../../enzymes/enzymeData'
import { mergeCustomEnzymes } from '../../enzymes/enzymeStorage'
import { offered } from './EnzymeChoice'
import { planCloning } from './planCloning'
import { enzymeGeometry } from './enzymeGeometry'
import { ALL_SITES, randomDna } from './cloningTestSequences'
import { isFailure } from './cloningTypes'

describe('a custom Type IIS enzyme', () => {
  const store = new Map<string, string>()
  beforeEach(() => {
    store.clear()
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    })
  })
  afterEach(() => vi.unstubAllGlobals())

  // the cut layout of BsaI under a name of its own
  const make = () => mergeCustomEnzymes({ mybsailike: buildEnzyme({ name: 'MyBsaIlike', site: 'GGTCTC', topSnipOffset: 7, bottomSnipOffset: 11, isType2S: true }) })

  it('has no geometry before it is made, and the one of its cut after', () => {
    expect(enzymeGeometry('MyBsaIlike')).toBeNull()
    make()
    const g = enzymeGeometry('MyBsaIlike')
    expect(g?.site).toBe('GGTCTC')
    expect(g?.overhangLen).toBe(4)
    expect(g?.spacerLen).toBe(1)
    // by any case of its name, as the library's are
    expect(enzymeGeometry('mybsailike')?.site).toBe('GGTCTC')
  })

  it('is offered beside the library enzymes, and the library enzymes are still offered', () => {
    const before = offered()
    make()
    const after = offered()
    expect(after.some((o) => o.name === 'MyBsaIlike' || (o.aliases ?? []).includes('MyBsaIlike'))).toBe(true)
    expect(before.some((o) => o.name === 'BsaI')).toBe(true)
    expect(after.length).toBeGreaterThanOrEqual(before.length)
  })

  it('plans a construct on its own, as BsaI would', () => {
    make()
    const parts = [
      { id: 'A', name: 'A', sequence: randomDna(600, 801, ALL_SITES) },
      { id: 'B', name: 'B', sequence: randomDna(550, 802, ALL_SITES) },
      { id: 'C', name: 'C', sequence: randomDna(500, 803, ALL_SITES) },
    ]
    const plan = planCloning(parts, { chemistry: 'typeIIS', typeIIS: { stages: 'single', enzymes: ['MyBsaIlike'] } })
    expect(isFailure(plan) ? plan.reason + ' | ' + plan.details.join(' | ') : '').toBe('')
    if (isFailure(plan)) return
    expect(plan.verification.circleEqualsTarget).toBe(true)
    expect(plan.junctions.every((j) => j.enzyme === 'MyBsaIlike')).toBe(true)
    // the sites it leaves in the product are counted (the library alone could not name it)
    expect(Object.keys(plan.verification.sitesInProduct ?? {})).toContain('MyBsaIlike')
  })

  it('an enzyme the library does not know and the user did not make is still refused by name', () => {
    const plan = planCloning([{ id: 'A', name: 'A', sequence: randomDna(600, 801, ALL_SITES) }, { id: 'B', name: 'B', sequence: randomDna(550, 802, ALL_SITES) }], { chemistry: 'typeIIS', typeIIS: { stages: 'single', enzymes: ['NoSuchEnzymeXYZ'] } })
    expect(isFailure(plan)).toBe(true)
    if (isFailure(plan)) expect(plan.details.join(' ')).toMatch(/NoSuchEnzymeXYZ is not in the enzyme library/)
  })
})
