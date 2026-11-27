// The two GC denominators must stay two NAMED answers, not drift back into seven copies.
//
// Pinned because the merge that produced `countBases` was behaviour-preserving on purpose: the
// selection status bar and GC profile keep reading GC over the bases whose pairing is KNOWN, and
// the codon / silent / random windows keep reading it over the FULL length. On a sequence with Ns
// those are 8 percentage points apart, and a future "cleanup" that picks one would silently change
// what four windows report.
import { describe, it, expect } from 'vitest'
import { countBases, gcFractionOfKnown, gcFractionOfLength } from './dna'
import { countAtGc } from '../seqview/atgcContent'
import { gcFraction as gcProfileFraction } from '../tools/gc/gcProfile'
import { gcFraction as gcCodonConstraint } from '../tools/codon/constraints'
import { gcFraction as gcSilent } from '../tools/silent/silentMutation'
import { gcPercentOf } from '../tools/random/randomSequence'

const WITH_N = 'GGCCAATTNNNNAATT' // 4 GC, 8 AT, 4 N

describe('countBases', () => {
  it('separates the known-base count from the full length', () => {
    expect(countBases(WITH_N)).toEqual({ at: 8, gc: 4, known: 12, total: 16 })
  })

  it('is case-insensitive and counts U with T', () => {
    expect(countBases('ggccaatt')).toEqual(countBases('GGCCAATT'))
    expect(countBases('AUGC').at).toBe(2)
  })

  it('counts a gap or punctuation in the total but never as a known base', () => {
    expect(countBases('GC--')).toEqual({ at: 0, gc: 2, known: 2, total: 4 })
  })
})

describe('the two denominators are genuinely different', () => {
  it('differ on a sequence carrying ambiguity codes', () => {
    expect(gcFractionOfKnown(WITH_N)).toBeCloseTo(4 / 12, 10)
    expect(gcFractionOfLength(WITH_N)).toBeCloseTo(4 / 16, 10)
  })

  it('agree when every base is unambiguous', () => {
    expect(gcFractionOfKnown('GGCCAATT')).toBeCloseTo(gcFractionOfLength('GGCCAATT'), 10)
  })

  it('report an empty stretch differently, and that distinction is load-bearing', () => {
    // null = "nothing scorable here" (the GC profile draws a gap); 0 = "no GC in this stretch".
    expect(gcFractionOfKnown('NNNN')).toBeNull()
    expect(gcFractionOfLength('NNNN')).toBe(0)
  })
})

describe('each consumer keeps the denominator it had before the merge', () => {
  it('selection status bar and GC profile divide by the KNOWN bases', () => {
    expect(countAtGc(WITH_N).gcPercent).toBeCloseTo((4 / 12) * 100, 10)
    expect(gcProfileFraction(WITH_N)).toBeCloseTo(4 / 12, 10)
  })

  it('codon, silent-mutation and random-sequence divide by the FULL length', () => {
    expect(gcCodonConstraint(WITH_N)).toBeCloseTo(4 / 16, 10)
    expect(gcSilent(WITH_N)).toBeCloseTo(4 / 16, 10)
    expect(gcPercentOf(WITH_N)).toBeCloseTo((4 / 16) * 100, 10)
  })

  it('gcPercentOf no longer reads 0 % for a lowercase sequence', () => {
    // It compared against uppercase 'G'/'C' only, and this machine's GenBank files are lowercase.
    expect(gcPercentOf('ggccaatt')).toBe(50)
    expect(gcPercentOf('ggccaatt')).toBe(gcPercentOf('GGCCAATT'))
  })
})
