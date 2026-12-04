// The arc of a hybrid plan (Type IIS + Gibson) joins its neighbour by a Gibson overlap that rides on its outer primer, so an end that carries an overlap takes a primer designed with that tail and never an
// existing oligo as it is (04.12.2026: with an existing oligo of the lab's tables at every outer end of three parts, every way to group them failed in the closing reaction, "share no overlap of 15 nt or
// more", and the planner answered "no plan" for a construct it plans without those oligos).
import { describe, expect, it } from 'vitest'
import { planHybrid } from './hybridPlan'
import { planTypeIIS } from './typeIISPlan'
import { planCloning } from './planCloning'
import { isFailure, type CloningPart } from './cloningTypes'
import { part, rc } from './cloningTestSequences'

const ENZYMES = ['BsaI', 'BsmBI', 'AarI']

/** The parts with an existing oligo at both outer ends of each, as the oligo tables of a lab hold them: a 5' tail of its own, then the first (or last) 24 bases of the part. */
const withExistingOligos = (parts: CloningPart[]): CloningPart[] =>
  parts.map((p, i) => ({
    ...p,
    fixedForward: 'TTTAA' + p.sequence.slice(0, 24),
    fixedForwardName: `oFwd${i + 1}`,
    fixedReverse: 'CCAAT' + rc(p.sequence.slice(-24)),
    fixedReverseName: `oRev${i + 1}`,
  }))

const partsOf = (n: number): CloningPart[] => Array.from({ length: n }, (_, i) => part(`P${i + 1}`, 700 + 100 * i, 51 + i))

describe('an existing oligo at an outer end of an arc of a hybrid plan', () => {
  for (const n of [3, 4, 5]) {
    it(`${n} parts, an existing oligo at every outer end: the plan is found as without the oligos, and the simulation reproduces the construct`, () => {
      const bare = planHybrid(partsOf(n), { enzymes: ENZYMES })
      if (isFailure(bare)) throw new Error('no plan without the oligos either: ' + bare.reason)
      const plan = planHybrid(withExistingOligos(partsOf(n)), { enzymes: ENZYMES })
      if (isFailure(plan)) throw new Error(plan.reason + ' | ' + plan.details.slice(-3).join(' | '))
      expect(plan.chemistry).toBe('hybrid')
      expect(plan.verification.circleEqualsTarget).toBe(true)
      expect(plan.verification.problems).toEqual([])
      // joined by Type IIS inside an arc and by overlaps between the arcs, as the plan without the oligos is
      expect(plan.junctions.some((j) => j.kind === 'overhang')).toBe(true)
      expect(plan.junctions.some((j) => j.kind === 'overlap')).toBe(true)
      expect(plan.junctions.length).toBe(bare.junctions.length)
    })
  }

  for (const n of [3, 4, 5]) {
    it(`${n} parts: every overlap of the plan stands at the 5' end of a primer of the plan, and an existing oligo is used only as it was given`, () => {
      const plan = planHybrid(withExistingOligos(partsOf(n)), { enzymes: ENZYMES })
      if (isFailure(plan)) throw new Error(plan.reason)
      const overlaps = plan.junctions.filter((j) => j.kind === 'overlap')
      expect(overlaps.length).toBeGreaterThan(0)
      // an overlap is carried as the 5' tail of the primer of the molecule that starts with it, or of the reverse primer of the molecule that ends with it; an existing oligo has a tail of its own
      for (const j of overlaps) {
        const bases = j.sequence.toUpperCase()
        expect(plan.primers.some((p) => p.sequence.toUpperCase().startsWith(bases) || p.sequence.toUpperCase().startsWith(rc(bases)))).toBe(true)
      }
      const given = new Set(withExistingOligos(partsOf(n)).flatMap((p) => [p.fixedForward, p.fixedReverse]))
      for (const p of plan.primers.filter((q) => q.existing)) expect(given.has(p.sequence)).toBe(true)
    })
  }

  it('the planners answer the same through planCloning (the entry point of the window)', () => {
    const plan = planCloning(withExistingOligos(partsOf(3)), { chemistry: 'hybrid', hybrid: { enzymes: ENZYMES } })
    if (isFailure(plan)) throw new Error(plan.reason)
    expect(plan.verification.circleEqualsTarget).toBe(true)
  })

  it('Type IIS alone is as before: an existing oligo stays the outer primer of a chain that joins no other arc', () => {
    const parts = withExistingOligos(partsOf(4))
    const plan = planTypeIIS(parts, { stages: 'two-step', enzymes: ENZYMES })
    if (isFailure(plan)) throw new Error(plan.reason)
    expect(plan.verification.circleEqualsTarget).toBe(true)
    expect(plan.primers.some((p) => p.existing)).toBe(true)
  })
})
