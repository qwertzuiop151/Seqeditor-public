// issue #47 — the sub-range coordinate maths, including the origin-spanning selections that are easy to
// draw backwards. Since 2026-07-26 also the two string operations every tool needs
// (`selectedBases` / `spliceRange`): a project rule says a selection must behave the same however it
// was made, and a wrapped one is where that quietly broke.
import { describe, it, expect } from 'vitest'
import {
  rangeLength,
  rangeSpans,
  offsetInRange,
  clipToRange,
  selectedBases,
  spliceRange,
} from './rangeGeometry'

const LEN = 100

describe('rangeLength', () => {
  it('counts an ordinary inclusive range', () => {
    expect(rangeLength(10, 19, LEN)).toBe(10)
    expect(rangeLength(0, 0, LEN)).toBe(1)
  })
  it('counts a selection that wraps the origin', () => {
    // 95..99 (5 bases) + 0..4 (5 bases)
    expect(rangeLength(95, 4, LEN)).toBe(10)
  })
})

describe('rangeSpans', () => {
  it('gives one span when it does not wrap', () => {
    expect(rangeSpans(10, 19, LEN)).toEqual([{ from: 10, to: 20 }])
  })
  it('splits at the origin when it wraps', () => {
    expect(rangeSpans(95, 4, LEN)).toEqual([
      { from: 95, to: 100 },
      { from: 0, to: 5 },
    ])
  })
})

describe('offsetInRange', () => {
  it('measures from the start of the selection', () => {
    expect(offsetInRange(10, 10, 19, LEN)).toBe(0)
    expect(offsetInRange(19, 10, 19, LEN)).toBe(9)
  })
  it('returns null outside the selection', () => {
    expect(offsetInRange(9, 10, 19, LEN)).toBeNull()
    expect(offsetInRange(20, 10, 19, LEN)).toBeNull()
  })
  it('counts on past the origin for a wrapping selection', () => {
    expect(offsetInRange(95, 95, 4, LEN)).toBe(0)
    expect(offsetInRange(99, 95, 4, LEN)).toBe(4)
    expect(offsetInRange(0, 95, 4, LEN)).toBe(5) // first base after the origin
    expect(offsetInRange(4, 95, 4, LEN)).toBe(9)
    expect(offsetInRange(50, 95, 4, LEN)).toBeNull()
  })
})

describe('clipToRange', () => {
  it('clips a feature that hangs out of both ends', () => {
    expect(clipToRange(5, 40, 10, 19, LEN)).toEqual([{ from: 0, to: 10 }])
  })
  it('keeps a feature fully inside', () => {
    expect(clipToRange(12, 14, 10, 19, LEN)).toEqual([{ from: 2, to: 5 }])
  })
  it('drops a feature that does not reach the selection', () => {
    expect(clipToRange(50, 60, 10, 19, LEN)).toEqual([])
  })
  it('handles a feature crossing the origin inside a wrapping selection', () => {
    // feature 98..2 inside selection 95..4 → offsets 3..8 (98,99,0,1,2)
    expect(clipToRange(98, 2, 95, 4, LEN)).toEqual([{ from: 3, to: 8 }])
  })
  it('reports the two visible pieces of a feature that wraps out of a non-wrapping selection', () => {
    // selection 0..49; feature 40..9 wraps → pieces 40..49 and 0..9
    expect(clipToRange(40, 9, 0, 49, LEN)).toEqual([
      { from: 0, to: 10 },
      { from: 40, to: 50 },
    ])
  })
})

describe('selectedBases', () => {
  const seq = 'ATGCAAATTTGGG' // 13 bp

  it('returns the inclusive linear range (0-based, end inclusive)', () => {
    expect(selectedBases(seq, { start: 0, end: 3 })).toBe('ATGC')
    expect(selectedBases(seq, { start: 4, end: 6 })).toBe('AAA')
    expect(selectedBases(seq, { start: 12, end: 12 })).toBe('G')
  })

  it('joins tail + head for an origin-spanning (circular) selection', () => {
    // end < start => wraps the origin: bases [10..12] + [0..2]
    expect(selectedBases(seq, { start: 10, end: 2 })).toBe('GGG' + 'ATG')
  })

  it('returns empty string when nothing is selected', () => {
    expect(selectedBases(seq, { start: -1, end: -1 })).toBe('')
    expect(selectedBases('', { start: 0, end: 3 })).toBe('')
  })

  // The bug this whole module exists to prevent (2026-07-26): a clicked origin-spanning `ori` fed
  // `slice(start, end + 1)` and came back EMPTY, so the codon optimizer reported "select a coding
  // region" for a region that was selected. Length agreement is the invariant to hold on to.
  it('never returns empty for a valid wrapped range, and agrees with rangeLength', () => {
    const bases = selectedBases(seq, { start: 10, end: 2 })
    expect(bases.length).toBe(rangeLength(10, 2, seq.length))
    expect(seq.slice(10, 2 + 1)).toBe('') // what the naive slice does — the trap
  })
})

describe('spliceRange', () => {
  const seq = 'ATGCAAATTTGGG' // 13 bp

  it('substitutes an ordinary range', () => {
    expect(spliceRange(seq, 0, 3, 'CCCC')).toBe('CCCC' + 'AAATTTGGG')
    expect(spliceRange(seq, 4, 6, 'TTT')).toBe('ATGC' + 'TTT' + 'TTTGGG')
  })

  it('substitutes an origin-spanning range, tail-first', () => {
    // selection 10..2 covers GGG|ATG; replacing it with 'CCCTTT' must put CCC at 10..12 and TTT at 0..2
    expect(spliceRange(seq, 10, 2, 'CCCTTT')).toBe('TTT' + 'CAAATTT' + 'CCC')
  })

  it('round-trips with selectedBases for both orientations', () => {
    for (const sel of [{ start: 3, end: 8 }, { start: 11, end: 1 }]) {
      const bases = selectedBases(seq, sel)
      expect(spliceRange(seq, sel.start, sel.end, bases)).toBe(seq)
    }
  })

  it('refuses a length mismatch or an out-of-range index', () => {
    expect(spliceRange(seq, 0, 3, 'CCC')).toBeNull()
    expect(spliceRange(seq, 10, 2, 'CC')).toBeNull()
    expect(spliceRange(seq, 20, 25, 'CCCCCC')).toBeNull()
    expect(spliceRange('', 0, 0, 'C')).toBeNull()
  })
})
