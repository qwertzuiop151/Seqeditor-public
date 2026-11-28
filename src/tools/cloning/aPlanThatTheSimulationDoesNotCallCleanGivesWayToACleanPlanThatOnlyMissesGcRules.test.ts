// A plan the simulation does not call clean gives way to a clean plan that only misses G/C rules (28.11.2026). The lab's G/C rules choose between candidates, they do not
// condemn a design, so a plan that carries a simulation problem is no reason to withhold a clean plan whose only fault is a missed clamp. Until then the second pass ran only
// where the first had NO plan at all, and the fallback of the first pass (a plan that reproduces the construct and whose simulation reports something) counted as a plan.
// The real input is case 195 of the fuzz of dev/cloning/planners-edge-cases-gate.mjs, the one check of 21,901 that stayed red: five parts, one of them a (GC)10 stretch and one a
// run of 31 A. The combinations that no input reaches (the second pass fails, or is not clean either) are pinned with stand-ins for the verdicts of the planner.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { planCloning } from './planCloning'
import { planGibson } from './gibsonPlan'
import { part, randomDna } from './cloningTestSequences'
import { isFailure, type CloningPart, type CloningPlan, type PlanFailure } from './cloningTypes'

vi.mock('./gibsonPlan', async (importOriginal) => {
  const original = await importOriginal<typeof import('./gibsonPlan')>()
  return { ...original, planGibson: vi.fn(original.planGibson) }
})

// (braces: a function that a hook returns is run after the test as its cleanup, and `mockReset` returns the mock.) The reset puts the real planner back.
beforeEach(() => {
  vi.mocked(planGibson).mockReset()
})

const case195 = (): CloningPart[] =>
  [
    randomDna(30, 7535, [], 0.5238892861176282),
    'GC'.repeat(10),
    'A'.repeat(31),
    randomDna(1500, 7538, [], 0.2628615390509367),
    randomDna(120, 7539, [], 0.5816621751058847),
  ].map((sequence, i) => ({ id: `p${i}`, name: `p${i}`, sequence }))

const MISS = 'Primer 1: the last five nt carry 2 G/C (minimum 3)'

describe('the plan of the first pass that the simulation does not call clean (case 195 of the planner gate)', () => {
  it('gives way to the plan that misses a G/C rule and is clean, and the miss is named', () => {
    const plan = planCloning(case195(), { chemistry: 'gibson' })
    expect(isFailure(plan)).toBe(false)
    if (isFailure(plan)) return
    expect(plan.verification.circleEqualsTarget).toBe(true)
    expect(plan.verification.problems).toEqual([])
    expect(plan.warnings).toContain(MISS)
  })

  it('is the plan of the second pass: the same as with the misses accepted from the start', () => {
    const asked = planCloning(case195(), { chemistry: 'gibson' })
    const accepted = planCloning(case195(), { chemistry: 'gibson', gibson: { rules: { allowRuleMisses: true } } })
    expect(asked).toEqual(accepted)
  })

  it('stays as it was where the simulation calls the plan of the first pass clean: nothing is missed, nothing is named', () => {
    const plan = planCloning([part('A', 600, 1), part('B', 600, 2), part('C', 600, 3)], { chemistry: 'gibson' })
    expect(isFailure(plan)).toBe(false)
    if (isFailure(plan)) return
    expect(plan.verification.problems).toEqual([])
    expect(plan.warnings.filter((w) => /G\/C|minimum/.test(w))).toEqual([])
  })
})

// The verdicts of the two passes, stood in for: what the planner returns without and with `allowRuleMisses`. The parts are three long ones, so each pass asks the planner once.
const canned = (label: string, problems: string[]): CloningPlan =>
  ({ label, chemistry: 'gibson', primers: [], junctions: [], amplicons: [], products: [], warnings: [], verification: { circleEqualsTarget: true, problems } }) as unknown as CloningPlan
const failure = (reason: string): PlanFailure => ({ failed: true, reason, details: [] })
const stand = (first: CloningPlan | PlanFailure, second: CloningPlan | PlanFailure): void => {
  vi.mocked(planGibson).mockImplementation((_parts, options) => (options?.rules?.allowRuleMisses ? second : first))
}
const labelOf = (r: CloningPlan | PlanFailure): string | undefined => (isFailure(r) ? r.reason : (r as unknown as { label: string }).label)
const ask = (options = {}) => planCloning([part('A', 600, 1), part('B', 600, 2), part('C', 600, 3)], { chemistry: 'gibson', ...options })
const calls = () => vi.mocked(planGibson).mock.calls

describe('which pass is the answer (the verdicts of the planner stood in for)', () => {
  it('a first plan that is clean is the answer and the second pass is not run', () => {
    stand(canned('strict clean', []), canned('lenient clean', []))
    expect(labelOf(ask())).toBe('strict clean')
    expect(calls()).toHaveLength(1)
  })

  it('a first plan with a simulation problem gives way to a clean second plan, which was asked with the misses accepted', () => {
    stand(canned('strict with a problem', ['an overlap pairs with itself']), canned('lenient clean', []))
    expect(labelOf(ask())).toBe('lenient clean')
    expect(calls()).toHaveLength(2)
    expect(calls()[0][1]?.rules?.allowRuleMisses).toBeFalsy()
    expect(calls()[1][1]?.rules?.allowRuleMisses).toBe(true)
  })

  it('a first plan with a simulation problem stays where the second plan has one as well: the plan that misses no rule is kept', () => {
    stand(canned('strict with a problem', ['one']), canned('lenient with a problem', ['one']))
    expect(labelOf(ask())).toBe('strict with a problem')
    expect(calls()).toHaveLength(2)
  })

  it('a first plan with a simulation problem stays where the second pass has no plan', () => {
    stand(canned('strict with a problem', ['one']), failure('the second pass has no plan'))
    expect(labelOf(ask())).toBe('strict with a problem')
  })

  it('where the first pass has no plan, the second pass is the answer, a plan with problems or its failure', () => {
    stand(failure('the first pass has no plan'), canned('lenient with a problem', ['one']))
    expect(labelOf(ask())).toBe('lenient with a problem')
    stand(failure('the first pass has no plan'), failure('the second pass has no plan'))
    expect(labelOf(ask())).toBe('the second pass has no plan')
  })

  it('with the misses accepted by the caller there is one pass, and a plan with a simulation problem is returned as it is', () => {
    // by the order of the calls, not by the flag: both passes would carry it here
    vi.mocked(planGibson).mockReturnValueOnce(canned('first with a problem', ['one'])).mockReturnValue(canned('second clean', []))
    expect(labelOf(ask({ gibson: { rules: { allowRuleMisses: true } } }))).toBe('first with a problem')
    expect(calls()).toHaveLength(1)
  })
})
