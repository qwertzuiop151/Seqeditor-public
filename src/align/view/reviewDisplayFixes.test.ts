// The display defects found by the critical review of 2026-11-03
// (docs/plans/SeqEditor_Alignment-Verification_Plan.md §7). Each case states what the panel did
// before and fails on that code.
import { describe, expect, it } from 'vitest'
import { formatIdentityPercent, readExtent, rulerTickX } from './alignment-utils'
import { countUnanimousDifferences } from './readAgreement'
import { overviewMarks } from './overviewMarks'
import { alignmentFastaText } from './exportAlignmentFasta'
import { localEndSlopes } from './chromatogramMath'
import type { Alignment } from './types'

describe('a read row spans its first base to its last', () => {
  it('counts a deletion within the first 4 bases of a read (the old 5-base core hid it)', () => {
    const ref = 'GGGACGTTTTTTTTGGG'
    const read = '---ACG-TTTTTTT---' // deletion at column 6, three bases after the read starts
    expect(readExtent(read)).toEqual([3, 13])
    expect(countUnanimousDifferences(ref, [read])).toBe(1)
  })
  it('a row without bases covers nothing', () => {
    expect(readExtent('-----')).toEqual([0, -1])
    expect(countUnanimousDifferences('ACGTA', ['-----'])).toBe(0)
  })
})

describe('the Overview strip and the origin seam', () => {
  const ref = 'AAAAGGGGGGCCCC'
  const cut = 'AAAA------CCCC' // one read cut at the origin: two pieces, the middle never read
  it('marks no deletion in the seam of an origin-cut read', () => {
    expect(overviewMarks(ref, [{ name: 'r', alignedSeq: cut, seam: [4, 10] }]).gaps).toEqual([])
  })
  it('still marks the same columns as deletions in a read that really lacks them (control)', () => {
    expect(overviewMarks(ref, [{ name: 'r', alignedSeq: cut, seam: null }]).gaps).toHaveLength(6)
  })
  it('marks a deletion within 4 bases of a read end', () => {
    expect(overviewMarks('GACGTTTTTT', [{ name: 'r', alignedSeq: 'GA-GTTTTTT' }]).gaps).toEqual([2])
  })
})

describe('numbers and positions as printed', () => {
  it('never prints 100.0 % for a read with mismatches', () => {
    expect(formatIdentityPercent(0.9997)).toBe('99.9')
    expect(formatIdentityPercent(1)).toBe('100.0')
    expect(formatIdentityPercent(0.95)).toBe('95.0')
    // issue #202: one mismatch in a read of 25 000 columns arrives as identity 1 (rounded to four decimals)
    expect(formatIdentityPercent(1, true)).toBe('99.9')
    expect(formatIdentityPercent(0.95, true)).toBe('95.0')
  })
  it('puts a ruler tick at the centre of the base it names, where the letter is', () => {
    // cells are drawn at left = col * chPx with width chPx, the letter centred
    expect(rulerTickX(7, 12)).toBe(7 * 12 + 6)
  })
})

describe('FASTA export', () => {
  const alignment: Alignment = {
    id: 'a', label: 'x', referenceAligned: 'AAAAGGGGGGCCCC',
    ref: { id: 'ref', name: 'construct', fileType: 'genbank', features: [], alignedSeq: 'AAAAGGGGGGCCCC' },
    queries: [{
      id: 'q', name: 'read', fileType: 'ab1', features: [], alignedSeq: 'AAAA------CCCC',
      identity: 0.9997, mismatches: 4, gaps: 0, originSplitAfterBase: 4,
    }],
  }
  const text = alignmentFastaText(alignment)
  it('writes an origin-cut read as two records, so no tool reads its unread middle as a deletion', () => {
    const recs = text.trim().split('\n')
    expect(recs).toHaveLength(6)
    expect(recs[2]).toMatch(/^>read \(part 1 of 2\)/)
    expect(recs[3]).toBe('AAAA----------')
    expect(recs[5]).toBe('----------CCCC')
  })
  it('names identity truncated, mismatches and gaps in the header', () => {
    expect(text).toContain('[99.9% identity, 4 mismatches, 0 gaps]')
    expect(text).not.toContain('100.0%')
  })
})

describe('trimmed ends of an origin-cut read', () => {
  // A forward read of 900 bases cut at the origin: bases 600-899 at columns 0-299, bases 0-599 at
  // columns 2400-2999. Control points sorted by trace sample (10 samples per base).
  const cp: Array<{ s: number; x: number; run: number }> = []
  for (let b = 0; b < 600; b++) cp.push({ s: b * 10, x: 2400 + b, run: 1 })
  for (let b = 600; b < 900; b++) cp.push({ s: b * 10, x: b - 600, run: 0 })
  it('continue the trace in the read\'s own direction at both ends (the old slope crossed the seam)', () => {
    const { before, after } = localEndSlopes(cp)
    expect(before).toBeCloseTo(0.1, 6)
    expect(after).toBeCloseTo(0.1, 6)
  })
  it('a reversed read runs the other way (control)', () => {
    const rev = Array.from({ length: 100 }, (_, b) => ({ s: b * 10, x: 1000 - b, run: 0 }))
    const { before, after } = localEndSlopes(rev)
    expect(before).toBeCloseTo(-0.1, 6)
    expect(after).toBeCloseTo(-0.1, 6)
  })
})
