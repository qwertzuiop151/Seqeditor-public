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
import { readFileSync } from 'node:fs'
import { adjustGc } from '../tools/silent/silentMutation'
import { gcPercentOf } from '../tools/random/randomSequence'
import { defaultConstraintSet, repair } from '../tools/codon/constraints'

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

  it('silent-mutation and random-sequence divide by the FULL length', () => {
    // the silent-mutation window reports the GC it starts from as `gcBefore`: ATG GCC AAT TNN NNA ATT has 18 bases and 4 of them are G or C, 4 of 18 (22.2 %) over the full length; over the 12 known bases it would be 4 of 12
    expect(adjustGc({ offset: 0, sequence: 'ATGGCCAATTNNNNAATT' }, 0.5).gcBefore).toBeCloseTo(4 / 18, 10)
    expect(gcPercentOf(WITH_N)).toBeCloseTo((4 / 16) * 100, 10)
  })

  it('the codon repair judges the GC of the whole sequence over its FULL length: unknown bases stay in the denominator', () => {
    // ten Trp codons (TGG, 2 of 3 bases G or C, no synonym) and ten unknown codons (NNN): 20 of 60 bases is 33 %, inside the window of 20 to 55 % that the default set holds; over the 30
    // known bases it would be 20 of 30, 67 %, outside it
    const cs = defaultConstraintSet('chloroplast')
    expect(cs.gc).toEqual({ gcMin: 0.2, gcMax: 0.55 })
    const withN = repair('TGG'.repeat(10) + 'NNN'.repeat(10), cs, {})
    expect(withN.unresolved.filter((v) => v.kind === 'gc_global')).toEqual([])
    // control: the known bases alone are outside the window, and the repair says so (nothing can change them: Trp has one codon)
    const known = repair('TGG'.repeat(10), cs, {})
    expect(known.unresolved.filter((v) => v.kind === 'gc_global').map((v) => v.detail)).toEqual(['GC 0.667 outside [0.2, 0.55]'])
  })

  it('the codon constraints and the silent mutations count with the shared functions and keep no counter of their own (a guard on the source, in addition to the behaviour above and in adjustGc)', () => {
    for (const file of ['../tools/codon/constraints.ts', '../tools/silent/silentMutation.ts']) {
      const source = readFileSync(new URL(file, import.meta.url), 'utf8')
      expect(source, file).toContain('gcFractionOfLength')
      expect(source, file).not.toMatch(/function countGc|const gcCount =|\[\.\.\.s\]\.filter\(\(c\) => GC\.has/)
    }
  })

  it('gcPercentOf no longer reads 0 % for a lowercase sequence', () => {
    // It compared against uppercase 'G'/'C' only, and this machine's GenBank files are lowercase.
    expect(gcPercentOf('ggccaatt')).toBe(50)
    expect(gcPercentOf('ggccaatt')).toBe(gcPercentOf('GGCCAATT'))
  })
})
