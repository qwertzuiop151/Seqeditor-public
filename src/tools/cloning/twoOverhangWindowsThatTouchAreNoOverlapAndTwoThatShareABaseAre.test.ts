// The windows of a tube may not overlap (typeIISWindows.ts chooseWindows): two that lie side by side, the end of one next to the start of the other, are fine; one shared base is an overlap.
// Found by the mutation test of the Custom cloning core (stage 2, level D): "touching is overlapping" was seen by no unit test and not by the gate against pydna.
import { describe, expect, it } from 'vitest'
import { chooseWindows, type CandidateSet, type WindowCandidate } from './typeIISWindows'
import { DEFAULT_RULES } from './cloningTypes'

const window = (start: number, seq: string) => ({ start, seq }) as unknown as WindowCandidate
const set = (...w: WindowCandidate[]): CandidateSet => ({ candidates: w, rejected: {} })

describe('chooseWindows', () => {
  // ACGA and TTGC differ at three places, and ACGA differs from the reverse complement of TTGC (GCAA) at two: compatible overhangs
  const a = 'ACGA'
  const b = 'TTGC'

  it('takes two windows side by side, either way round, also across the origin', () => {
    expect(chooseWindows([set(window(10, a)), set(window(14, b))], 100, DEFAULT_RULES)).not.toBeNull()
    expect(chooseWindows([set(window(14, b)), set(window(10, a))], 100, DEFAULT_RULES)).not.toBeNull()
    expect(chooseWindows([set(window(96, a)), set(window(0, b))], 100, DEFAULT_RULES)).not.toBeNull()
  })

  it('refuses two windows that share a base, and takes the next candidate of the junction instead', () => {
    expect(chooseWindows([set(window(10, a)), set(window(13, b))], 100, DEFAULT_RULES)).toBeNull()
    expect(chooseWindows([set(window(97, a)), set(window(0, b))], 100, DEFAULT_RULES)).toBeNull()
    const chosen = chooseWindows([set(window(10, a)), set(window(13, b), window(14, b))], 100, DEFAULT_RULES)
    expect(chosen?.map((w) => w.start)).toEqual([10, 14])
  })
})
