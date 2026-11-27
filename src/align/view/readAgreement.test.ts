// The rule the alignment panel states its one number by. Both directions are pinned: what must be
// counted, and what must NOT be (issue #104 — the count has to describe the clone, not the reads'
// error rate).
import { describe, it, expect } from 'vitest'
import { coverageByColumn, countUnanimousDifferences, readSpans } from './readAgreement'

describe('coverageByColumn', () => {
  it('counts reads, and a column no read reaches is 0 — not 1', () => {
    //                        0123456789
    const reads = ['---AAAA---', '----AA----']
    expect(coverageByColumn(reads, 10)).toEqual([0, 0, 0, 1, 2, 2, 1, 0, 0, 0])
  })

  it('never counts the reference: passing it in is what made 54% of pDC070 look one deep', () => {
    const reference = 'AAAAAAAAAA'
    const reads = ['---AA-----']
    const withRef = coverageByColumn([reference, ...reads], 10)
    const readsOnly = coverageByColumn(reads, 10)
    expect(withRef[0]).toBe(1)      // the trap: looks like one read covers column 0
    expect(readsOnly[0]).toBe(0)    // the truth: nothing was sequenced there
  })
})

describe('countUnanimousDifferences', () => {
  const ref = 'ACGTACGTAC'

  it('counts a position only when EVERY covering read disagrees', () => {
    // column 4: both reads say G where the construct says A -> counted
    // column 5: one read agrees -> not counted, that is a read error
    expect(countUnanimousDifferences(ref, ['ACGTGGGTAC', 'ACGTGCGTAC'])).toBe(1)
  })

  it('ignores a read outside its own span rather than treating absence as agreement', () => {
    // The second read reaches only the first half; the difference at column 8 is unanimous among
    // the reads that are actually there.
    expect(countUnanimousDifferences(ref, ['ACGTACGTGC', 'ACGTACG---'])).toBe(1)
  })

  it('counts an insertion column — bases the construct does not have are a difference too', () => {
    // Reference gap at column 6. Note the flanks: a read's span is its CORE (a run of >= 5 bases,
    // the same rule the gap colouring uses), so a fixture has to give each read a real core on both
    // sides or the heuristic — not the rule under test — decides the answer.
    const ref = 'ACGTAC-GTACGT'
    expect(countUnanimousDifferences(ref, ['ACGTACGGTACGT', 'ACGTACGGTACGT'])).toBe(1)
    // ... but not when a covering read agrees that nothing is there
    expect(countUnanimousDifferences(ref, ['ACGTACGGTACGT', 'ACGTAC-GTACGT'])).toBe(0)
  })

  it('is not the "any read differs" rule — that one measures the sequencing, not the clone', () => {
    const reads = ['AGGTACGTAC', 'ACGTACGTAC', 'ACGTACGTAC']
    expect(countUnanimousDifferences(ref, reads)).toBe(0)
  })

  it('reports 0 for a perfect clone and never counts an unread stretch', () => {
    expect(countUnanimousDifferences(ref, ['ACGTACGTAC'])).toBe(0)
    expect(countUnanimousDifferences(ref, [])).toBe(0)
    expect(countUnanimousDifferences(ref, ['----------'])).toBe(0)
  })
})

describe('readSpans', () => {
  it('is the same core rule the gap colouring uses, so the two cannot disagree', () => {
    expect(readSpans(['---AAAAA--'])[0]).toEqual([3, 7])
  })
})

describe('a read cut at the origin (issue #106)', () => {
  // Its two pieces sit at the two ends of the axis; the columns between them were never sequenced.
  //                 0123456789012345
  const reference = 'ACGTACGTACGTACGT'
  //                 ACGTA          <- the read's second piece, at the start of the axis
  //                            TACGT <- its first piece, at the end
  const split     = 'ACGTA' + '------' + 'TACGT'
  const seam: [number, number] = [5, 11]

  it('does not count its own seam as coverage', () => {
    const withSeam = coverageByColumn([split], 16, [seam])
    expect(withSeam.slice(5, 11).every(c => c === 0)).toBe(true)
    // and without the seam the same row claims to cover... nothing there either, because it is
    // gaps — the difference shows in the count below, which is where it does damage.
    expect(withSeam[0]).toBe(1)
    expect(withSeam[15]).toBe(1)
  })

  it('does not report the untouched middle as positions the reads contradict', () => {
    const blind = countUnanimousDifferences(reference, [split])
    const honest = countUnanimousDifferences(reference, [split], [seam])
    expect(blind).toBeGreaterThan(0)   // the seam counted as disagreement — the bug
    expect(honest).toBe(0)             // nothing was sequenced there, so nothing is claimed
  })
})
