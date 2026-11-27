// The tail of a Type IIS primer is clamp, recognition site, spacer, overhang, and the clamp and the spacer of a forward primer are not those of a reverse primer (the lab's own tailed primers:
// BsaI after oDC214/215/218/219, PaqCI = AarI after oDC114/115, enzymeGeometry.ts LAB_LAYOUT); and the windows a junction offers reach from `overhangReach` bases into the left part to
// `overhangReach` bases into the right one. Found by the mutation test of the Custom cloning core (stage 2, level D): giving a forward primer the clamp and the spacer of the reverse
// primer, and stopping the windows one base short, were seen by no unit test and not by the gate against pydna (any clamp works for the enzyme).
import { describe, expect, it } from 'vitest'
import { planCloning } from './planCloning'
import { enzymeGeometry } from './enzymeGeometry'
import { junctionCandidates } from './typeIISWindows'
import { ALL_SITES, randomDna } from './cloningTestSequences'
import { DEFAULT_RULES, isFailure, type CloningPart } from './cloningTypes'

const part = (id: string, seed: number): CloningPart => ({ id, name: id, sequence: randomDna(600, seed, ALL_SITES) })

describe('the tail of a Type IIS primer', () => {
  const tailsOf = (enzyme: string) => {
    const plan = planCloning([part('A', 1), part('B', 2), part('C', 3)], { chemistry: 'typeIIS', typeIIS: { stages: 'single', enzymes: [enzyme] } })
    if (isFailure(plan)) throw new Error(`no plan with ${enzyme}: ${plan.reason} | ${plan.details.join(' | ')}`)
    const withSite = plan.primers.filter((p) => p.enzyme === enzyme)
    return { forward: withSite.filter((p) => p.direction === 'forward').map((p) => p.tail), reverse: withSite.filter((p) => p.direction === 'reverse').map((p) => p.tail) }
  }

  it('BsaI: ACTG, the site and one G on a forward primer; TACG, the site and one A on a reverse primer', () => {
    const { forward, reverse } = tailsOf('BsaI')
    expect(forward).toHaveLength(3)
    expect(reverse).toHaveLength(3)
    for (const t of forward) expect(t.startsWith('ACTG' + 'GGTCTC' + 'G')).toBe(true)
    for (const t of reverse) expect(t.startsWith('TACG' + 'GGTCTC' + 'A')).toBe(true)
  })

  it('AarI (PaqCI): the lab layout, TCTT and TTGT on a forward primer, AAGC and ATTC on a reverse primer', () => {
    const { forward, reverse } = tailsOf('AarI')
    expect(forward).toHaveLength(3)
    expect(reverse).toHaveLength(3)
    for (const t of forward) expect(t.startsWith('TCTT' + 'CACCTGC' + 'TTGT')).toBe(true)
    for (const t of reverse) expect(t.startsWith('AAGC' + 'CACCTGC' + 'ATTC')).toBe(true)
  })
})

describe('the windows a junction offers', () => {
  const target = randomDna(200, 7, ALL_SITES)
  const left = { id: 'L', name: 'L', start: 0, length: 100 }
  const right = { id: 'R', name: 'R', start: 100, length: 100 }
  const geo = enzymeGeometry('BsaI')!
  const reach = DEFAULT_RULES.overhangReach
  const k = geo.overhangLen
  const candidatesFor = (start: number) => {
    const pin = target.slice(start, start + k)
    // set-up: the pinned overhang is read at that one place only, so that the window it names is the window at `start`
    for (let d = -(k + reach); d <= reach; d++) if (100 + d !== start) expect(target.slice(100 + d, 100 + d + k), `offset ${d}`).not.toBe(pin)
    return junctionCandidates(target, left, target.slice(0, 100), right, target.slice(100), geo, DEFAULT_RULES, pin).candidates.map((c) => c.start)
  }

  it('the window furthest into the right part is a candidate', () => {
    expect(candidatesFor(100 + reach)).toEqual([100 + reach])
  })

  it('the window furthest into the left part is a candidate', () => {
    expect(candidatesFor(100 - (k + reach))).toEqual([100 - (k + reach)])
  })
})
