// Two plans are ranked in ONE place (planPreference.ts comparePlans): a clean plan first, then a circle that equals the construct, then fewer simulation problems, then fewer oligos.
// The planners (the fallback they keep while a clean plan is looked for) keep the plan they found first where two rank alike, because their order is the order of the better enzyme and
// the fewer reactions; planCloning (the ways to carry the short parts) has no such order and lets the oligo bases in all decide the tie. Before (26.11.2026), planCloning had a ranking of its
// own (clean, circle, problems, oligo bases; no count of oligos) next to the planners' (problems, oligos); the two chose another plan wherever two plans have as many oligos and differ in
// their bases, and giving the planners' tie to the bases would have replaced plans that the enzyme order had chosen.
import { describe, expect, it } from 'vitest'
import { better } from './planCloning'
import { betterPlan, comparePlans } from './planPreference'
import type { CloningPlan } from './cloningTypes'

const plan = (o: { equals?: boolean; problems?: number; oligos?: number[] }): CloningPlan =>
  ({
    verification: { circleEqualsTarget: o.equals ?? true, problems: Array.from({ length: o.problems ?? 0 }, (_, i) => `problem ${i}`) },
    primers: (o.oligos ?? [20, 20]).map((n) => ({ sequence: 'A'.repeat(n) })),
  }) as unknown as CloningPlan

describe('the ranking of two plans', () => {
  it('puts a clean plan first, then a circle that equals the construct, then fewer problems, then fewer oligos', () => {
    const clean = plan({ oligos: [20, 20, 20, 20] })
    const equalsWithProblem = plan({ problems: 1, oligos: [20, 20] })
    expect(comparePlans(clean, equalsWithProblem)).toBeLessThan(0)
    expect(comparePlans(equalsWithProblem, clean)).toBeGreaterThan(0)
    const differs = plan({ equals: false, problems: 0 })
    expect(comparePlans(equalsWithProblem, differs)).toBeLessThan(0)
    expect(comparePlans(differs, equalsWithProblem)).toBeGreaterThan(0)
    expect(comparePlans(plan({ problems: 1, oligos: [20, 20, 20, 20] }), plan({ problems: 2, oligos: [20, 20] }))).toBeLessThan(0)
    expect(comparePlans(plan({ oligos: [90, 90] }), plan({ oligos: [20, 20, 20] }))).toBeLessThan(0)
  })

  it('ranks two plans alike whatever their oligos are made of, as long as there are as many', () => {
    expect(comparePlans(plan({ oligos: [20, 20] }), plan({ oligos: [90, 90] }))).toBe(0)
    expect(comparePlans(plan({ problems: 2, oligos: [20, 20] }), plan({ problems: 2, oligos: [90, 90] }))).toBe(0)
  })
})

describe('the better of two plans the planners keep as the fallback', () => {
  it('is the plan with fewer problems, then the one with fewer oligos; with no plan yet the new one', () => {
    const few = plan({ problems: 1, oligos: [90, 90, 90] })
    const many = plan({ problems: 2, oligos: [20, 20] })
    expect(betterPlan(many, few)).toBe(few)
    expect(betterPlan(few, many)).toBe(few)
    const small = plan({ problems: 1, oligos: [90, 90] })
    expect(betterPlan(few, small)).toBe(small)
    expect(betterPlan(small, few)).toBe(small)
    expect(betterPlan(null, many)).toBe(many)
  })

  it('keeps the plan found first where two rank alike, however many oligo bases the later one saves', () => {
    const first = plan({ problems: 2, oligos: [90, 90] })
    const later = plan({ problems: 2, oligos: [20, 20] })
    expect(betterPlan(first, later)).toBe(first)
    expect(betterPlan(later, first)).toBe(later)
  })

  it('takes a circle that equals the construct over one that does not, though that lists more problems', () => {
    const differs = plan({ equals: false, problems: 0 })
    const equals = plan({ equals: true, problems: 2 })
    expect(betterPlan(differs, equals)).toBe(equals)
    expect(betterPlan(equals, differs)).toBe(equals)
  })
})

describe('the better of two ways to carry the short parts', () => {
  it('takes the plan with fewer oligos before the one with fewer oligo bases', () => {
    const fewer = plan({ oligos: [90, 90] })
    const cheaper = plan({ oligos: [20, 20, 20] })
    expect(better(cheaper, fewer)).toBe(fewer)
    expect(better(fewer, cheaper)).toBe(fewer)
  })

  it('lets the oligo bases in all decide where the plans rank alike, and the first stays on a tie', () => {
    const long = plan({ oligos: [30, 31] })
    const short = plan({ oligos: [30, 30] })
    expect(better(long, short)).toBe(short)
    expect(better(short, long)).toBe(short)
    const same = plan({ oligos: [31, 30] })
    expect(better(long, same)).toBe(long)
    expect(better(same, long)).toBe(same)
  })

  it('ranks by the same ranking as the planners before it looks at the bases', () => {
    const clean = plan({ oligos: [100, 100] })
    const withProblem = plan({ problems: 1, oligos: [20, 20] })
    expect(better(withProblem, clean)).toBe(clean)
    const differs = plan({ equals: false, oligos: [20, 20] })
    const equals = plan({ equals: true, problems: 3, oligos: [100, 100] })
    expect(better(differs, equals)).toBe(equals)
  })
})
