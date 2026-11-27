// The reads window acts only on a read the list shows, and keeps keyboard focus on the list after a click on a name
// (review findings search-reads-designer-08 and -09).
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import type { FastqRecord } from '../io/fastq'
import { filterReads, shownSelection } from './fastqReadsModel'

const rec = (name: string, sequence: string): FastqRecord => ({ name, sequence, quality: 'I'.repeat(sequence.length) })
const READS = [rec('read_alpha', 'ACGTACGTAAAA'), rec('read_beta', 'TTGGGGCCCCTT'), rec('read_gamma', 'AAGGGGCCCCAA')]

describe('selection under a filter', () => {
  it('a read hidden by the filter is not selected', () => {
    const kept = filterReads(READS, 'GGGGCCCC')
    expect(kept).toEqual([1, 2])
    expect(shownSelection(0, kept)).toBeNull()
  })

  it('a shown read stays selected, and no filter keeps every choice (controls)', () => {
    expect(shownSelection(2, filterReads(READS, 'GGGGCCCC'))).toBe(2)
    expect(shownSelection(0, filterReads(READS, 'read_alpha'))).toBe(0)
    expect(shownSelection(1, null)).toBe(1)
    expect(shownSelection(null, [0, 1])).toBeNull()
  })

  it('works on a large list (binary search over file order)', () => {
    const kept = Array.from({ length: 50_000 }, (_, i) => i * 2)
    expect(shownSelection(99_998, kept)).toBe(99_998)
    expect(shownSelection(99_999, kept)).toBeNull()
  })
})

describe('FastqReadsView wiring', () => {
  const src = readFileSync(new URL('./FastqReadsView.tsx', import.meta.url), 'utf8')
  it('the actions read the shown selection', () => {
    expect(src).toMatch(/const selected = useMemo\(\(\) => shownSelection\(chosen, kept\)/)
  })
  it('a click on a read name gives keyboard focus back to the list', () => {
    expect(src).toMatch(/setSelected\(idx\)\s*\n[\s\S]{0,400}scrollRef\.current\?\.focus\(\{ preventScroll: true \}\)/)
  })
})
