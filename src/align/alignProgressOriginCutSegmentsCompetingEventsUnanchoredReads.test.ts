// Four defects of the alignment core and one of its view, whole-app review 22.11.2026:
//
//  1. Progress was reported from the loop that copies finished results: "aligning 0/N" for the whole run.
//  2. An inverted stretch cut by the origin of a circular construct was marked from its first to its last
//     displayed base, which is the whole read, and reported construct positions 1 to n.
//  3. Reads carrying one shared deletion were redrawn with the breakpoint of a competing shared deletion.
//  4. A read with no anchor asked for one matrix over the whole construct, 1.1 GB per strand on a genome.
//  5. The view called "ori", "ORF", "OCS" primers because the name pattern made the digits optional.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { alignReads } from './alignReads'
import { FULL_MATRIX_MAX_CELLS } from './anchoredAlign'
import { eventsCompete, type IndelEvent } from './haplotypeRealign'
import * as semiGlobal from './semiGlobalAffine'
import { isPrimer } from './view/feature-utils'

function randomDna(len: number, seed: number): string {
  let s = seed >>> 0
  let out = ''
  for (let i = 0; i < len; i++) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    out += 'ACGT'[s >>> 30]
  }
  return out
}
const rc = semiGlobal.reverseComplement

/** The read's characters opposite construct positions (1-based) from..to. */
function opposite(res: ReturnType<typeof alignReads>, qi: number, from: number, to: number): string {
  const refRow = res.referenceAligned
  const row = res.reads[qi].alignedSeq
  let pos = 0
  let out = ''
  for (let c = 0; c < refRow.length; c++) {
    if (refRow[c] === '-') continue
    pos++
    if (pos >= from && pos <= to) out += row[c]
  }
  return out
}

afterEach(() => vi.restoreAllMocks())

describe('progress', () => {
  it('is reported as each read is aligned, not after the last one', () => {
    const ref = randomDna(3000, 5)
    // each read has one changed base in its middle, so each needs a base-by-base alignment between two anchors
    const flip = (s: string, at: number) => s.slice(0, at) + (s[at] === 'A' ? 'C' : 'A') + s.slice(at + 1)
    const reads = [0, 1, 2, 3].map((k) => ({ id: `r${k}`, name: `r${k}`, sequence: flip(ref.slice(200 + 500 * k, 900 + 500 * k), 350) }))
    // How many base-by-base alignments had run when each progress call came. Reported from the copying
    // loop, every call saw the SAME count (all the work was done); reported as it goes, the count grows.
    const work = vi.spyOn(semiGlobal, 'alignAffine')
    const seen: { done: number; workSoFar: number }[] = []
    alignReads(ref, reads, { circularReference: false, onProgress: (done) => seen.push({ done, workSoFar: work.mock.calls.length }) })
    expect(seen.map((s) => s.done)).toEqual([1, 2, 3, 4])
    expect(work.mock.calls.length).toBeGreaterThan(0) // the instrument sees the work at all
    expect(seen[0].workSoFar).toBeLessThan(seen[3].workSoFar)
  })
})

describe('an inverted stretch cut by the origin', () => {
  const n = 5000
  const ref = randomDna(n, 21)
  const wrapped = (from: number, to: number) => (ref + ref).slice(from, to)

  it('is two marked ranges, each with its own construct positions, not one over the whole read', () => {
    // construct 4901-5000 + 1-100 inverted; the read covers 4601..400
    const read = ref.slice(4600, 4900) + rc(wrapped(4900, 5100)) + ref.slice(100, 400)
    const res = alignReads(ref, [{ id: 'a', name: 'a', sequence: read }], { circularReference: true })
    const inverted = (res.reads[0].segments ?? []).filter((s) => s.kind === 'inverted')
    expect(inverted).toHaveLength(2)
    const marked = inverted.map((s) => s.toBase - s.fromBase)
    expect(marked.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(210) // the inverted bases, give or take the ends
    expect(Math.max(...marked)).toBeLessThanOrEqual(110) // never the 800 bases of the read
    const positions = inverted.map((s) => [s.refFrom, s.refTo]).sort((a, b) => a[0] - b[0])
    expect(positions[0][0]).toBeLessThanOrEqual(5)
    expect(positions[0][1]).toBeLessThanOrEqual(105)
    expect(positions[1][0]).toBeGreaterThanOrEqual(4896)
    expect(positions[1][1]).toBe(5000)
  })

  it('an inverted stretch away from the origin is one range (control)', () => {
    const read = ref.slice(2100, 2400) + rc(ref.slice(2400, 2600)) + ref.slice(2600, 2900)
    const res = alignReads(ref, [{ id: 'a', name: 'a', sequence: read }], { circularReference: true })
    const inverted = (res.reads[0].segments ?? []).filter((s) => s.kind === 'inverted')
    expect(inverted).toHaveLength(1)
    expect(inverted[0].toBase - inverted[0].fromBase).toBeGreaterThan(180)
    expect(inverted[0].toBase - inverted[0].fromBase).toBeLessThanOrEqual(200)
  })
})

describe('two clones with different deletion breakpoints, aligned together', () => {
  const ref = randomDna(4000, 33)
  const cloneI = ref.slice(500, 1000) + ref.slice(2400, 2900) // lacks [1000, 2400)
  const cloneII = ref.slice(500, 1003) + ref.slice(2400, 2900) // lacks [1003, 2400)
  const reads = [
    { id: 'I-f', name: 'I-f', sequence: cloneI },
    { id: 'I-r', name: 'I-r', sequence: rc(cloneI) },
    { id: 'II-f', name: 'II-f', sequence: cloneII },
    { id: 'II-r', name: 'II-r', sequence: rc(cloneII) },
  ]

  for (const circular of [false, true]) {
    it(`each clone keeps its own breakpoint (${circular ? 'circular' : 'linear'})`, () => {
      const res = alignReads(ref, reads, { circularReference: circular })
      const kept = ref.slice(1000, 1003)
      expect(opposite(res, 0, 1001, 1003)).toBe('---')
      expect(opposite(res, 1, 1001, 1003)).toBe('---')
      expect(opposite(res, 2, 1001, 1003)).toBe(kept)
      expect(opposite(res, 3, 1001, 1003)).toBe(kept)
      expect(res.reads[2].gaps).toBe(1397)
      expect(res.reads[3].gaps).toBe(1397)
    })
  }

  it('events compete when they lie on the same stretch, across the origin too; distant ones do not', () => {
    const ev = (g: number, q: number): IndelEvent => ({ g, q, ins: '', carriers: [0, 1] })
    expect(eventsCompete(ev(1000, 2400), ev(1003, 2400), 4000, false)).toBe(true)
    expect(eventsCompete(ev(1000, 1001), ev(1020, 1021), 4000, false)).toBe(true) // within reach of each other
    expect(eventsCompete(ev(1000, 1001), ev(3000, 3001), 4000, false)).toBe(false)
    expect(eventsCompete(ev(3990, 3991), ev(5, 6), 4000, false)).toBe(false)
    expect(eventsCompete(ev(3990, 3991), ev(5, 6), 4000, true)).toBe(true)
  })
})

describe('a read with no anchor on a genome-size construct', () => {
  it('is aligned in a matrix within the bound, and the run finishes', () => {
    const n = 364_000
    const ref = randomDna(n, 77)
    const failed = randomDna(1000, 991) // a failed reaction: no exact 20-mer of the construct
    const good = ref.slice(120_000, 121_000)
    const cells: number[] = []
    const real = semiGlobal.alignSemiGlobalAffine
    vi.spyOn(semiGlobal, 'alignSemiGlobalAffine').mockImplementation((a, b, s) => {
      cells.push((a.length + 1) * (b.length + 1))
      return real(a, b, s)
    })
    const res = alignReads(ref, [
      { id: 'failed', name: 'failed', sequence: failed },
      { id: 'good', name: 'good', sequence: good },
    ], { circularReference: true })
    expect(cells.length).toBeGreaterThan(0) // the instrument sees the fallback at all
    expect(Math.max(...cells)).toBeLessThanOrEqual(FULL_MATRIX_MAX_CELLS) // before: 364,001 x 1,001 = 364 million, per strand
    // every base of the failed read is still in its row: nothing is dropped
    expect(res.reads[0].alignedSeq.replace(/-/g, '').length).toBe(1000)
    // and the read that fits is aligned as before
    expect(res.reads[1].identity).toBe(1)
    expect(opposite(res, 1, 120_001, 120_010)).toBe(ref.slice(120_000, 120_010))
  }, 60_000)
})

describe('what the alignment view calls a primer', () => {
  const feat = (type: string, label: string) => ({ type, label, start: 1, end: 20, strand: 1 })

  it('the type decides: an origin of replication, an ORF or a terminator is no primer, whatever its name', () => {
    for (const [type, label] of [['rep_origin', 'ori'], ['rep_origin', 'oriT'], ['rep_origin', 'oriV'], ['CDS', 'ORF'], ['terminator', 'OCS'], ['CDS', 'ompA'], ['CDS', 'o17']]) {
      expect(isPrimer(feat(type, label))).toBe(false)
    }
  })

  it('a primer type is a primer, and an oligo name on a plain feature too', () => {
    expect(isPrimer(feat('primer_bind', 'anything'))).toBe(true)
    expect(isPrimer(feat('PCR_primer', 'anything'))).toBe(true)
    expect(isPrimer(feat('misc_feature', 'oDC210'))).toBe(true)
    expect(isPrimer(feat('misc_feature', 'oJF1500'))).toBe(true)
    expect(isPrimer(feat('misc_feature', 'ori'))).toBe(false) // no digits: not an oligo name
    expect(isPrimer(feat('misc_feature', 'ORF'))).toBe(false)
  })
})
