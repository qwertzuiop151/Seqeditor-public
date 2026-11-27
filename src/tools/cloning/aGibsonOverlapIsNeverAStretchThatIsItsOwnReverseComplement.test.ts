// A palindromic part (here ten GC pairs, 20 nt) between two parts is one overlap candidate that `pool` counts once, because its two strands lie on the same place; as an overlap it would anneal with itself.
// Before the fix the Gibson planner chose it as the overlap of the junction when it was the shortest that met the G/C rules, and the plan's own simulation then said
// "X and X (reverse strand) also overlap by 20 nt" (found by the review of the planners' edge-case gate, fuzz case 195). The overlap of every junction is now never its own reverse complement.
import { describe, expect, it } from 'vitest'
import { planCloning } from './planCloning'
import { isFailure, type CloningPart } from './cloningTypes'
import { ALL_SITES, randomDna } from './cloningTestSequences'

// the reverse complement written here, not taken from the code under test
const COMPLEMENT: Record<string, string> = { A: 'T', C: 'G', G: 'C', T: 'A' }
const reverseComplement = (s: string) => [...s].reverse().map((c) => COMPLEMENT[c]).join('')

const partsOf = (seed: number): CloningPart[] => [
  { id: 'X', name: 'X', sequence: randomDna(500, seed, ALL_SITES) },
  { id: 'G', name: 'G', sequence: 'GC'.repeat(10) },
  { id: 'Y', name: 'Y', sequence: randomDna(600, seed + 100, ALL_SITES) },
]

describe('the overlap of a Gibson junction', () => {
  // seeds 3, 5 and 6 are the ones that chose the palindrome before the fix; 1, 2 and 4 chose another overlap and stay as they were
  it.each([3, 5, 6, 1, 2, 4])('is not a palindrome and the plan is clean, with parts built from seed %i', (seed) => {
    for (const stages of ['single', 'auto'] as const) {
      const plan = planCloning(partsOf(seed), { chemistry: 'gibson', gibson: { stages } })
      expect(isFailure(plan)).toBe(false)
      if (isFailure(plan)) continue
      expect(plan.junctions.length).toBeGreaterThan(0)
      for (const j of plan.junctions) expect(j.sequence === reverseComplement(j.sequence), `${j.leftPart}|${j.rightPart} overlap ${j.sequence}`).toBe(false)
      expect(plan.verification.problems).toEqual([])
      expect(plan.verification.circleEqualsTarget).toBe(true)
    }
  })
})
