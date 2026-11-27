// issue #36 vs issue #54 — "Annotate primers" (Full length + 3′-anchored) and "Remove incomplete" are INVERSE
// operations, and that is deliberate (2026-07-25).
//
// The point that is easy to get wrong (it was got wrong once): the anchored mode is a
// SUPERSET of full length. matchOligo starts at L = oligo length and walks DOWN, breaking at the
// first hit — so a fully present oligo is annotated at full length, and only an oligo whose 5′ tail
// is absent falls back to its 3′ suffix. "Remove incomplete" then strips exactly those partial
// annotations again, leaving the set that "Full length only" would have produced.
//
// This test pins that relationship so nobody "fixes" remove-incomplete into sparing the partial
// hits — that would break the intended round trip.
import { describe, it, expect } from 'vitest'
import { matchOligos, type Oligo } from './oligoMatch'
import { findIncompletePrimers, type PrimerLike } from './incompletePrimers'

// Oligo 1 sits in the construct in full.
const OLIGO_WHOLE = 'ATGCGTACCTTGGAACCTTA'
// Oligo 2 carries a 5′ restriction tail that is NOT in the template; only its 3′ region anneals.
const ANNEAL = 'ACGTTGCATCCGGATTACGA'
const TAIL = 'GGATCCGCGC'
const OLIGO_TAILED = TAIL + ANNEAL

// The spacer must NOT end in C: the tail ends 'GCGC', so a C directly in front of the annealing
// region would let the matcher legitimately extend the hit by one base (it did, and the test caught
// my sloppy fixture rather than a bug).
const CONSTRUCT = 'TTTTTTTTTT' + OLIGO_WHOLE + 'AAAAAAAAAAAAAAAAAAAA' + ANNEAL + 'GGGGGGGGGG'

const OLIGOS: Oligo[] = [
  { name: 'whole', sequence: OLIGO_WHOLE },
  { name: 'tailed', sequence: OLIGO_TAILED },
]

const asPrimers = (mode: 'full' | 'anchored3'): PrimerLike[] =>
  matchOligos(CONSTRUCT, false, OLIGOS, { mode, minAnchor: 15 }).hits.map((h, i) => ({
    id: `p${i}`,
    name: h.name,
    start: h.start,
    end: h.end,
    forward: h.forward,
    strand: h.strand,
  }))

describe('annotate (full + 3′-anchored) and remove-incomplete are inverse operations', () => {
  it('the anchored mode is a superset of full length, not "partial hits only"', () => {
    const full = asPrimers('full')
    const anchored = asPrimers('anchored3')
    expect(full.map((p) => p.name)).toEqual(['whole']) // the tailed oligo is not present in full
    expect(anchored.map((p) => p.name).sort()).toEqual(['tailed', 'whole'])
    // The fully present oligo is annotated over its WHOLE length even in anchored mode.
    const whole = anchored.find((p) => p.name === 'whole')!
    expect(whole.end - whole.start + 1).toBe(OLIGO_WHOLE.length)
  })

  it('remove-incomplete strips exactly the partial hits the anchored mode added', () => {
    const anchored = asPrimers('anchored3')
    const flagged = findIncompletePrimers(CONSTRUCT, false, anchored, OLIGOS)
    expect(flagged.map((f) => f.name)).toEqual(['tailed'])
    expect(flagged[0].currentLen).toBe(ANNEAL.length)
    expect(flagged[0].oligoLen).toBe(OLIGO_TAILED.length)
  })

  it('round trip: annotate anchored, then remove incomplete == annotate full length', () => {
    const anchored = asPrimers('anchored3')
    const removed = new Set(findIncompletePrimers(CONSTRUCT, false, anchored, OLIGOS).map((f) => f.id))
    const survivors = anchored.filter((p) => !removed.has(p.id)).map((p) => p.name)
    expect(survivors).toEqual(asPrimers('full').map((p) => p.name))
  })

  it('a genuinely truncated primer is flagged too (the case issue #54 was built for)', () => {
    // The "whole" primer loses half its bases to a feature swap: no longer equal to its oligo.
    const [whole] = asPrimers('full')
    const truncated: PrimerLike[] = [{ ...whole, id: 'cut', end: whole.start + 9 }]
    const flagged = findIncompletePrimers(CONSTRUCT, false, truncated, OLIGOS)
    expect(flagged).toHaveLength(1)
    expect(flagged[0].id).toBe('cut')
    expect(flagged[0].currentLen).toBe(10)
  })
})
