// What the hybrid planner does with a plan that its simulation does not call clean (the open fault HP07 of the Custom cloning mutation list: no input of 6,150 random lists reached it, because
// the planners' own rules keep such designs out). The control flow is pinned here with the simulation's verdict stood in for, so that it is tested and not left to an input that never comes:
//  - a grouping that the CALLER gave (explicit arcs) is the plan the caller asked about: it is returned as it is, also when the simulation does not reproduce the construct (the window then shows
//    what is wrong), and never replaced by "no plan";
//  - a grouping the planner SEARCHED is no answer while another grouping may be clean: the search goes on.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { planHybrid } from './hybridPlan'
import { buildPlanFromTubes } from './planTubes'
import { isFailure, type CloningPart, type CloningPlan } from './cloningTypes'
import { ALL_SITES, SITES, plant, randomDna } from './cloningTestSequences'

vi.mock('./planTubes', async (importOriginal) => {
  const original = await importOriginal<typeof import('./planTubes')>()
  return { ...original, buildPlanFromTubes: vi.fn(original.buildPlanFromTubes) }
})

const part = (name: string, len: number, seed: number): CloningPart => ({ id: name, name, sequence: randomDna(len, seed, ALL_SITES) })
// five parts; every one of the five enzymes cuts one of them (the construct of hybridPlan.test.ts), so every plan is a hybrid one
const parts = [part('A', 700, 61), part('B', 700, 62), part('C', 700, 63), part('D', 700, 64), part('E', 700, 65)]
parts[0].sequence = plant(parts[0].sequence, SITES.BsaI, 100)
parts[1].sequence = plant(parts[1].sequence, SITES.BsmBI, 100)
parts[2].sequence = plant(parts[2].sequence, SITES.BbsI, 100)
parts[3].sequence = plant(parts[3].sequence, SITES.SapI, 100)
parts[4].sequence = plant(parts[4].sequence, SITES.AarI, 100)

/** A plan reduced to what the planner reads of it: the verdict of the simulation and the number of oligos. */
const planWith = (circleEqualsTarget: boolean, problems: string[], label: string): CloningPlan =>
  ({ label, verification: { circleEqualsTarget, problems }, primers: [] }) as unknown as CloningPlan

// (braces: a function that a hook returns is run after the test as its cleanup, and `mockReset` returns the mock.) `mockReset`, not `mockClear`: a value that one test gave the stand-in
// (`mockReturnValue`) must not reach the next test, or the result depends on the order the tests run in; the reset puts the real implementation back.
beforeEach(() => {
  vi.mocked(buildPlanFromTubes).mockReset()
})

describe('a grouping given to the hybrid planner', () => {
  const groups = [[0, 1], [2, 3], [4]]

  it('control: the real simulation calls this design clean, and the stand-in below is what makes it otherwise', () => {
    const real = planHybrid(parts, { groups })
    expect(isFailure(real)).toBe(false)
    if (!isFailure(real)) expect(real.verification.problems).toEqual([])
    expect(vi.mocked(buildPlanFromTubes)).toHaveBeenCalledTimes(1)
  })

  it('is returned as it is where the simulation does not reproduce the construct, not turned into "no plan"', () => {
    const wrong = planWith(false, ['the circle differs from the construct'], 'given')
    vi.mocked(buildPlanFromTubes).mockReturnValueOnce(wrong)
    expect(planHybrid(parts, { groups })).toBe(wrong)
  })

  it('is returned as it is where the simulation reproduces the construct and finds something unintended', () => {
    const unintended = planWith(true, ['an overlap nobody designed'], 'given')
    vi.mocked(buildPlanFromTubes).mockReturnValueOnce(unintended)
    expect(planHybrid(parts, { groups })).toBe(unintended)
  })
})

describe('the groupings the hybrid planner searches', () => {
  it('go on past one that is not clean: the first clean plan is the answer', () => {
    const first = planWith(false, ['the circle differs from the construct'], 'first')
    const second = planWith(true, [], 'second')
    vi.mocked(buildPlanFromTubes).mockReturnValueOnce(first).mockReturnValueOnce(second)
    expect(planHybrid(parts)).toBe(second)
    expect(vi.mocked(buildPlanFromTubes)).toHaveBeenCalledTimes(2)
  })

  it('keep the better of the plans that reproduce the construct but find something unintended, where no grouping is clean', () => {
    const worse = planWith(true, ['one', 'two'], 'worse')
    const better = planWith(true, ['one'], 'better')
    vi.mocked(buildPlanFromTubes).mockReturnValueOnce(worse).mockReturnValueOnce(better).mockReturnValue(planWith(false, ['no'], 'rest'))
    expect(planHybrid(parts, { timeBudgetMs: 4000 })).toBe(better)
  })
})
