// Realignment around shared indels and aligned insertion columns (haplotypeRealign.ts), plus the two
// source fixes found with it (16.11.2026, pDK590): a deletion-insertion is not left-shifted in halves,
// and N is no evidence against the construct when a read end is cut back.
import { describe, expect, it } from 'vitest'
import { alignReads } from './alignReads'
import { leftNormalizeGaps } from './leftNormalize'
import { strictKeep } from './anchoredAlign'
import { eventsOfSpan, spanFromHaplotype, sharedEvents, toAugmented, augmentedRowToConstruct } from './haplotypeRealign'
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

/** Columns of the first occurrence of `motif` in a read's MSA row, or null. */
function motifColumns(row: string, motif: string): number[] | null {
  let s = ''
  const at: number[] = []
  for (let c = 0; c < row.length; c++) if (row[c] !== '-') { s += row[c]; at.push(c) }
  const h = s.indexOf(motif)
  return h < 0 ? null : at.slice(h, h + motif.length)
}

describe('a deletion-insertion is one event: left normalisation leaves it where the aligner put it', () => {
  it('does not rotate the insertion through the left flank when its tail repeats the flank', () => {
    // construct ...GTCTAAAA|AAAT..., read ...GTCTAAAA|TTGGCAAA (foreign, ending in AAA) then the construct again
    const ref = 'GGCATGTCTAAAA' + 'AAATACGTACGTCC' + 'GATCCGATTACAGG'
    const refRow = 'GGCATGTCTAAAA' + '-'.repeat(8) + 'AAATACGTACGTCC' + 'GATCCGATTACAGG'
    const qRow = 'GGCATGTCTAAAA' + 'TTGGCAAA' + '-'.repeat(14) + 'GATCCGATTACAGG'
    expect(refRow.replace(/-/g, '')).toBe(ref)
    const [r, q] = leftNormalizeGaps(refRow, qRow)
    expect([r, q]).toEqual([refRow, qRow])
  })
  it('still left-shifts a plain insertion in a homopolymer (control)', () => {
    const [r, q] = leftNormalizeGaps('GCTAAA-CGT', 'GCTAAAACGT')
    expect(r).toBe('GCT-AAACGT')
    expect(q).toBe('GCTAAAACGT')
  })
})

describe('N is not evidence against the construct when a read end is cut back', () => {
  it('keeps aligned N columns that carry the extension on to matching bases', () => {
    // 10 matches, NNN against TAA, 5 more matches, then 40 unmatched bases (a clip of 40 >= 30)
    const ref = 'ACGTACGTAC' + 'TAA' + 'AATCG' + 'G'.repeat(40)
    const q = 'ACGTACGTAC' + 'NNN' + 'AATCG' + 'C'.repeat(40)
    expect(strictKeep(ref, q, false)).toBe(18)
  })
  it('still cuts at a real mismatch run (control)', () => {
    const ref = 'ACGTACGTAC' + 'TAA' + 'AATCG' + 'G'.repeat(40)
    const q = 'ACGTACGTAC' + 'GCC' + 'AATCG' + 'C'.repeat(40)
    expect(strictKeep(ref, q, false)).toBe(10)
  })
})

describe('events, haplotypes and the augmented reference', () => {
  const sp = (p: [string, string], start = 0) => ({ ref: p[0], q: p[1], start })
  it('finds a deletion-insertion as one event and counts identical carriers only', () => {
    const p1: [string, string] = ['ACGT----TTTGCA', 'ACGTGGGG---GCA']
    const p3: [string, string] = ['ACGT----TTTGCA', 'ACGTGGGA---GCA']
    expect(eventsOfSpan(sp(p1), 10, false)).toEqual([{ g: 4, q: 7, ins: 'GGGG' }])
    const ev = sharedEvents([sp(p1), sp(p1), sp(p3), null], 10, false)
    expect(ev).toHaveLength(1)
    expect(ev[0].carriers).toEqual([0, 1])
  })
  it('places an event of a span that runs across the origin at its construct position', () => {
    // a 10 bp circle; the span starts at 8 and carries an insertion after construct base 11 = base 1
    expect(eventsOfSpan(sp(['ACGT--TTGC', 'ACGTGGTTGC'], 8), 10, true)).toEqual([{ g: 2, q: 2, ins: 'GG' }])
  })
  it('ignores end gaps (a clipped read end is not an event)', () => {
    expect(eventsOfSpan(sp(['ACGTAC----', 'ACGTACGGGG']), 6, false)).toEqual([])
    expect(eventsOfSpan(sp(['----ACGTAC', 'GGGGACGTAC']), 6, false)).toEqual([])
  })
  it('rewrites a haplotype span against the construct without moving a read base', () => {
    const ref = 'AAAACCCCGGGGTTTT'
    const e = { g: 4, q: 8, ins: 'TTA', carriers: [] }
    // haplotype AAAA TTA GGGGTTTT; the read AAAATTAGGGG
    const s1 = spanFromHaplotype(sp(['AAAATTAGGGG', 'AAAATTAGGGG']), e, ref, false)
    expect(s1).toEqual({ ref: 'AAAA---CCCCGGGG', q: 'AAAATTA----GGGG', start: 0 })
    // a read that starts inside the inserted bases
    const s2 = spanFromHaplotype(sp(['TAGGGG', 'TAGGGG'], 5), e, ref, false)
    expect(s2).toEqual({ ref: '--CCCCGGGG', q: 'TA----GGGG', start: 4 })
    // a read that ends inside them (no deletion: the read does not reach past the event)
    const s3 = spanFromHaplotype(sp(['AATT', 'AATT'], 2), e, ref, false)
    expect(s3).toEqual({ ref: 'AA--', q: 'AATT', start: 2 })
  })
  it('runs on across the origin of a circle the same way', () => {
    const ref = 'AAAACCCCGGGGTTTT' // n 16, haplotype length 15
    const e = { g: 4, q: 8, ins: 'TTA', carriers: [] }
    // haplotype positions 13, 14 (TT), then 0..5 (AAAATT) on the next lap
    const s = spanFromHaplotype(sp(['TTAAAATT', 'TTAAAATT'], 13), e, ref, true)
    expect(s).toEqual({ ref: 'TTAAAA--', q: 'TTAAAATT', start: 14 })
  })
  it('aligns a differing insertion to the backbone instead of stacking it from the left', () => {
    const ref = 'ACGTACGTAC'
    const bb = new Map([[5, 'GGATCCTTAG']])
    // read 1 carries the backbone; read 2 has one extra base in front of it
    const a = toAugmented(ref, [['ACGTA----------CGTAC', 'ACGTAGGATCCTTAGCGTAC'], ['ACGTA-----------CGTAC', 'ACGTAAGGATCCTTAGCGTAC']], bb, SEQALIGNER_SCORES)
    expect(augmentedRowToConstruct(a.augmented, a.virtual)).toBe('ACGTA----------CGTAC')
    for (const [r] of a.pairs) expect(r.replace(/-/g, '')).toBe(a.augmented)
    // in augmented coordinates the backbone bases are matched by both reads
    const cols = a.pairs.map(([r, q]) => {
      let ai = 0
      const m: string[] = []
      for (let c = 0; c < r.length; c++) { if (r[c] !== '-') { if (a.virtual[ai]) m.push(q[c]); ai++ } }
      return m.join('')
    })
    expect(cols).toEqual(['GGATCCTTAG', 'GGATCCTTAG'])
  })
})

describe('reads crossing into the same foreign DNA stand in the same columns (pDK590 shape)', () => {
  const construct = randomDna(3000, 7)
  const foreign = randomDna(200, 99)
  // the clone: construct 0..1000, foreign, construct 1600..
  const clone = construct.slice(0, 1000) + foreign + construct.slice(1600)
  const motif = foreign.slice(60, 80)
  const carriers = [
    { id: 'a', name: 'a', sequence: clone.slice(700, 1500) },
    { id: 'b', name: 'b', sequence: clone.slice(650, 1450) },
    { id: 'c', name: 'c', sequence: clone.slice(720, 1520) },
  ]
  // a read that ends inside the foreign DNA, with its last two construct bases miscalled as THREE N
  const lone = clone.slice(600, 998) + 'NNN' + clone.slice(1000, 1150)
  // a read of the construct as it is (no event), across the same place
  const plain = construct.slice(800, 1400)

  const R = alignReads(construct, [...carriers, { id: 'x', name: 'x', sequence: lone }, { id: 'p', name: 'p', sequence: plain }], {
    minSupport: 0,
    circularReference: false,
  })
  const byId = new Map(R.reads.map((r) => [r.id, r]))

  it('puts the foreign bases of every read that carries them in the same columns', () => {
    const cols = ['a', 'b', 'c', 'x'].map((id) => motifColumns(byId.get(id)!.alignedSeq, motif))
    for (const c of cols) expect(c).not.toBeNull()
    for (const c of cols) expect(c).toEqual(cols[0])
    // and those columns are insertion columns (the construct does not have the bases)
    for (const c of cols[0]!) expect(R.referenceAligned[c]).toBe('-')
  })
  it('leaves a read without the event on the construct (no forced realignment)', () => {
    const p = byId.get('p')!
    expect(p.gaps).toBe(0)
    expect(p.mismatches).toBe(0)
  })
  it('keeps every base of every read, each once', () => {
    for (const r of R.reads) {
      const shown = r.alignedSeq.replace(/-/g, '')
      expect(r.baseIndices.length).toBe(shown.length)
      expect(new Set(r.baseIndices).size).toBe(shown.length)
    }
    expect(R.referenceAligned.replace(/-/g, '')).toBe(construct)
  })
})

const rc = (s: string) => s.split('').reverse().map((c) => ({ A: 'T', T: 'A', G: 'C', C: 'G' } as Record<string, string>)[c] ?? c).join('')

describe('the same holds for a read with an inverted stretch, and on a circle across the origin', () => {
  it('realigns a read that carries an inverted stretch as well', () => {
    const construct = randomDna(3000, 11)
    const foreign = randomDna(200, 101)
    const clone = construct.slice(0, 1000) + foreign + construct.slice(1600)
    const motif = foreign.slice(60, 80)
    const carriers = [clone.slice(700, 1500), clone.slice(650, 1450), clone.slice(720, 1520)]
    // inverted 100 bp, then on to the junction with NNN for its last two construct bases, ending in the foreign DNA
    const lone = clone.slice(420, 560) + rc(clone.slice(560, 660)) + clone.slice(660, 998) + 'NNN' + clone.slice(1000, 1150)
    const R = alignReads(construct, [...carriers.map((s, k) => ({ id: 'c' + k, name: 'c' + k, sequence: s })), { id: 'x', name: 'x', sequence: lone }], {
      minSupport: 0,
      circularReference: false,
    })
    const x = R.reads.find((r) => r.id === 'x')!
    expect(x.segments?.some((s) => s.kind === 'inverted')).toBe(true)
    const cols = R.reads.map((r) => motifColumns(r.alignedSeq, motif))
    for (const c of cols) expect(c).toEqual(cols[0])
  })
  it('realigns a read that crosses the origin of a circular construct', () => {
    const construct = randomDna(3000, 23)
    const foreign = randomDna(200, 203)
    // event right behind the origin: construct [40, 300) replaced by the foreign DNA
    const clone = construct.slice(0, 40) + foreign + construct.slice(300)
    const C = clone.length
    const twice = clone + clone
    const motif = foreign.slice(60, 80)
    const carriers = [twice.slice(C - 300, C + 540), twice.slice(C - 250, C + 600), twice.slice(C - 320, C + 520)]
    const lone = twice.slice(C - 250, C + 38) + 'NNN' + twice.slice(C + 40, C + 190)
    const R = alignReads(construct, [...carriers.map((s, k) => ({ id: 'c' + k, name: 'c' + k, sequence: s })), { id: 'x', name: 'x', sequence: lone }], {
      minSupport: 0,
      circularReference: true,
    })
    const x = R.reads.find((r) => r.id === 'x')!
    expect(x.originSplitAfterBase).toBeDefined()
    const cols = R.reads.map((r) => motifColumns(r.alignedSeq, motif))
    for (const c of cols) expect(c).not.toBeNull()
    for (const c of cols) expect(c).toEqual(cols[0])
    for (const r of R.reads) {
      const shown = r.alignedSeq.replace(/-/g, '')
      expect(new Set(r.baseIndices).size).toBe(shown.length)
    }
  })
})
