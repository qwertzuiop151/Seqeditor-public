// The reads window's model (11.11.2026): the figures a read is listed by, the order of the list and
// what a typed query keeps. Agreement with Biopython on real files is dev/fastq/'s job.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import type { FastqRecord } from '../io/fastq'
import { basesHitsInRead, filterReads, orderReads, readAsFasta, readFileName, readQueryKind, readStats } from './fastqReadsModel'

const rec = (name: string, sequence: string, quality?: string): FastqRecord => ({ name, sequence, quality: quality ?? 'I'.repeat(sequence.length) })
const READS = [
  rec('run:1:1101 1:N:0', 'ACGTACGTAAGG', 'IIIIIIIIIIII'), // mean 40
  rec('run:1:1102 1:N:0', 'TTTT', '!!5I'), // 0 0 20 40 -> 15
  rec('run:1:1103 1:N:0', 'CCTTACGTCCCCCCCC', '5555555555555555'), // 20; carries the reverse complement of ACGTAAGG
  rec('empty', '', ''),
]

describe('readStats', () => {
  it('gives length, the arithmetic mean of the Phred scores, and the scales of the file', () => {
    const s = readStats(READS)
    expect([...s.length]).toEqual([12, 4, 16, 0])
    expect([...s.meanQ]).toEqual([40, 15, 20, 0])
    expect(s.maxQ).toBe(40)
    expect(s.maxLength).toBe(16)
    expect(s.bases).toBe(32)
  })
})

describe('readQueryKind', () => {
  it('reads four or more nucleotide letters as bases, anything else as a name', () => {
    expect(readQueryKind('')).toBe('none')
    expect(readQueryKind('   ')).toBe('none')
    expect(readQueryKind('acgt')).toBe('bases')
    expect(readQueryKind('ACG')).toBe('name')
    expect(readQueryKind('1101')).toBe('name')
    expect(readQueryKind('run:1')).toBe('name')
  })
})

describe('filterReads', () => {
  it('keeps every read without a query', () => {
    expect(filterReads(READS, '')).toBeNull()
  })

  it('finds bases on either strand, in either case', () => {
    expect(filterReads(READS, 'acgtaagg')).toEqual([0, 2]) // read 3 carries CCTTACGT
    expect(filterReads(READS, 'GGGGGGGG')).toEqual([2]) // only as the reverse complement
    expect(filterReads(READS, 'AAAAAAAT')).toEqual([])
  })

  it('finds a part of the name, case-insensitive', () => {
    expect(filterReads(READS, '1102')).toEqual([1])
    expect(filterReads(READS, 'EMPTY')).toEqual([3])
  })
})

describe('orderReads', () => {
  const s = readStats(READS)
  it('is the file order, and its reverse', () => {
    expect([...orderReads(s, null, { key: 'file', ascending: true })]).toEqual([0, 1, 2, 3])
    expect([...orderReads(s, null, { key: 'file', ascending: false })]).toEqual([3, 2, 1, 0])
  })

  it('orders by length and by mean quality, in both directions', () => {
    expect([...orderReads(s, null, { key: 'length', ascending: false })]).toEqual([2, 0, 1, 3])
    expect([...orderReads(s, null, { key: 'meanQ', ascending: true })]).toEqual([3, 1, 2, 0])
  })

  it('keeps the file order among reads that tie, in both directions', () => {
    const ties = readStats([rec('a', 'ACGT'), rec('b', 'ACGT'), rec('c', 'AC'), rec('d', 'ACGT')])
    expect([...orderReads(ties, null, { key: 'length', ascending: true })]).toEqual([2, 0, 1, 3])
    expect([...orderReads(ties, null, { key: 'length', ascending: false })]).toEqual([0, 1, 3, 2])
  })

  it('orders only the reads a query kept', () => {
    expect([...orderReads(s, [0, 2], { key: 'meanQ', ascending: true })]).toEqual([2, 0])
  })
})

describe('basesHitsInRead', () => {
  it('gives every occurrence on both strands, in read coordinates', () => {
    // A0 C1 G2 T3 A4 C5 G6 T7 A8 A9 G10 G11: ACGTA at 0 and at 4, its reverse complement TACGT at 3
    expect(basesHitsInRead('ACGTACGTAAGG', 'ACGTA')).toEqual([
      { start: 0, end: 5, strand: 1 },
      { start: 3, end: 8, strand: -1 },
      { start: 4, end: 9, strand: 1 },
    ])
    expect(basesHitsInRead('CCTTACGTCCCC', 'ACGTAAGG')).toEqual([{ start: 0, end: 8, strand: -1 }])
    expect(basesHitsInRead('AAAAAA', 'AAAA')).toEqual([
      { start: 0, end: 4, strand: 1 },
      { start: 1, end: 5, strand: 1 },
      { start: 2, end: 6, strand: 1 },
    ])
  })

  it('lists a palindromic query once per site', () => {
    expect(basesHitsInRead('TTGAATTCTT', 'GAATTC')).toEqual([{ start: 2, end: 8, strand: 1 }])
  })

  it('gives nothing for a name query', () => {
    expect(basesHitsInRead('ACGT', 'run')).toEqual([])
  })
})

describe('a read opened on its own', () => {
  it('is FASTA under the read\'s own name, in a file named after the FASTQ and the read\'s number', () => {
    expect(readAsFasta(READS[0])).toBe('>run:1:1101 1:N:0\nACGTACGTAAGG\n')
    expect(readFileName('NGS-mitoPCR-run1_R1_001.fastq', 0)).toBe('NGS-mitoPCR-run1_R1_001_read1.fasta')
    expect(readFileName('contig.FQ', 41)).toBe('contig_read42.fasta')
  })
})

describe('the window is built from the alignment panel\'s parts, not from copies of them', () => {
  const view = readFileSync(new URL('./FastqReadsView.tsx', import.meta.url), 'utf8')
  const panel = readFileSync(new URL('../align/view/AlignmentPanel.tsx', import.meta.url), 'utf8')

  it('both draw a row of bases with the values of align/view/rowText.ts', () => {
    for (const src of [view, panel]) {
      expect(src).toMatch(/from '(?:\.\.\/align\/view|\.)\/rowText'/)
      expect(src).not.toMatch(/const ROW_FONT\s*=/)
      expect(src).not.toMatch(/const ROW_H\s*=/)
    }
  })

  // The quality look was chosen on 11.11.2026 from four variants (look C, with a switch to turn the colour
  // strip off). The assertion on the provisional state is turned round
  //: the other looks and the switch between them must not come back.
  it('draws the quality as ONE look, the strip, which a checkbox switches off and the app remembers', () => {
    for (const gone of ['QUALITY_LOOKS', '__seqEditorFastqQualityLook', 'bars3', 'bars1', "'letters'"]) expect(view, gone).not.toContain(gone)
    expect(view).toMatch(/type="checkbox" checked=\{showQuality\}/)
    expect(view).toMatch(/writeString\(QUALITY_STRIP_KEY, on \? 'on' : 'off'\)/)
    // on unless switched off
    expect(view).toMatch(/readString\(QUALITY_STRIP_KEY, 'on'\) !== 'off'/)
  })

  it('the quality classes are the panel\'s own (qLabel), and the ruler its helpers', () => {
    expect(view).toMatch(/qLabel\(q\)/)
    expect(view).toMatch(/rulerStep\(chPx\)/)
  })
})
