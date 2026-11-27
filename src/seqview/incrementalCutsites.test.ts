// The incremental cut-site pass must equal the full one. Exactly, every time.
//
// This is the gate the whole optimisation rests on: recomputing only around an edit is only
// allowed if the answer is indistinguishable from recomputing everything. A cut site in the wrong
// place is not a slow program, it is a wrong statement about where an enzyme cuts — and it would
// be invisible, because the map would still look like a map.
//
// So the property is asserted over RANDOM edits rather than over a handful of chosen ones: the
// failure this guards against (a positional field nobody thought to shift, a site that straddles
// the window edge, a duplicate near the caret) hides in the cases nobody would pick by hand. The
// oracle is the function being replaced, so there is nothing to keep in sync.
//
// `id` is excluded from the comparison and only from `id`: it is a fresh shortid per computation,
// so demanding equality there would assert that we never reuse a cached site, which is precisely
// what the optimisation does.
import { describe, it, expect } from 'vitest'
import {
  cutSequenceByRestrictionEnzyme,
  defaultEnzymesByName,
} from '@teselagen/sequence-utils'
import { cutsitesAfterEdit, diffSplice, enzymeKeyOf, SPAN } from './incrementalCutsites'
import type { CutsiteCache, FullCompute } from './incrementalCutsites'
import type { CutsitesByName, EnzymeDef } from './cutsiteTypes'

/** Exactly what OVE's getCutsitesFromSequence does, and it is the oracle. */
const full: FullCompute = (sequence, circular, enzymes) => {
  const out: CutsitesByName = {}
  for (const e of enzymes) {
    const cuts = cutSequenceByRestrictionEnzyme(sequence, circular, e)
    if (cuts.length) out[e.name] = cuts
  }
  return out
}

/** Deterministic, so a failure can be reproduced from the seed alone. */
function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const ENZYMES: EnzymeDef[] = Object.values(defaultEnzymesByName as Record<string, EnzymeDef>)
  .filter((e) => e && e.name && e.site)
  .slice(0, 80)

function randomSeq(rnd: () => number, n: number): string {
  let s = ''
  for (let i = 0; i < n; i++) s += 'ACGT'[Math.floor(rnd() * 4)]
  return s
}

/** Strip only the ids; everything else must match field for field. */
function comparable(r: CutsitesByName) {
  const out: Record<string, unknown[]> = {}
  for (const k of Object.keys(r).sort()) {
    out[k] = r[k]
      .slice()
      .sort((a, b) => a.start - b.start || a.end - b.end)
      .map((c) => {
        const { id, ...rest } = c
        void id
        return rest
      })
  }
  return out
}

describe('diffSplice finds the single edit', () => {
  it('reports a deletion', () => {
    expect(diffSplice('AAACCCGGG', 'AAAGGG')).toEqual({ at: 3, removed: 3, inserted: 0 })
  })
  it('reports an insertion', () => {
    expect(diffSplice('AAAGGG', 'AAACCCGGG')).toEqual({ at: 3, removed: 0, inserted: 3 })
  })
  it('reports a replacement', () => {
    expect(diffSplice('AAACCCGGG', 'AAATTTTGGG')).toEqual({ at: 3, removed: 3, inserted: 4 })
  })
  it('says nothing changed', () => {
    expect(diffSplice('ACGT', 'ACGT')).toBeNull()
  })
})

describe('a locally recomputed cut-site map equals a fully recomputed one', () => {
  for (const circular of [false, true]) {
    it(`over 60 random edits on a ${circular ? 'circular' : 'linear'} construct`, () => {
      const rnd = mulberry32(circular ? 20260830 : 424242)
      let seq = randomSeq(rnd, 4000)
      let cache: CutsiteCache = {
        sequence: seq,
        enzymeKey: enzymeKeyOf(ENZYMES),
        circular,
        result: full(seq, circular, ENZYMES),
      }
      let localPasses = 0
      for (let step = 0; step < 60; step++) {
        const at = Math.floor(rnd() * (seq.length - 2 * SPAN - 40)) + SPAN + 10
        const del = Math.floor(rnd() * 20)
        const ins = randomSeq(rnd, Math.floor(rnd() * 10))
        const next = seq.slice(0, at) + ins + seq.slice(at + del)
        if (next === seq) continue

        const got = cutsitesAfterEdit(cache, next, circular, ENZYMES, full)
        const want = full(next, circular, ENZYMES)
        expect(comparable(got.result), `step ${step} at ${at} -${del} +${ins.length}`).toEqual(
          comparable(want),
        )
        if (got.local) localPasses++
        cache = { sequence: next, enzymeKey: cache.enzymeKey, circular, result: got.result }
        seq = next
      }
      // A pass that declines every time would also be "correct" and would save nothing, so the
      // test states that the local route is the one actually being taken.
      expect(localPasses).toBeGreaterThan(40)
    })
  }

  it('declines when the enzyme set changes, rather than answering from a stale cache', () => {
    const rnd = mulberry32(7)
    const seq = randomSeq(rnd, 1200)
    const cache: CutsiteCache = {
      sequence: seq,
      enzymeKey: enzymeKeyOf(ENZYMES),
      circular: false,
      result: full(seq, false, ENZYMES),
    }
    const fewer = ENZYMES.slice(0, 20)
    const got = cutsitesAfterEdit(cache, seq.slice(0, 600) + seq.slice(610), false, fewer, full)
    expect(got.local).toBe(false)
    expect(comparable(got.result)).toEqual(
      comparable(full(seq.slice(0, 600) + seq.slice(610), false, fewer)),
    )
  })

  it('an unchanged sequence is answered from the cache without recomputing', () => {
    const rnd = mulberry32(11)
    const seq = randomSeq(rnd, 800)
    const result = full(seq, false, ENZYMES)
    const got = cutsitesAfterEdit(
      { sequence: seq, enzymeKey: enzymeKeyOf(ENZYMES), circular: false, result },
      seq,
      false,
      ENZYMES,
      () => {
        throw new Error('must not recompute an unchanged sequence')
      },
    )
    expect(got.result).toBe(result)
  })

  it('an edit at the origin of a circular construct falls back instead of guessing', () => {
    const rnd = mulberry32(99)
    const seq = randomSeq(rnd, 2000)
    const cache: CutsiteCache = {
      sequence: seq,
      enzymeKey: enzymeKeyOf(ENZYMES),
      circular: true,
      result: full(seq, true, ENZYMES),
    }
    const next = seq.slice(0, 3) + seq.slice(8) // three bases in: inside the origin guard
    const got = cutsitesAfterEdit(cache, next, true, ENZYMES, full)
    expect(got.local).toBe(false)
    expect(comparable(got.result)).toEqual(comparable(full(next, true, ENZYMES)))
  })
})
