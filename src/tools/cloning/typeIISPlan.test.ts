// The Type IIS planner on synthetic constructs: single reaction, enzyme choice forced by sites, two reactions, and the
// verdict of the simulation.
import { describe, expect, it } from 'vitest'
import { planTypeIIS } from './typeIISPlan'
import { isFailure, type CloningPart } from './cloningTypes'
import { ALL_SITES, SITES, plant, randomDna } from './cloningTestSequences'

const part = (name: string, len: number, seed: number, avoid: string[] = ALL_SITES): CloningPart => ({ id: name, name, sequence: randomDna(len, seed, avoid) })

describe('Type IIS planner', () => {
  it('joins four parts in one reaction with the first enzyme that has no site, and the simulation reproduces the construct', () => {
    const parts = [part('P1', 500, 1), part('P2', 700, 2), part('P3', 400, 3), part('P4', 900, 4)]
    const plan = planTypeIIS(parts)
    if (isFailure(plan)) throw new Error(plan.reason + ' | ' + plan.details.join(' | '))
    expect(plan.verification.circleEqualsTarget).toBe(true)
    expect(plan.verification.problems).toEqual([])
    expect(plan.junctions).toHaveLength(4)
    expect(plan.primers).toHaveLength(8)
    expect(plan.junctions.every((j) => j.enzyme === 'BsaI')).toBe(true)
    // the product carries no BsaI site (a ring with a site is cut again)
    expect(plan.verification.sitesInProduct.BsaI).toBe(0)
    // every primer follows the lab's rules
    for (const p of plan.primers) {
      expect(p.annealingGc).toBeGreaterThanOrEqual(10)
      expect(p.clampGc).toBeGreaterThanOrEqual(3)
      expect(p.sequence.length).toBeLessThanOrEqual(120)
    }
  })

  it('takes another enzyme when a part carries the site of the first', () => {
    const avoid = ALL_SITES.filter((s) => s !== SITES.BsaI)
    const parts = [part('P1', 500, 5, avoid), part('P2', 700, 6, ALL_SITES), part('P3', 400, 7, ALL_SITES)]
    parts[0].sequence = plant(parts[0].sequence, SITES.BsaI, 200)
    const plan = planTypeIIS(parts)
    if (isFailure(plan)) throw new Error(plan.reason + ' | ' + plan.details.join(' | '))
    expect(plan.verification.circleEqualsTarget).toBe(true)
    expect(plan.junctions.every((j) => j.enzyme !== 'BsaI')).toBe(true)
  })
})

describe('Type IIS planner: the architecture of the lab build', () => {
  // four parts like the pDC143 ones: BsaI sites in part 2, SapI sites in part 4, no AarI site anywhere
  const makeParts = (): CloningPart[] => {
    const avoid = ALL_SITES.filter((s) => s !== SITES.BsaI && s !== SITES.SapI)
    const p = [part('P13', 900, 31), part('CR', 300, 32, avoid), part('P9', 900, 33), part('SG', 260, 34, avoid)]
    p[1].sequence = plant(plant(p[1].sequence, SITES.BsaI, 60), SITES.BsaI, 200)
    p[3].sequence = plant(plant(p[3].sequence, SITES.SapI, 50), SITES.SapI, 180)
    // one BsmBI site and one BbsI site in P9, so that AarI is the only enzyme without a site in the construct
    p[2].sequence = plant(plant(p[2].sequence, SITES.BsmBI, 100), SITES.BbsI, 400)
    return p
  }

  it('one reaction needs an enzyme without a site in the construct (AarI here) and reports the others', () => {
    const plan = planTypeIIS(makeParts(), { stages: 'single' })
    if (isFailure(plan)) throw new Error(plan.reason + ' | ' + plan.details.join(' | '))
    expect(plan.junctions.every((j) => j.enzyme === 'AarI')).toBe(true)
    expect(plan.verification.circleEqualsTarget).toBe(true)
    expect(plan.enzymes.find((e) => e.enzyme === 'BsaI')?.sitesPerPart).toEqual([0, 2, 0, 0])
    expect(plan.enzymes.find((e) => e.enzyme === 'SapI')?.sitesPerPart).toEqual([0, 0, 0, 2])
  })

  it('two steps put each arc in the tube of an enzyme that does not cut it and the circle in the AarI reaction', () => {
    // the first way the search cuts four parts is the arcs (SG + P13) and (CR + P9): the junctions CR | P9 and SG | P13 below are the ones of the first reaction
    const plan = planTypeIIS(makeParts(), { stages: 'two-step' })
    if (isFailure(plan)) throw new Error(plan.reason + ' | ' + plan.details.join(' | '))
    expect(plan.verification.circleEqualsTarget).toBe(true)
    const step1 = plan.junctions.filter((j) => j.stage === 1)
    const step2 = plan.junctions.filter((j) => j.stage === 2)
    expect(step1).toHaveLength(2)
    expect(step2.map((j) => j.enzyme)).toEqual(['AarI', 'AarI'])
    // the arc CR + P9 holds BsaI, BsmBI and BbsI sites, the arc SG + P13 holds SapI sites: the first enzyme without a site in the arc joins it
    const enzymeOf = (name: string) => step1.find((j) => j.leftPart === name)?.enzyme
    expect(enzymeOf('CR')).toBe('SapI')
    expect(enzymeOf('SG')).toBe('BsaI')
    expect(plan.verification.sitesInProduct.AarI).toBe(0)
  })

  it('says why there is no plan: which enzyme cuts which part', () => {
    const parts = [part('A', 600, 41), part('B', 600, 42), part('C', 600, 43)]
    parts[0].sequence = plant(plant(parts[0].sequence, SITES.BsaI, 50), SITES.BsmBI, 150)
    parts[1].sequence = plant(plant(parts[1].sequence, SITES.BbsI, 50), SITES.SapI, 150)
    parts[2].sequence = plant(parts[2].sequence, SITES.AarI, 50)
    const plan = planTypeIIS(parts, { stages: 'single' })
    expect(isFailure(plan)).toBe(true)
    if (isFailure(plan)) {
      expect(plan.details.join(' ')).toMatch(/no candidate enzyme is free of sites in the whole construct/)
      expect(plan.details.join(' ')).toMatch(/BsaI: sites per part 1, 0, 0/)
    }
  })

  it('a part that is not ACGT is refused with its name', () => {
    const plan = planTypeIIS([part('A', 200, 51), { id: 'B', name: 'B', sequence: 'ACGTNNNN'.repeat(20) }])
    expect(isFailure(plan) && plan.reason).toMatch(/B contains bases other than/)
  })
})
