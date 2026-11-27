// What the alignment window takes as a read (30.10.2026, a whole-plasmid sequencing zip): FASTQ is a
// read format, and the provider's tables, reports and variant files are NOT, whichever route they
// arrive by (the dialog filters by extension, a drop did not, and bio-parsers reads any text as a
// bare sequence). A FASTQ carries qualities but no trace, and must not get an empty chromatogram.
import { describe, expect, it } from 'vitest'
import { READ_EXTS, hasTrace, isReadFileName, notAReadMessage, parseReadFiles, readNameOf } from './loadReads'

describe('read file types', () => {
  it('takes the sequence files of a WPS result, FASTQ included', () => {
    for (const n of ['pDC132_I_1-of-1.ab1', 'contig.fasta', 'x.fa', 'contig.fastq', 'x.fq', 'annotation.gbk', 'map.gb', 'read.seq', 'read.txt', 'READ.AB1'])
      expect(isReadFileName(n), n).toBe(true)
    expect(READ_EXTS).toContain('fastq')
  })

  it('refuses the tables, reports and variant files of the same zip', () => {
    for (const n of ['annotation.csv', 'annotation.html', 'base_count.tsv', 'vc.tsv', 'vc.vcf.gz', 'vc.vcf.gz.tbi', 'report.html', 'noextension'])
      expect(isReadFileName(n), n).toBe(false)
  })

  it('refuses them on EVERY route, before parsing, naming the extension as the reason', async () => {
    const { reads, failed } = await parseReadFiles([new File(['Contig,Position'], 'pDC132_vc.csv'), new File(['<html>'], 'report.html')])
    expect(reads).toEqual([])
    expect(failed).toEqual([notAReadMessage('pDC132_vc.csv'), notAReadMessage('report.html')])
    expect(failed[0]).toMatch(/not a read file \(accepted: \.ab1, .*\.fastq/)
  })

  it('lists a read under its FILE name, so the files of one clone stay apart', () => {
    // Measured in the packaged window: by the name inside the file, the GenBank contig was "plasmid"
    // and the FASTA one carried its whole header line.
    // And WITH the extension: the provider's _contig.fasta and _contig.fastq differ in nothing else.
    expect(readNameOf('pDC132_I_27-10-2026_annotation.gbk')).toBe('pDC132_I_27-10-2026_annotation.gbk')
    expect(readNameOf('pDC132_I_27-10-2026_contig.fastq')).not.toBe(readNameOf('pDC132_I_27-10-2026_contig.fasta'))
    expect(readNameOf('KFI556.ab1')).toBe('KFI556.ab1')
  })

  it('draws a trace only where there is one: a FASTQ has qualities and empty channels', () => {
    const fastqLike = { baseCalls: ['A'], qualNums: [40], aTrace: [], tTrace: [], gTrace: [], cTrace: [], basePos: [] }
    expect(hasTrace(fastqLike)).toBe(false)
    expect(hasTrace(undefined)).toBe(false)
    const ab1Like = { baseCalls: ['A'], qualNums: [40], aTrace: [1, 5, 1], tTrace: [0, 0, 0], gTrace: [0, 0, 0], cTrace: [0, 0, 0], basePos: [1] }
    expect(hasTrace(ab1Like)).toBe(true)
  })
})
