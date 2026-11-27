// Type IIS where an enzyme has no site, Gibson where none has: the way out when every enzyme cuts somewhere in the construct.
import { describe, expect, it } from 'vitest'
import { planHybrid } from './hybridPlan'
import { planTypeIIS } from './typeIISPlan'
import { isFailure, type CloningPart } from './cloningTypes'
import { ALL_SITES, SITES, plant, randomDna } from './cloningTestSequences'

const part = (name: string, len: number, seed: number): CloningPart => ({ id: name, name, sequence: randomDna(len, seed, ALL_SITES) })

describe('hybrid planner', () => {
  // five parts; every one of the five enzymes cuts one of them, so no single Type IIS reaction can join all
  const parts = [part('A', 700, 61), part('B', 700, 62), part('C', 700, 63), part('D', 700, 64), part('E', 700, 65)]
  parts[0].sequence = plant(parts[0].sequence, SITES.BsaI, 100)
  parts[1].sequence = plant(parts[1].sequence, SITES.BsmBI, 100)
  parts[2].sequence = plant(parts[2].sequence, SITES.BbsI, 100)
  parts[3].sequence = plant(parts[3].sequence, SITES.SapI, 100)
  parts[4].sequence = plant(parts[4].sequence, SITES.AarI, 100)

  it('Type IIS alone has no plan for it when every enzyme cuts a part and every neighbour pair is cut by some enzyme', () => {
    // each arc of two neighbours is still joined by an enzyme that does not cut it, but the closing reaction needs one with no site anywhere
    expect(isFailure(planTypeIIS(parts))).toBe(true)
  })

  it('joins arcs by Type IIS (an enzyme with no site in the arc) and the arcs by Gibson, and the simulation reproduces the construct', () => {
    const plan = planHybrid(parts)
    if (isFailure(plan)) throw new Error(plan.reason + ' | ' + plan.details.join(' | '))
    expect(plan.chemistry).toBe('hybrid')
    expect(plan.verification.circleEqualsTarget).toBe(true)
    expect(plan.verification.problems).toEqual([])
    expect(plan.junctions.some((j) => j.kind === 'overhang')).toBe(true)
    expect(plan.junctions.some((j) => j.kind === 'overlap')).toBe(true)
    // every oligo follows the rules, tails included
    for (const p of plan.primers) {
      expect(p.annealingGc).toBeGreaterThanOrEqual(10)
      expect(p.clampGc).toBeGreaterThanOrEqual(3)
      expect(p.sequence.length).toBeLessThanOrEqual(120)
    }
  })
})
