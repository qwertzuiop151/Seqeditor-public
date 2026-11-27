// One pot from a pool of candidate enzymes: the tube is the smallest set of them that works, and an enzyme the user chose for a junction is always in it. Four junctions chosen for four
// different enzymes need a tube of four. Found by the mutation test of the Custom cloning core (stage 2, level D): stopping at tubes of three enzymes was seen by no unit test and not by the
// gate against pydna.
import { describe, expect, it } from 'vitest'
import { planCloning } from './planCloning'
import { ALL_SITES, randomDna } from './cloningTestSequences'
import { isFailure, type CloningPart } from './cloningTypes'

const part = (id: string, seed: number): CloningPart => ({ id, name: id, sequence: randomDna(600, seed, ALL_SITES) })

describe('a one-pot tube of four enzymes', () => {
  const parts = [part('A', 31), part('B', 32), part('C', 33), part('D', 34), part('E', 35)]
  const chosen = { 0: 'BsaI', 1: 'BsmBI', 2: 'BbsI', 3: 'SapI' }

  it('is planned when four junctions are chosen for four enzymes of the pool, each cutting where it was chosen', () => {
    const plan = planCloning(parts, { chemistry: 'typeIIS', typeIIS: { stages: 'one-pot', enzymes: ['BsaI', 'BsmBI', 'BbsI', 'SapI', 'AarI'], candidates: true, junctionEnzymes: chosen } })
    expect(isFailure(plan) ? `${plan.reason} | ${plan.details.join(' | ')}` : '').toBe('')
    if (isFailure(plan)) return
    expect(plan.verification.circleEqualsTarget).toBe(true)
    for (const [after, enzyme] of Object.entries(chosen)) expect(plan.junctions.find((j) => j.afterPart === Number(after))?.enzyme).toBe(enzyme)
    expect(new Set(plan.junctions.map((j) => j.enzyme)).size).toBeGreaterThanOrEqual(4)
  })
})
