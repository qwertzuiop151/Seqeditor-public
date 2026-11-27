// Pure-core tests for the digest planner (module 1). Cut positions are synthetic so no real
// enzyme defs are needed; the getCutsitesFromSequence integration is exercised live.
import { describe, it, expect } from 'vitest'
import {
  fragmentsFromCuts, scoreCombination, findBestDigests, clampComboSize, comboSizeFromHigh, comboSizeFromLow, combinations, compareDigestQuality,
  MAX_ENZYMES_PER_DIGEST, DEFAULT_DIGEST_OPTIONS, type DigestCombo, type DigestOptions,
} from './digestModel'
import { bandSeparation, worstBandMargin } from './gelModel'

describe('fragmentsFromCuts (circular)', () => {
  it('computes circular gaps between cut positions, sorted', () => {
    // cuts at 100,400,900 on a 1000 bp circle → gaps 300, 500, and the 900→100 wrap = 200
    expect(fragmentsFromCuts([400, 100, 900], 1000)).toEqual([200, 300, 500])
  })
  it('a single cut on a circle yields one full-length linear fragment', () => {
    expect(fragmentsFromCuts([900], 1000)).toEqual([1000])
  })
  it('no cuts → no fragments', () => {
    expect(fragmentsFromCuts([], 1000)).toEqual([])
  })
  it('bug #7: drops a 0-length fragment (cuts at both 0 and seqLen collapse to one band)', () => {
    // Cuts at 0 and 1000 on a 1000 bp circle are the SAME physical position → one band of 1000,
    // not a spurious 0-length one (which used to blow up log10 downstream).
    expect(fragmentsFromCuts([0, 1000], 1000)).toEqual([1000])
  })
})

describe('fragmentsFromCuts (linear)', () => {
  it('includes the sequence ends → n cuts give n+1 fragments, nothing wraps', () => {
    // linear 1000 bp cut at 100/400/900 → ends 0..100, 100..400, 400..900, 900..1000
    expect(fragmentsFromCuts([400, 100, 900], 1000, false)).toEqual([100, 100, 300, 500])
  })
  it('a single cut on a linear molecule yields TWO fragments (not one wrapped band)', () => {
    expect(fragmentsFromCuts([900], 1000, false)).toEqual([100, 900])
  })
  it('no cuts on a linear molecule → one full-length fragment', () => {
    expect(fragmentsFromCuts([], 1000, false)).toEqual([1000])
  })
})

describe('scoreCombination (filters + evenness)', () => {
  const opts = { ...DEFAULT_DIGEST_OPTIONS, minFrag: 200, minDiff: 0.1, minFrags: 2, maxFrags: 8 }
  it('accepts a well-spread pattern with a positive score', () => {
    const s = scoreCombination([200, 300, 500], opts)
    expect(s).not.toBeNull()
    expect(s!).toBeGreaterThan(0)
  })
  it('rejects a band below minFrag', () => {
    expect(scoreCombination([100, 300], opts)).toBeNull()
  })
  it('rejects two bands closer than minDiff', () => {
    expect(scoreCombination([300, 310], opts)).toBeNull()
  })
  it('rejects too few bands', () => {
    expect(scoreCombination([500], opts)).toBeNull()
  })
})

describe('findBestDigests', () => {
  it('finds valid combos, drops rejected ones, dedupes by pattern', () => {
    const positions = { A: [100, 400], B: [900] }
    const combos = findBestDigests(positions, 1000, {
      ...DEFAULT_DIGEST_OPTIONS,
      minFrag: 100,
      minDiff: 0.1,
      minFrags: 2,
      comboSize: [1, 2],
      topN: 10,
    })
    const byEnz = combos.map((c) => c.enzymes.join('+'))
    // A alone → [300,700] valid; A+B → [200,300,500] valid; B alone → [1000] rejected (1 band).
    expect(byEnz).toContain('A')
    expect(byEnz).toContain('A+B')
    expect(byEnz).not.toContain('B')
    const ab = combos.find((c) => c.enzymes.join('+') === 'A+B')!
    expect(ab.fragments).toEqual([200, 300, 500])
  })

  it('ranks fewer-enzyme digests first (single A before double A+B)', () => {
    const positions = { A: [100, 400], B: [900] }
    const combos = findBestDigests(positions, 1000, { ...DEFAULT_DIGEST_OPTIONS, minFrag: 100, minDiff: 0.1, minFrags: 2, comboSize: [1, 2], topN: 10 })
    const byEnz = combos.map((c) => c.enzymes.join('+'))
    expect(byEnz.indexOf('A')).toBeLessThan(byEnz.indexOf('A+B')) // 1 enzyme outranks 2, cheaper digest
  })
})

// Whole-app review 22.11.2026: the range had no upper bound and every keystroke enumerated all
// combinations while rendering. Backspace then "3" in the upper field made [1, 13]: with 54 cutting
// enzymes that is 10^12 combinations, and the whole app stopped responding.
describe('enzymes per digest are bounded', () => {
  // The bound is 3: comparing two plasmids with up to five enzymes took 40 s (measured 22.11.2026).
  it('clamps the range to 1..MAX_ENZYMES_PER_DIGEST with the low end not above the high end', () => {
    expect(MAX_ENZYMES_PER_DIGEST).toBe(3)
    expect(clampComboSize([1, 2])).toEqual([1, 2])
    expect(clampComboSize([1, 13])).toEqual([1, 3])
    expect(clampComboSize([13, 2])).toEqual([3, 3])
    expect(clampComboSize([0, 0])).toEqual([1, 1])
    expect(clampComboSize([NaN, Infinity])).toEqual([1, 1])
    expect(clampComboSize([1.6, 2.4])).toEqual([2, 2])
  })

  it('the keystrokes of the report end in a small range', () => {
    // Upper field shows 2. Backspace: the field is empty, the range stays. Then "3" lands behind the
    // digit the field shows again ("23"): the last digit typed is the value.
    expect(comboSizeFromHigh('', [1, 2])).toEqual([1, 2])
    expect(comboSizeFromHigh('23', [1, 2])).toEqual([1, 3])
    expect(comboSizeFromHigh('13', [1, 1])).toEqual([1, 3])
    // Lower field: Backspace then "2" used to give low 12 above high 2 (an empty range, then C(n,12)).
    expect(comboSizeFromLow('', [1, 2])).toEqual([1, 2])
    expect(comboSizeFromLow('12', [1, 2])).toEqual([2, 2])
    expect(comboSizeFromLow('3', [1, 2])).toEqual([3, 3]) // the high end follows upward
    expect(comboSizeFromHigh('1', [2, 3])).toEqual([1, 1]) // the low end follows downward
    expect(comboSizeFromHigh('9', [1, 2])).toEqual([1, 3])
    expect(comboSizeFromHigh('5', [1, 2])).toEqual([1, 3])
  })

  it('the enumeration itself never goes beyond the bound, whatever the options hold', () => {
    // 20 enzymes with one cut each and settings that reject nothing; [5, 13] is read as exactly the bound.
    const positions = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`E${i}`, [100 + i * 250]]))
    const combos = findBestDigests(positions, 6000, { ...DEFAULT_DIGEST_OPTIONS, minFrag: 1, minFrags: 1, maxFrags: 99, minDiff: 0, comboSize: [5, 13], topN: 40 })
    expect(combos.length).toBeGreaterThan(0)
    expect(combos.every((c) => c.enzymes.length === MAX_ENZYMES_PER_DIGEST)).toBe(true)
  })
})

// Not every combination is tried: a combination with too many bands, or with a band below the minimum,
// is not extended (a further enzyme only adds cuts). On a genome with hundreds of cutting enzymes that
// is what keeps the search short.
// The claim is that the answer is the SAME as trying them all; this is that comparison, against the
// enumeration as it was (kept here, word for word in its logic, as the reference).
describe('findBestDigests gives the result of trying every combination', () => {
  function tryingEveryCombination(positionsByEnzyme: Record<string, number[]>, seqLen: number, opts: DigestOptions, circular: boolean): DigestCombo[] {
    const cutting = Object.keys(positionsByEnzyme).filter((e) => positionsByEnzyme[e].length > 0)
    const results: DigestCombo[] = []
    const [lo, hi] = clampComboSize(opts.comboSize)
    for (let size = lo; size <= hi; size++) {
      for (const combo of combinations(cutting, size)) {
        const frags = fragmentsFromCuts(combo.flatMap((e) => positionsByEnzyme[e]), seqLen, circular)
        if (frags.length === 0) continue
        const score = scoreCombination(frags, opts)
        if (score !== null) results.push({ enzymes: combo, fragments: frags, n: frags.length, score })
      }
    }
    const ranked = results
      .map((r) => ({ r, q: { enzymeCount: r.enzymes.length, largestFragment: Math.max(...r.fragments), score: r.score, ...bandSeparation(r.fragments), margin: worstBandMargin(r.fragments)?.margin ?? 0 } }))
      .sort((a, b) => compareDigestQuality(a.q, b.q, opts.preferShort))
    const seen = new Set<string>()
    const unique: DigestCombo[] = []
    for (const { r } of ranked) {
      const key = r.fragments.join(',')
      if (!seen.has(key)) {
        seen.add(key)
        unique.push(r)
      }
      if (unique.length >= opts.topN) break
    }
    return unique
  }

  /** A made-up construct: `enzymes` enzymes with 1 to `maxCuts` cuts each at pseudo-random positions. */
  function madeUp(seed: number, seqLen: number, enzymes: number, maxCuts: number): Record<string, number[]> {
    let s = seed >>> 0
    const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32)
    const out: Record<string, number[]> = {}
    for (let e = 0; e < enzymes; e++) out[`E${String(e).padStart(2, '0')}`] = Array.from({ length: 1 + Math.floor(rnd() * maxCuts) }, () => Math.floor(rnd() * seqLen))
    out.none = [] // an enzyme that does not cut is not part of any combination
    return out
  }

  const settings: [string, Partial<DigestOptions>][] = [
    ['default settings', {}],
    ['two bands allowed, small bands allowed', { minFrags: 2, minFrag: 50 }],
    ['a maximum band size (a rule a further cut can repair)', { maxFrag: 3000, minFrags: 2 }],
    ['nothing rejected', { minFrag: 0, minFrags: 1, maxFrags: 99, minDiff: 0 }],
    ['prefer small fragments', { preferShort: true }],
  ]

  for (const [label, over] of settings) {
    it(`${label}: the whole range of enzyme counts, circular and linear, three constructs`, () => {
      for (const seed of [1, 2, 3]) {
        const positions = madeUp(seed, 6000, 14, 4)
        for (const circular of [true, false]) {
          const opts: DigestOptions = { ...DEFAULT_DIGEST_OPTIONS, ...over, comboSize: [1, MAX_ENZYMES_PER_DIGEST], topN: 25 }
          expect(findBestDigests(positions, 6000, opts, circular)).toEqual(tryingEveryCombination(positions, 6000, opts, circular))
        }
      }
    })
  }

  it('the largest count only (the range starts above 1)', () => {
    const positions = madeUp(7, 9000, 13, 3)
    const opts: DigestOptions = { ...DEFAULT_DIGEST_OPTIONS, minFrags: 2, minFrag: 20, minDiff: 0.02, maxFrags: 12, comboSize: [MAX_ENZYMES_PER_DIGEST, MAX_ENZYMES_PER_DIGEST], topN: 25 }
    const fast = findBestDigests(positions, 9000, opts, true)
    expect(fast).toEqual(tryingEveryCombination(positions, 9000, opts, true))
    expect(fast.length).toBeGreaterThan(0) // otherwise two empty lists were compared
  })
})
