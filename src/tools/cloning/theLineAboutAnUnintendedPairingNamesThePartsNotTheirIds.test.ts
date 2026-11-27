// The line "... can also pair with ..." of a plan's problems names the parts, not the ids the window gives them (whole-app review stage 2, package 6: cui1-08). The window numbers its parts p1, p2, ... as ids;
// the pairing was reported as "p1 (right end) can also pair with p2 (right end) through AAAT" and every other line of the same function said "Promoter".
import { describe, expect, it } from 'vitest'
import { planCloning } from './planCloning'
import { ALL_SITES, randomDna } from './cloningTestSequences'
import { isFailure } from './cloningTypes'

describe('the unintended pairing of two ends', () => {
  // the end of the first part is AAAT and the end of the second ATTT: each is the other's reverse complement, so with the distance rule off the planner lets the pair through and the simulation finds it
  const bodies: Record<string, string> = { Promoter: randomDna(600, 701, ALL_SITES), Gene: randomDna(700, 702, ALL_SITES), Terminator: randomDna(800, 703, ALL_SITES) }
  bodies.Promoter = bodies.Promoter.slice(0, -4) + 'AAAT'
  bodies.Gene = bodies.Gene.slice(0, -4) + 'ATTT'
  const make = (ids: string[]) => Object.entries(bodies).map(([name, sequence], i) => ({ id: ids[i], name, sequence }))
  const options = { chemistry: 'typeIIS' as const, typeIIS: { stages: 'single' as const, enzymes: ['BsaI'], overhangs: { 0: 'AAAT', 1: 'ATTT' }, rules: { overhangDistance: 0 } } }
  const pairLines = (ids: string[]) => {
    const plan = planCloning(make(ids), options)
    if (isFailure(plan)) throw new Error(plan.reason)
    return plan.verification.problems.filter((p) => /can also pair with/.test(p))
  }

  it('names the parts whatever their ids are', () => {
    const byName = pairLines(['Promoter', 'Gene', 'Terminator'])
    const byId = pairLines(['p1', 'p2', 'p3'])
    expect(byName.length).toBeGreaterThan(0)
    expect(byId).toEqual(byName)
    for (const line of byId) expect(line).not.toMatch(/\bp[123]\b/)
    expect(byId.join(' ')).toMatch(/Promoter|Gene|Terminator/)
  })
})
