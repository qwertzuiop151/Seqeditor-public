// Of two plans (two ways of handing the short parts to their neighbours) the better one is kept: clean first, then the one whose simulated circle equals the construct, then the one with fewer
// simulation problems, then the one with fewer oligo bases in all, and on a tie the first stays. Found by the mutation test of the Custom cloning core (stage 2, level D): turning the first
// rule round (an unclean plan beats a clean one) was seen by no unit test and not by the gate against pydna.
import { describe, expect, it } from 'vitest'
import { better } from './planCloning'
import type { CloningPlan } from './cloningTypes'

const plan = (o: { equals: boolean; problems?: number; oligos?: number[] }): CloningPlan =>
  ({
    verification: { circleEqualsTarget: o.equals, problems: Array.from({ length: o.problems ?? 0 }, (_, i) => `problem ${i}`) },
    primers: (o.oligos ?? [20]).map((n) => ({ sequence: 'A'.repeat(n) })),
  }) as unknown as CloningPlan

describe('the better of two plans', () => {
  it('a clean plan beats a plan with a simulation problem, whichever of them comes first and however many oligo bases it saves', () => {
    const clean = plan({ equals: true, oligos: [100, 100] })
    const unclean = plan({ equals: true, problems: 1, oligos: [20, 20] })
    expect(better(unclean, clean)).toBe(clean)
    expect(better(clean, unclean)).toBe(clean)
  })

  it('a plan whose circle does not equal the construct is not clean, however few problems it lists', () => {
    const clean = plan({ equals: true })
    const wrongCircle = plan({ equals: false })
    expect(better(wrongCircle, clean)).toBe(clean)
    expect(better(clean, wrongCircle)).toBe(clean)
  })

  it('of two plans that are not clean the one whose circle equals the construct wins, though it lists more problems', () => {
    const reproduces = plan({ equals: true, problems: 3 })
    const doesNot = plan({ equals: false, problems: 1 })
    expect(better(doesNot, reproduces)).toBe(reproduces)
    expect(better(reproduces, doesNot)).toBe(reproduces)
  })

  it('then the one with fewer problems', () => {
    const few = plan({ equals: true, problems: 1, oligos: [100] })
    const many = plan({ equals: true, problems: 3, oligos: [20] })
    expect(better(many, few)).toBe(few)
    expect(better(few, many)).toBe(few)
  })

  it('then the one with fewer oligo bases in all; on a tie the first stays', () => {
    const short = plan({ equals: true, oligos: [30, 30] })
    const long = plan({ equals: true, oligos: [30, 31] })
    expect(better(long, short)).toBe(short)
    expect(better(short, long)).toBe(short)
    const same = plan({ equals: true, oligos: [31, 30] })
    expect(better(long, same)).toBe(long)
    expect(better(same, long)).toBe(same)
  })

  it('with no plan yet the new one is the better', () => {
    const only = plan({ equals: false, problems: 5 })
    expect(better(null, only)).toBe(only)
  })
})
