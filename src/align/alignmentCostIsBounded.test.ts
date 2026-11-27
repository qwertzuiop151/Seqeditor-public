// The work of an alignment run stays bounded for long reads. Whole-app review 22.11.2026, two defects:
//
//  1. Indel realignment aligned EVERY read again against the haplotype of EVERY shared event the read reaches:
//     reads x events complete alignments. 20 whole-plasmid reads with 30 shared one-base deletions took 81 s
//     where the first pass takes 3 s, although a read that matches the construct right through an event's
//     neighbourhood can only lose against the haplotype.
//  2. A read without a structural finding was aligned a second time in ONE full matrix, three bytes per cell.
//     A 364 kb contig against its own construct asked for 132 GB per plane; the allocation error ended the run
//     and no read was aligned.
//
// Counted and measured in bytes here, not in seconds: a time limit fails on a busy machine and says nothing.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { alignReads } from './alignReads'
import { FULL_MATRIX_MAX_CELLS, fullMatrixIsWorthIt } from './anchoredAlign'
import { EVENT_REACH, eventCouldChange, profileOfSpan, reachesEvent, type IndelEvent, type Span } from './haplotypeRealign'
import { SEQALIGNER_SCORES } from './semiGlobalAffine'

function randomDna(len: number, seed: number): string {
  let s = seed >>> 0
  let out = ''
  for (let i = 0; i < len; i++) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    out += 'ACGT'[s >>> 30]
  }
  return out
}

describe('which reads an event can change', () => {
  const n = 3000
  const construct = randomDna(n, 11)
  const event = (g: number): IndelEvent => ({ g, q: g + 1, ins: '', carriers: [0, 1] })
  /** A read's alignment over construct [from, to): a clean match, with the given 0-based positions mismatched. */
  const span = (from: number, to: number, mismatchAt: number[] = []): Span => {
    const ref = construct.slice(from, to)
    const q = ref.split('')
    for (const p of mismatchAt) q[p - from] = q[p - from] === 'A' ? 'C' : 'A'
    return { ref, q: q.join(''), start: from }
  }

  it('a read that matches the construct right through the neighbourhood is not a candidate, although it reaches the event', () => {
    const clean = span(0, n)
    const e = event(1500)
    expect(reachesEvent(clean, e, n, false)).toBe(true) // the old condition: every whole-plasmid read, every event
    expect(eventCouldChange(profileOfSpan(clean)!, e, n, false)).toBe(false)
  })

  it('a read with a difference near the event is a candidate; one with a difference far away is not', () => {
    const e = event(1500)
    expect(eventCouldChange(profileOfSpan(span(0, n, [1500 + EVENT_REACH]))!, e, n, false)).toBe(true)
    expect(eventCouldChange(profileOfSpan(span(0, n, [1500 - EVENT_REACH]))!, e, n, false)).toBe(true)
    expect(eventCouldChange(profileOfSpan(span(0, n, [1500 + EVENT_REACH + 40]))!, e, n, false)).toBe(false)
    expect(eventCouldChange(profileOfSpan(span(0, n, [200, 2800]))!, e, n, false)).toBe(false)
  })

  it('a read whose alignment begins or ends in the neighbourhood is a candidate (its further bases may be the event)', () => {
    const e = event(1500)
    expect(eventCouldChange(profileOfSpan(span(900, 1510))!, e, n, false)).toBe(true) // ends 10 behind the junction
    expect(eventCouldChange(profileOfSpan(span(1490, 2200))!, e, n, false)).toBe(true) // begins 10 in front of it
    expect(eventCouldChange(profileOfSpan(span(900, 1400))!, e, n, false)).toBe(false) // does not come near
  })

  it('a gap in either row counts as a difference at its construct position', () => {
    const e = event(1500)
    const ref = construct.slice(0, n)
    const readMissesBase: Span = { ref, q: `${ref.slice(0, 1510)}-${ref.slice(1511)}`, start: 0 }
    const readHasExtraBase: Span = { ref: `${ref.slice(0, 1490)}-${ref.slice(1490)}`, q: `${ref.slice(0, 1490)}G${ref.slice(1490)}`, start: 0 }
    expect(profileOfSpan(readMissesBase)!.diffs).toEqual([1510])
    expect(profileOfSpan(readHasExtraBase)!.diffs).toEqual([1490])
    expect(eventCouldChange(profileOfSpan(readMissesBase)!, e, n, false)).toBe(true)
    expect(eventCouldChange(profileOfSpan(readHasExtraBase)!, e, n, false)).toBe(true)
  })

  it('on a circle an event near the origin is seen by a read that runs across it', () => {
    // A span from 2900 across the origin to 100 (positions run on to 3100), with a mismatch at construct base 10.
    const ref = construct.slice(2900) + construct.slice(0, 100)
    const q = ref.split('')
    q[110] = q[110] === 'A' ? 'C' : 'A'
    const across: Span = { ref, q: q.join(''), start: 2900 }
    // A whole-turn read with the same mismatch, so neither of its ends is near the event.
    const turn = construct.slice(1500) + construct.slice(0, 1500)
    const tq = turn.split('')
    tq[1510] = tq[1510] === 'A' ? 'C' : 'A'
    const whole: Span = { ref: turn, q: tq.join(''), start: 1500 }
    expect(eventCouldChange(profileOfSpan(whole)!, event(20), n, true)).toBe(true)
    expect(eventCouldChange(profileOfSpan(whole)!, event(700), n, true)).toBe(false)
    expect(eventCouldChange(profileOfSpan(across)!, event(20), n, true)).toBe(true)
  })
})

describe('the full-matrix second pass', () => {
  it('is skipped when every base of the read already matches: nothing can score higher', () => {
    expect(fullMatrixIsWorthIt(1020, 900, 900 * SEQALIGNER_SCORES.match, SEQALIGNER_SCORES)).toBe(false)
    expect(fullMatrixIsWorthIt(1020, 900, 900 * SEQALIGNER_SCORES.match - 4, SEQALIGNER_SCORES)).toBe(true)
  })

  it('is skipped when the matrix is larger than the bound', () => {
    expect(FULL_MATRIX_MAX_CELLS).toBe(150_000_000)
    expect(fullMatrixIsWorthIt(12_120, 12_000, 0, SEQALIGNER_SCORES)).toBe(true) // 145 M cells
    expect(fullMatrixIsWorthIt(16_120, 16_000, 0, SEQALIGNER_SCORES)).toBe(false) // 258 M cells
    expect(fullMatrixIsWorthIt(364_000, 364_000, 0, SEQALIGNER_SCORES)).toBe(false)
  })
})

describe('an alignment run with long reads', () => {
  afterEach(() => vi.unstubAllGlobals())

  /** Runs `fn` and returns the largest byte array it asked for. */
  function largestByteArray(fn: () => void): number {
    let largest = 0
    const counting = new Proxy(Uint8Array, {
      construct(target, args: unknown[], newTarget) {
        if (typeof args[0] === 'number') largest = Math.max(largest, args[0])
        return Reflect.construct(target, args, newTarget) as object
      },
    })
    vi.stubGlobal('Uint8Array', counting)
    try {
      fn()
    } finally {
      vi.unstubAllGlobals()
    }
    return largest
  }

  it('a read identical to a 20 kb construct is aligned without a 20 kb x 20 kb matrix, next to an ordinary read', () => {
    const construct = randomDna(20_000, 5)
    const contig = construct.slice(8000) + construct.slice(0, 8000) // the same molecule, cut elsewhere
    const sanger = construct.slice(3000, 3900)
    let result: ReturnType<typeof alignReads> | null = null
    const largest = largestByteArray(() => {
      result = alignReads(construct, [{ id: 'contig', name: 'contig', sequence: contig }, { id: 's', name: 's', sequence: sanger }], { minSupport: 0, circularReference: true })
    })
    // One plane of the full matrix would be 20 001 x 20 001 = 400 MB.
    expect(largest).toBeLessThan(50_000_000)
    const byId = new Map(result!.reads.map((r) => [r.id, r]))
    expect(byId.get('contig')!.mismatches).toBe(0)
    expect(byId.get('contig')!.gaps).toBe(0)
    expect(byId.get('s')!.mismatches).toBe(0)
  })

  it('shared deletions in whole-plasmid reads: every read keeps exactly its own deletions', () => {
    // 8 whole-plasmid reads of a 2 kb circle, 8 one-base deletions, each carried by two reads.
    const n = 2000
    const construct = randomDna(n, 23)
    const sites = Array.from({ length: 8 }, (_, k) => 150 + k * 220)
    const reads = Array.from({ length: 8 }, (_, i) => {
      const mine = [sites[i], sites[(i + 1) % 8]].sort((a, b) => b - a)
      let seq = construct
      for (const p of mine) seq = seq.slice(0, p) + seq.slice(p + 1)
      return { id: `r${i}`, name: `r${i}`, sequence: seq }
    })
    const R = alignReads(construct, reads, { minSupport: 0, circularReference: true })
    for (const r of R.reads) {
      expect(r.gaps).toBe(2)
      expect(r.mismatches).toBe(0)
    }
  })
})
