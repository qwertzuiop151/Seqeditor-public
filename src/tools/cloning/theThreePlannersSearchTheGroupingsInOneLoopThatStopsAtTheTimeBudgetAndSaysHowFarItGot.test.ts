// The three planners (Type IIS, Gibson, both) search the groupings of a circle of parts the same way: one at a time, until their time budget is spent, and a search that the budget stops says how
// many of the ways it got through. The loop head and its sentence stand once now (groupings.ts groupingsWithinBudget; before, in each planner), as does the molecule a part or an arc is
// (moleculeOfSpan, arcMolecule: the Gibson planner wrote the arc molecules out inline where the hybrid planner called arcMolecule).
import { afterEach, describe, expect, it, vi } from 'vitest'
import { planGibson } from './gibsonPlan'
import { planHybrid } from './hybridPlan'
import { planTypeIIS } from './typeIISPlan'
import { arcMolecule, groupingCount, groupingsInOrder, groupingsWithinBudget, moleculeOfSpan } from './groupings'
import { prepareParts } from './prepareParts'
import { ALL_SITES, randomDna } from './cloningTestSequences'
import { isFailure, type CloningPart, type PartSpan } from './cloningTypes'

const parts: CloningPart[] = [400, 500, 600, 700].map((len, k) => ({ id: `P${k + 1}`, name: `P${k + 1}`, sequence: randomDna(len, 11 + k, ALL_SITES) }))

afterEach(() => vi.restoreAllMocks())

describe('the molecule a part or an arc of parts is', () => {
  const prepared = prepareParts(parts)
  if ('failed' in prepared) throw new Error(prepared.reason)
  const spans: PartSpan[] = prepared.spans

  it('is, for one part, the part: its id, name, place and length', () => {
    expect(moleculeOfSpan(spans[2])).toEqual({ id: 'P3', name: 'P3', start: 900, length: 600 })
    expect(arcMolecule(spans, [2], 7)).toEqual({ id: 'P3', name: 'P3', start: 900, length: 600 })
  })

  it('is, for several parts, "arc N" with the names joined, from the start of the first part and as long as all of them', () => {
    expect(arcMolecule(spans, [0, 1], 3)).toEqual({ id: 'arc 3', name: 'P1 + P2', start: 0, length: 900 })
    expect(arcMolecule(spans, [1, 2, 3], 1)).toEqual({ id: 'arc 1', name: 'P2 + P3 + P4', start: 400, length: 1800 })
  })

  it('starts, for an arc across the origin of the construct, where its first part starts', () => {
    expect(arcMolecule(spans, [3, 0], 2)).toEqual({ id: 'arc 2', name: 'P4 + P1', start: 1500, length: 1100 })
  })

  it('carries nothing but those four things', () => {
    expect(Object.keys(moleculeOfSpan(spans[0])).sort()).toEqual(['id', 'length', 'name', 'start'])
  })
})

describe('the groupings a planner tries until its time budget is spent', () => {
  const clock = (start: number) => {
    const t = { now: start }
    vi.spyOn(Date, 'now').mockImplementation(() => t.now)
    return t
  }

  it('are all of them, in the order the planners try them, when the budget is not spent, and the reasons stay empty', () => {
    clock(0)
    const reasons: string[] = []
    const got = [...groupingsWithinBudget(undefined, 4, 1_000_000, reasons)]
    expect(got).toEqual([...groupingsInOrder(4)])
    expect(got).toHaveLength(groupingCount(4))
    expect(reasons).toEqual([])
  })

  it('stop where the clock is past the deadline, not at it, and say how many of how many ways were tried', () => {
    const t = clock(0)
    const reasons: string[] = []
    const got: number[][][] = []
    // the clock is read before each grouping: 0, 50 and 100 (the deadline itself) pass, 150 does not
    for (const arcs of groupingsWithinBudget(undefined, 4, 100, reasons)) {
      got.push(arcs)
      t.now += 50
    }
    expect(got).toHaveLength(3)
    expect(reasons).toEqual(['stopped after 3 of 11 ways to group the parts (time budget)'])
  })

  it('are the one way the caller chose, and the sentence counts one way', () => {
    clock(10)
    const chosen = [[0, 1], [2, 3]]
    const reasons: string[] = []
    expect([...groupingsWithinBudget(chosen, 4, 1_000_000, reasons)]).toEqual([chosen])
    expect(reasons).toEqual([])
    expect([...groupingsWithinBudget(chosen, 4, 5, reasons)]).toEqual([])
    expect(reasons).toEqual(['stopped after 0 of 1 ways to group the parts (time budget)'])
  })

  it('come from the order a caller gives (the hybrid planner keeps chosen overhangs first), the number of ways still counting all of them', () => {
    clock(0)
    const reasons: string[] = []
    const mine = [[[0, 1], [2, 3]], [[1, 2], [3, 0]]]
    expect([...groupingsWithinBudget(undefined, 4, 1_000_000, reasons, () => mine)]).toEqual(mine)
    clock(1000)
    expect([...groupingsWithinBudget(undefined, 4, 5, reasons, () => mine)]).toEqual([])
    expect(reasons).toEqual(['stopped after 0 of 11 ways to group the parts (time budget)'])
  })

  it('stop being read once the caller has what it wanted', () => {
    clock(0)
    const searched = vi.fn(function* () {
      yield* groupingsInOrder(4)
    })
    const loop = groupingsWithinBudget(undefined, 4, 1_000_000, [], searched)
    for (const _ of loop) break
    expect(searched).toHaveBeenCalledTimes(1)
    expect(loop.next().done).toBe(true)
  })
})

describe('each planner says how far it got when its time budget is spent', () => {
  // a negative budget is spent before the first grouping is looked at
  const details = (plan: ReturnType<typeof planTypeIIS>) => (isFailure(plan) ? plan.details : [])

  it('Type IIS in two steps', () => {
    expect(details(planTypeIIS(parts, { stages: 'two-step', enzymes: ['BsaI'], timeBudgetMs: -1 }))).toContain('stopped after 0 of 11 ways to group the parts (time budget)')
  })

  it('Gibson in two steps', () => {
    expect(details(planGibson(parts, { stages: 'two-step', timeBudgetMs: -1 }))).toContain('stopped after 0 of 11 ways to group the parts (time budget)')
  })

  it('Type IIS and Gibson together', () => {
    expect(details(planHybrid(parts, { enzymes: ['BsaI'], timeBudgetMs: -1 }))).toContain('stopped after 0 of 11 ways to group the parts (time budget)')
  })

  it('with the arcs chosen, they count one way', () => {
    const groups = [[0, 1], [2, 3]]
    expect(details(planTypeIIS(parts, { stages: 'two-step', enzymes: ['BsaI'], groups, timeBudgetMs: -1 }))).toContain('stopped after 0 of 1 ways to group the parts (time budget)')
    expect(details(planGibson(parts, { stages: 'two-step', groups, timeBudgetMs: -1 }))).toContain('stopped after 0 of 1 ways to group the parts (time budget)')
    expect(details(planHybrid(parts, { enzymes: ['BsaI'], groups, timeBudgetMs: -1 }))).toContain('stopped after 0 of 1 ways to group the parts (time budget)')
  })

  it('say nothing of it where they have time', () => {
    const plan = planGibson(parts, { stages: 'two-step', timeBudgetMs: 20000 })
    expect(details(plan).filter((d) => /time budget/.test(d))).toEqual([])
  })
})
