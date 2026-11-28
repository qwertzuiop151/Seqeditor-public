// The indexed `invertedRepeatConstraint` (2026-07-25 review §16.1) must return EXACTLY what the
// naive nested-loop version returned — same violations, same order, same `loop` value in the detail
// string. It is the dominant cost of codon optimization (3.23 ms of a 3.88 ms full scan at 3 kb),
// so it was worth speeding up; but codon output is scientific output, and "faster with slightly
// different results" would be a silent change to what the tool claims.
//
// This pins that by keeping the ORIGINAL implementation here as an oracle and comparing the two on
// random, repetitive, palindromic and degenerate-length inputs. If the fast path ever drifts, this
// fails with the exact sequence that broke it.
import { describe, it, expect } from 'vitest'
import { invertedRepeatConstraint, type Violation } from './constraints'
import { revComp } from '../../util/dna'
import { basesFrom } from '../cloning/cloningTestSequences'

/** The pre-optimization implementation, verbatim, as the oracle. */
function naiveInvertedRepeats(dna: string, minStem = 10, maxLoop = 50): Violation[] {
  const n = dna.length
  const out: Violation[] = []
  for (let i = 0; i + minStem <= n; i++) {
    const rc = revComp(dna.slice(i, i + minStem))
    const from = i + minStem
    const to = Math.min(n - minStem, i + minStem + maxLoop)
    for (let j = from; j <= to; j++) {
      if (dna.slice(j, j + minStem) === rc) {
        out.push({
          kind: 'hairpin',
          start: i,
          end: i + minStem,
          detail: `stem-loop: ${minStem}-bp inverted repeat, loop ${j - (i + minStem)} nt`,
        })
        break
      }
    }
  }
  return out
}

const rng = (seed: number) => () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff)
const rc = (s: string) => revComp(s)

describe('indexed inverted-repeat constraint == the naive one', () => {
  const check = (seq: string, minStem = 10, maxLoop = 50) => {
    const fast = invertedRepeatConstraint(minStem, maxLoop).violations(seq)
    expect(fast).toEqual(naiveInvertedRepeats(seq, minStem, maxLoop))
  }

  it('random sequences of many lengths', () => {
    const r = rng(1)
    for (const n of [0, 1, 9, 10, 11, 20, 40, 100, 500, 1500]) check(basesFrom(n, r))
  })

  it('a planted hairpin is found identically (and the loop length matches)', () => {
    const r = rng(2)
    const stem = basesFrom(10, r)
    for (const loop of [0, 1, 25, 50, 51]) {
      const seq = basesFrom(30, r) + stem + basesFrom(loop, r) + rc(stem) + basesFrom(30, r)
      check(seq)
    }
  })

  it('OVERLAPPING hairpins — several stems share partners', () => {
    const r = rng(3)
    const stem = basesFrom(12, r)
    check(basesFrom(20, r) + stem + basesFrom(5, r) + rc(stem) + basesFrom(5, r) + stem + basesFrom(5, r) + rc(stem) + basesFrom(20, r))
  })

  it('repetitive sequence (the worst case for the k-mer index: huge position lists)', () => {
    check('GCT'.repeat(400))
    check('AT'.repeat(600))
    check('A'.repeat(300) + 'T'.repeat(300)) // poly-A/poly-T: every stem is its own partner region
  })

  it('a palindrome, where a stem can be its own reverse complement', () => {
    const r = rng(4)
    const pal = 'GAATTCGAATTC'
    check(basesFrom(20, r) + pal + basesFrom(20, r))
    check(pal + pal + pal)
  })

  it('non-default minStem / maxLoop', () => {
    const r = rng(5)
    const seq = basesFrom(400, r)
    for (const [stem, loop] of [[6, 10], [8, 0], [15, 100], [4, 200]] as const) check(seq, stem, loop)
  })

  it('reports EVERY hairpin, not just the first (the removed `break` would have hidden this)', () => {
    const r = rng(6)
    const s1 = basesFrom(10, r)
    const s2 = basesFrom(10, r)
    const seq = s1 + basesFrom(5, r) + rc(s1) + basesFrom(40, r) + s2 + basesFrom(5, r) + rc(s2)
    const fast = invertedRepeatConstraint().violations(seq)
    expect(fast.length).toBeGreaterThan(1)
    expect(fast).toEqual(naiveInvertedRepeats(seq))
  })
})
