// How the simulation of a Gibson reaction finds the overlap of two neighbouring fragments (planTubes.ts overlapOf): the longest suffix of the first that is a prefix of the second, at least the
// shortest join (15 nt) and shorter than both. Found by the mutation test of the Custom cloning core (stage 2, level D): an overlap of exactly the shortest length not found, and a fragment that
// lies wholly inside the other taken for an overlap, were seen by no unit test.
import { describe, expect, it } from 'vitest'
import { MIN_OVERLAP, overlapOf } from './planTubes'
import { randomDna } from './cloningTestSequences'

describe('overlapOf', () => {
  const ov = randomDna(MIN_OVERLAP, 1)
  const a = randomDna(40, 2) + ov
  const b = ov + randomDna(40, 3)

  it('finds an overlap of exactly the shortest join, and none when the join must be one base longer', () => {
    expect(overlapOf(a, b, MIN_OVERLAP)).toBe(MIN_OVERLAP)
    expect(overlapOf(a, b, MIN_OVERLAP + 1)).toBe(0)
  })

  it('takes the longest of the overlaps there are', () => {
    const long = randomDna(30, 4)
    expect(overlapOf(randomDna(40, 5) + long, long + randomDna(40, 6), MIN_OVERLAP)).toBe(30)
  })

  it('an overlap is shorter than both fragments: a fragment that is the end of the other is no overlap with it', () => {
    const inside = randomDna(30, 7)
    expect(overlapOf(randomDna(40, 8) + inside, inside, MIN_OVERLAP)).toBe(0)
    expect(overlapOf(inside, inside + randomDna(40, 9), MIN_OVERLAP)).toBe(0)
  })
})
