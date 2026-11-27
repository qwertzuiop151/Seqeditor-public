// What the single decode path refuses: files of the app that are not sequences, and a sequence file without any bases.
//
// Whole-app review packet 3:
//   * io-sequence-files-05 / search-reads-designer-21: the format rule let .seqaln and .seqdesign through (they are files the app can
//     OPEN, not sequence files), and bio-parsers' header-less FASTA fallback read the letters of their JSON as bases: the library index
//     and the digest folder search took an alignment or a design as a construct.
//   * io-sequence-files-10: a GenBank record without ORIGIN (an NCBI CON record) resolved as a 0 bp construct, while the module's
//     contract says a file without usable sequence throws.
import { describe, expect, it } from 'vitest'
import { parseSequenceFile } from './parseSequenceFile'
import { isSequenceFile } from './fileTypes'

const open = (text: string, name: string) => parseSequenceFile(new File([text], name))

const GB = [
  'LOCUS       demo                      30 bp    DNA     circular SYN 01-JAN-2026',
  'FEATURES             Location/Qualifiers',
  '     misc_feature    1..10',
  '                     /label="x"',
  'ORIGIN',
  '        1 acgtacgtac gtacgtacgt acgtacgtac',
  '//',
  '',
].join('\n')

describe('files of the app that are not sequence files', () => {
  it('a saved alignment is refused by name, not read as bases', async () => {
    const json = JSON.stringify({ format: 'seqeditor-alignment', version: 1, reference: { name: 'ref', sequence: 'ACGTACGTACGTACGTACGT' }, reads: [] })
    await expect(open(json, 'run1.seqaln')).rejects.toThrow('.seqaln is not a sequence format.')
  })

  it('a design is refused by name, not read as bases', async () => {
    await expect(open(JSON.stringify({ format: 'seqdesign', version: 1, boxes: [] }), 'my.seqdesign')).rejects.toThrow('.seqdesign is not a sequence format.')
  })

  it('isSequenceFile: sequence formats yes, the app\'s own JSON formats no', () => {
    expect(['a.gb', 'a.GBK', 'a.sbd', 'a.fastq', 'a.ab1', 'a.dna', 'a.seq', 'a.fa'].every(isSequenceFile)).toBe(true)
    expect(['a.seqaln', 'a.seqdesign', 'a.jpg'].some(isSequenceFile)).toBe(false)
  })

  it('control: a GenBank file opens', async () => {
    expect((await open(GB, 'demo.gb')).sequence?.length).toBe(30)
  })
})

describe('a GenBank record without any bases', () => {
  it('throws "The file contains no sequence." instead of opening as 0 bp', async () => {
    const con = [
      'LOCUS       NZ_CON01   5000 bp    DNA     linear   CON 01-JAN-2026',
      'DEFINITION  contig record.',
      'FEATURES             Location/Qualifiers',
      '     source          1..5000',
      '                     /organism="Escherichia coli"',
      '     gene            100..900',
      '                     /gene="abcA"',
      'CONTIG      join(AB000001.1:1..5000)',
      '//',
      '',
    ].join('\n')
    await expect(open(con, 'con.gb')).rejects.toThrow('The file contains no sequence.')
  })
})
