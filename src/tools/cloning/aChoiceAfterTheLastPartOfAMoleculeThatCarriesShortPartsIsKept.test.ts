// A chosen overhang is told by the part of the user's list it follows; the planners read the list with the short parts folded into their hosts, so the choice moves to the junction after the
// MOLECULE whose LAST part it follows. Found by the mutation test of the Custom cloning core (stage 2, level D): reading the FIRST part of a molecule instead was seen by no unit test.
// Two short parts between two hosts leave exactly one way to hand them over (one on each side: 80 bases on one host would be over the limit of 70), so the molecule "S2 + C" has two parts
// and a choice after C can only be kept by reading its last part.
import { describe, expect, it } from 'vitest'
import { planCloning } from './planCloning'
import { ALL_SITES, randomDna } from './cloningTestSequences'
import { isFailure, type CloningPart } from './cloningTypes'

const part = (id: string, len: number, seed: number): CloningPart => ({ id, name: id, sequence: randomDna(len, seed, ALL_SITES) })
const parts = [part('A', 600, 1), part('S1', 40, 2), part('S2', 40, 3), part('C', 600, 4), part('D', 600, 5)]
const options = (overhangs?: Record<number, string>) => ({ chemistry: 'typeIIS' as const, typeIIS: { stages: 'single' as const, overhangs } })

describe('a choice after the last part of a molecule that carries short parts', () => {
  const free = planCloning(parts, options())
  if (isFailure(free)) throw new Error(`set-up: no plan without a choice: ${free.reason}`)
  const afterC = free.junctions.find((j) => j.afterPart === 3)!

  it('set-up: the short parts are handed over one to each side, so C is the last part of the molecule S2 + C', () => {
    const members = free.parts.map((p) => (p.members ?? []).map((m) => m.id))
    expect(members).toEqual([['A', 'S1'], ['S2', 'C'], ['D']])
  })

  it('the overhang the plan itself chose after C is kept when it is asked for', () => {
    const asked = planCloning(parts, options({ 3: afterC.sequence }))
    expect(isFailure(asked) ? `${asked.reason} | ${asked.details.join(' | ')}` : '').toBe('')
    if (isFailure(asked)) return
    expect(asked.junctions.find((j) => j.afterPart === 3)!.sequence).toBe(afterC.sequence)
    expect(asked.verification.circleEqualsTarget).toBe(true)
  })

  it('a choice after S2, inside the molecule S2 + C, cannot be kept and says so', () => {
    const asked = planCloning(parts, options({ 2: afterC.sequence }))
    expect(isFailure(asked)).toBe(true)
    if (isFailure(asked)) expect(asked.reason).toMatch(/cannot be kept/)
  })
})
