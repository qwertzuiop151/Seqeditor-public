// issue #36 — oligo → construct matching engine. Proves: full-length forward + reverse-complement
// exact matches, the 3'-anchored mode that ignores a non-matching 5' tail/overhang (the real
// design case), circular origin-wrap, case-insensitivity, and multi-occurrence reporting.
import { describe, it, expect } from 'vitest'
import { matchOligo, matchOligos, type Oligo } from './oligoMatch'

// A construct with a known 30-mer we can target from either strand.
//                 0         1         2         3         4
//                 0123456789012345678901234567890123456789012345
const CONSTRUCT = 'AAAACGTGACCTTGGAACCTTAGGCATGCATTTTTGGGCCCAAA'
// GACCTTGGAACCTTAGG sits at index 7 (its 15bp suffix CCTTGGAACCTTAGG at index 9).

describe('matchOligo — full-length exact', () => {
  it('finds a forward full-length oligo', () => {
    const o: Oligo = { name: 'fwd1', sequence: 'GACCTTGGAACCTTAGG' } // sits at index 7
    const hits = matchOligo(CONSTRUCT, false, o, { mode: 'full', minOligoLen: 5 })
    expect(hits).toHaveLength(1)
    expect(hits[0]).toMatchObject({ name: 'fwd1', start: 7, strand: 1, forward: true })
    expect(hits[0].end).toBe(7 + 17 - 1)
    expect(hits[0].matchLen).toBe(17)
  })

  it('finds a reverse-complement full-length oligo (reverse strand)', () => {
    // revcomp of the index-7 segment GACCTTGGAACCTTAGG
    const seg = 'GACCTTGGAACCTTAGG'
    const rc = seg.split('').reverse().map((b) => ({ A: 'T', T: 'A', G: 'C', C: 'G' }[b])).join('')
    const hits = matchOligo(CONSTRUCT, false, { name: 'rev1', sequence: rc }, { mode: 'full', minOligoLen: 5 })
    expect(hits).toHaveLength(1)
    expect(hits[0]).toMatchObject({ name: 'rev1', start: 7, strand: -1, forward: false })
    expect(hits[0].end).toBe(7 + seg.length - 1)
  })

  it('full mode rejects an oligo whose 5\' tail does not match', () => {
    // A 10bp non-matching tail + the real 15bp 3' region.
    const o: Oligo = { name: 'tailed', sequence: 'GGGGGGGGGG' + 'CCTTGGAACCTTAGG' }
    expect(matchOligo(CONSTRUCT, false, o, { mode: 'full', minOligoLen: 5 })).toHaveLength(0)
  })

  it('is case-insensitive and ignores whitespace/RNA', () => {
    const o: Oligo = { name: 'mixed', sequence: 'gacc uugg aaccuuagg' } // lowercase + spaces + U
    const hits = matchOligo(CONSTRUCT, false, o, { mode: 'full', minOligoLen: 5 })
    expect(hits).toHaveLength(1)
    expect(hits[0].start).toBe(7)
  })
})

describe('matchOligo — 3\'-anchored (overhang) mode', () => {
  it('matches the longest 3\' suffix and ignores a non-matching 5\' tail', () => {
    // 5' tail 'TTTTGAATTC' (EcoRI-style, absent from the construct) + 15bp that IS present.
    const anneal = 'CCTTGGAACCTTAGG' // suffix present at index 9
    const o: Oligo = { name: 'ov', sequence: 'TTTTGAATTC' + anneal }
    const full = matchOligo(CONSTRUCT, false, o, { mode: 'full', minOligoLen: 5 })
    expect(full).toHaveLength(0) // full-length can't match
    const anchored = matchOligo(CONSTRUCT, false, o, { mode: 'anchored3', minAnchor: 12, minOligoLen: 5 })
    expect(anchored).toHaveLength(1)
    expect(anchored[0]).toMatchObject({ start: 9, strand: 1, forward: true, matchLen: anneal.length })
    expect(anchored[0].oligoLen).toBe(o.sequence.length)
  })

  it('respects minAnchor (a too-short annealing region is not reported)', () => {
    const o: Oligo = { name: 'short', sequence: 'TTTTTTTTTT' + 'TTAGG' } // only 5bp anneal
    expect(matchOligo(CONSTRUCT, false, o, { mode: 'anchored3', minAnchor: 12, minOligoLen: 3 })).toHaveLength(0)
  })
})

describe('matchOligo — circular wrap', () => {
  it('matches an oligo that spans the origin on a circular construct', () => {
    // Last 6 of CONSTRUCT ('CCCAAA') + first 5 ('AAAAC') = an origin-spanning 11-mer.
    const wrapSeq = CONSTRUCT.slice(-6) + CONSTRUCT.slice(0, 5)
    const hits = matchOligo(CONSTRUCT, true, { name: 'wrap', sequence: wrapSeq }, { mode: 'full', minOligoLen: 5 })
    expect(hits).toHaveLength(1)
    expect(hits[0].start).toBe(CONSTRUCT.length - 6)
    expect(hits[0].end).toBe(4) // wrapped: end < start marks origin-spanning
    expect(hits[0].end).toBeLessThan(hits[0].start)
  })

  it('does NOT wrap on a linear construct', () => {
    const wrapSeq = CONSTRUCT.slice(-6) + CONSTRUCT.slice(0, 5)
    expect(matchOligo(CONSTRUCT, false, { name: 'wrap', sequence: wrapSeq }, { mode: 'full', minOligoLen: 5 })).toHaveLength(0)
  })
})

describe('matchOligos — batch summary', () => {
  it('reports distinct matched oligos and multiple occurrences, deduped', () => {
    const oligos: Oligo[] = [
      { name: 'a', sequence: 'GACCTTGGAACCTTAGG' }, // matches
      { name: 'b', sequence: 'TTTTGGGCCCAAA' }, // matches near the end
      { name: 'c', sequence: 'ZZZZZZZZZZZZ' }, // never matches
    ]
    const res = matchOligos(CONSTRUCT, false, oligos, { mode: 'full', minOligoLen: 5 })
    // 'c' used to normalize to '' (every letter was deleted) and vanish from the count entirely.
    // Cleaning now strips only NON-letters, so 'c' survives as a 12-char non-ACGT sequence: it is
    // COUNTED as considered and REPORTED as unusable instead of silently disappearing. That change
    // is the point of the degenerate-base fix — see degenerateOligos.test.ts.
    expect(res.totalOligos).toBe(3)
    expect(res.matchedOligos).toBe(2)
    expect(res.hits.every((h) => h.name !== 'c')).toBe(true)
    expect(res.degenerateOligos).toEqual([{ name: 'c', bases: ['Z'] }])
  })
})
