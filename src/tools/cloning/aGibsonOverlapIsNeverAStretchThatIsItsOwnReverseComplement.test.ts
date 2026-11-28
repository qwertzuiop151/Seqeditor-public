// A palindromic part (here ten GC pairs, 20 nt) between two parts is one overlap candidate that `pool` counts once, because its two strands lie on the same place; as an overlap it would anneal with itself.
// Before the fix the Gibson planner chose it as the overlap of the junction when it was the shortest that met the G/C rules, and the plan's own simulation then said
// "X and X (reverse strand) also overlap by 20 nt" (found by the review of the planners' edge-case gate, fuzz case 195). The overlap of every junction is now never its own reverse complement.
import { describe, expect, it } from 'vitest'
import { planCloning } from './planCloning'
import { isFailure, type CloningPart } from './cloningTypes'
import { part, rc } from './cloningTestSequences'

// rc (cloningTestSequences.ts) is a reverse complement of its own, not taken from the code under test

const partsOf = (seed: number): CloningPart[] => [
  part('X', 500, seed),
  { id: 'G', name: 'G', sequence: 'GC'.repeat(10) },
  part('Y', 600, seed + 100),
]

describe('the overlap of a Gibson junction', () => {
  // seeds 3, 5 and 6 are the ones that chose the palindrome before the fix; 1, 2 and 4 chose another overlap and stay as they were
  it.each([3, 5, 6, 1, 2, 4])('is not a palindrome and the plan is clean, with parts built from seed %i', (seed) => {
    for (const stages of ['single', 'auto'] as const) {
      const plan = planCloning(partsOf(seed), { chemistry: 'gibson', gibson: { stages } })
      expect(isFailure(plan)).toBe(false)
      if (isFailure(plan)) continue
      expect(plan.junctions.length).toBeGreaterThan(0)
      for (const j of plan.junctions) expect(j.sequence === rc(j.sequence), `${j.leftPart}|${j.rightPart} overlap ${j.sequence}`).toBe(false)
      expect(plan.verification.problems).toEqual([])
      expect(plan.verification.circleEqualsTarget).toBe(true)
    }
  })
})
