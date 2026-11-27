// A circle has no first part: where the list as it stands gives no plan that passes the lab's G/C rules, the short parts at the two ends of the list are one run round the origin (core [10]), and that
// run may include a part whose ends take no primer (here 60 bases of mostly A and T). Found by the mutation test of the Custom cloning core (stage 2, level D): letting the pass that carries the
// parts "too short" together with the parts "whose ends take no primer" stop one round early (mutation PC07) was seen by no unit test; the lists below (found by a search of 21 000 random lists
// with short, unprimable, mid-size and long parts) get a plan that passes every rule with it and, without it, one that accepts rule misses (10 primers, two G/C warnings, the AT-rich part amplified).
import { describe, expect, it } from 'vitest'
import { planCloning } from './planCloning'
import { ALL_SITES, randomDna } from './cloningTestSequences'
import { isFailure, type CloningPart } from './cloningTypes'

// [length, seed, G/C bias] of the six parts, in list order: a short part (28), an AT-rich part that no primer anneals to (60), two long parts, and two mid-size ones
const specs = [[28, 1761, 0.5], [60, 83308, 0.08], [305, 81462, 0.5], [240, 26902, 0.5], [54, 61036, 0.5], [52, 63762, 0.5]] as const
const parts: CloningPart[] = specs.map(([len, seed, gc], i) => ({ id: `p${i}`, name: `p${i}`, sequence: randomDna(len, seed, ALL_SITES, gc) }))

describe('a run of carried parts round the origin that includes a part whose ends take no primer', () => {
  for (const chemistry of ['typeIIS', 'gibson'] as const) {
    it(`${chemistry}: the AT-rich part and the short part are both carried, and the plan passes every rule`, () => {
      const plan = planCloning(parts, { chemistry, typeIIS: { stages: 'single', timeBudgetMs: 1500 }, gibson: { stages: 'single', timeBudgetMs: 1500 } })
      expect(isFailure(plan) ? plan.reason : '').toBe('')
      if (isFailure(plan)) return
      const carried = plan.parts.flatMap((p) => p.members ?? []).filter((m) => m.carried).map((m) => m.id)
      expect(carried.sort()).toEqual(['p0', 'p1'])
      expect(plan.warnings).toEqual([])
      expect(plan.primers.some((p) => p.warning)).toBe(false)
      expect(plan.verification.circleEqualsTarget).toBe(true)
      expect(plan.verification.problems).toEqual([])
      expect(plan.primers).toHaveLength(8)
    })
  }
})
