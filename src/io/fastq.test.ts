// The FASTQ reader (11.11.2026). The cases are the ones bio-parsers' own route got wrong, measured
// in dev/fastq/bio-parsers-fastq-baseline-probe.mjs: `.fq`, an N, a "+name" line, a blank line, a
// wrapped sequence. Agreement with an independent program (Biopython) on real and synthetic files
// is the job of dev/fastq/fastq-reader-verify-biopython.py, not of this file.
import { describe, it, expect } from 'vitest'
import { isFastqFileName, parseFastq, phredScores } from './fastq'

const REC = '@r1 first read\nACGTACGTAC\n+\nIIIIIIIIII\n'

describe('parseFastq', () => {
  it('reads the plain four-line form, every record, in file order', () => {
    const recs = parseFastq(REC + '@r2\nTTTT\n+\n!!!!\n')
    expect(recs).toEqual([
      { name: 'r1 first read', sequence: 'ACGTACGTAC', quality: 'IIIIIIIIII' },
      { name: 'r2', sequence: 'TTTT', quality: '!!!!' },
    ])
  })

  it('reads CRLF line endings, a byte-order mark and a file without a final line break', () => {
    expect(parseFastq('﻿' + REC.replace(/\n/g, '\r\n'))).toEqual(parseFastq(REC))
    expect(parseFastq(REC.trimEnd())).toEqual(parseFastq(REC))
  })

  it('keeps an N and every other IUPAC code, in the case the file uses', () => {
    const [r] = parseFastq('@x\nACGTUNRYSWKMBDHVacgtn\n+\n' + 'I'.repeat(21) + '\n')
    expect(r.sequence).toBe('ACGTUNRYSWKMBDHVacgtn')
  })

  it('reads a "+" line that repeats the name', () => {
    expect(parseFastq('@r1\nACGT\n+r1\nIIII\n')).toEqual([{ name: 'r1', sequence: 'ACGT', quality: 'IIII' }])
  })

  it('passes over blank lines between records', () => {
    expect(parseFastq('\n' + REC + '\n\n' + REC + '\n')).toHaveLength(2)
  })

  it('joins a sequence and a quality wrapped over several lines into ONE record', () => {
    expect(parseFastq('@r1\nACGTA\nCGTAC\n+\nIIIII\nHHHHH\n')).toEqual([{ name: 'r1', sequence: 'ACGTACGTAC', quality: 'IIIIIHHHHH' }])
  })

  it('reads the quality by LENGTH: a quality line may begin with "@" or "+"', () => {
    const recs = parseFastq('@r1\nACGT\n+\n@III\n@r2\nACGT\n+\n+II@\n')
    expect(recs.map((r) => r.quality)).toEqual(['@III', '+II@'])
    expect(recs.map((r) => r.name)).toEqual(['r1', 'r2'])
  })

  it('keeps a record without bases (its consumers decide what an empty read is)', () => {
    expect(parseFastq('@empty\n\n+\n\n' + REC).map((r) => r.sequence.length)).toEqual([0, 10])
  })

  it('returns no record for an empty text', () => {
    expect(parseFastq('')).toEqual([])
    expect(parseFastq('\n\n')).toEqual([])
  })
})

describe('parseFastq refuses what is not FASTQ, naming the record, the line and what was tested', () => {
  const refusalOf = (text: string): string => {
    try {
      parseFastq(text)
    } catch (e) {
      return (e as Error).message
    }
    return ''
  }

  it('a header that does not begin with "@" (a FASTA file under a FASTQ name)', () => {
    expect(refusalOf('>r1\nACGT\n')).toBe('Not a valid FASTQ file: record 1 (line 1) does not begin with "@".')
  })

  it('the SECOND record, by its own number and line', () => {
    expect(refusalOf(REC + 'r2\nACGT\n+\nIIII\n')).toBe('Not a valid FASTQ file: record 2 (line 5) does not begin with "@".')
  })

  it('a quality shorter or longer than the sequence', () => {
    expect(refusalOf('@r1\nACGT\n+\nIII\n')).toMatch(/record 1 \(line 1\) has 3 quality characters for 4 bases; the file ends inside the record\.$/)
    expect(refusalOf('@r1\nACGT\n+\nIIIII\n')).toMatch(/record 1 \(line 1\) has 5 quality characters for 4 bases\.$/)
  })

  it('a file that ends before the "+" line', () => {
    expect(refusalOf('@r1\nACGT\n')).toMatch(/has no "\+" line; the file ends inside the record\.$/)
  })

  it('a character in the sequence that is no nucleotide code', () => {
    expect(refusalOf('@r1\nAC-T\n+\nIIII\n')).toMatch(/carries "-" in its sequence, which is no nucleotide code\.$/)
    expect(refusalOf('@r1\nAC1T\n+\nIIII\n')).toMatch(/carries "1" in its sequence/)
  })

  it('a quality character outside Phred+33', () => {
    expect(refusalOf('@r1\nACGT\n+\nII I\n')).toMatch(/quality line that is no Phred\+33 code\.$/)
  })
})

describe('phredScores', () => {
  it('is Phred + 33: "!" is 0, "I" is 40, "~" is 93', () => {
    expect(phredScores('!I~5')).toEqual([0, 40, 93, 20])
  })
})

describe('isFastqFileName', () => {
  it('takes both extensions in either case, and only at the end of the name', () => {
    for (const n of ['a.fastq', 'a.fq', 'A.FASTQ', 'run_R1_001.Fq']) expect(isFastqFileName(n)).toBe(true)
    for (const n of ['a.fasta', 'a.fastq.gz', 'fastq', 'a.fq.txt']) expect(isFastqFileName(n)).toBe(false)
  })
})

describe('the reader hands out records, never an editor object with a quality track', () => {
  // The first version (2.16.63 as built at 20:36) had `fastqRecordToSequenceData`, which gave the
  // editor `chromatogramData` so its chromatogram track drew the quality. Rejected the same evening
  // (the quality track looked bad): the quality is shown in the reads window. The
  // assertion is turned round, not deleted, so the helper does not come back.
  it('exports no such helper', async () => {
    const mod = (await import('./fastq')) as Record<string, unknown>
    expect(mod.fastqRecordToSequenceData).toBeUndefined()
    expect(Object.keys(mod).sort()).toEqual(['FASTQ_EXTS', 'isFastqFileName', 'parseFastq', 'phredScores'])
  })
})
