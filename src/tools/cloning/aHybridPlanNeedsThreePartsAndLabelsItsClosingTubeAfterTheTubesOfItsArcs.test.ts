// Type IIS + Gibson: the arcs are joined by an enzyme and the arcs by Gibson overlaps, which takes an arc of two parts beside at least one more molecule, so two parts are refused with the reason
// that says so; and the tube that closes the circle is lettered after the tubes of the arcs. Found by the mutation test of the Custom cloning core (stage 2, level D): letting two parts
// through (to fail later with another reason) and lettering the closing tube one letter too far were seen by no unit test.
import { describe, expect, it } from 'vitest'
import { planHybrid } from './hybridPlan'
import { partsOfLength } from './cloningTestSequences'
import { isFailure } from './cloningTypes'

const part = partsOfLength(600)

describe('a hybrid plan', () => {
  it('is refused for two parts with the reason that it takes three', () => {
    const r = planHybrid([part('A', 1), part('B', 2)])
    expect(isFailure(r)).toBe(true)
    if (isFailure(r)) expect(r.reason).toMatch(/at least three parts/)
  })

  it('letters the closing Gibson tube after the one tube of the arc that is joined by an enzyme', () => {
    // three parts: the first way the search cuts them is one arc of two parts (joined by an enzyme in Tube A) and one single part, which the closing Gibson reaction joins
    const r = planHybrid([part('A', 21), part('B', 22), part('C', 23)])
    if (isFailure(r)) throw new Error(`no plan: ${r.reason} | ${r.details.join(' | ')}`)
    const names = r.stages.flatMap((s) => s.reactions).map((x) => x.name)
    expect(names.filter((n) => /Gibson$/.test(n))).toEqual(['Tube B: Gibson'])
    expect(names.filter((n) => /^Tube A:/.test(n) && !/PCR$/.test(n))).toHaveLength(1)
  })
})
