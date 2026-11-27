// The input and saving defects found by the critical review of 2026-11-03
// (docs/plans/SeqEditor_Alignment-Verification_Plan.md §7). Each case fails on the code before.
import { describe, expect, it } from 'vitest'
import { readsFromParsedRecords, type LoadedRead } from './loadReads'
import { reverseComplement } from './semiGlobalAffine'
import { parseAlignSession, serializeAlignSession, type AlignSession } from './alignSession'

const rec = (name: string, sequence: string) => ({ success: true, messages: [], parsedSequence: { name, sequence } })

describe('every record of a read file is a read', () => {
  it('a FASTA with two records gives two reads, named after file and record (the second used to be dropped)', () => {
    const reads = readsFromParsedRecords('order.fasta', [rec('KFI1', 'ACGTACGT'), rec('KFI2', 'TTTTGGGG')])
    expect(reads.map((r) => r.name)).toEqual(['order.fasta (KFI1)', 'order.fasta (KFI2)'])
    expect(reads.map((r) => r.sequence)).toEqual(['ACGTACGT', 'TTTTGGGG'])
  })
  it('a file with one record keeps the plain file name (control)', () => {
    expect(readsFromParsedRecords('KFI556.fasta', [rec('KFI556', 'ACGT')])[0].name).toBe('KFI556.fasta')
  })
  it('reads U as T', () => {
    expect(readsFromParsedRecords('rna.fasta', [rec('x', 'acguu')])[0].sequence).toBe('ACGTT')
  })
  it('names the file when nothing in it is a sequence', () => {
    expect(() => readsFromParsedRecords('empty.fasta', [rec('x', '')])).toThrow(/empty\.fasta/)
  })
})

describe('reverse complement of IUPAC codes', () => {
  it('complements mixed-base calls (an R on the minus strand is a Y on the plus strand)', () => {
    expect(reverseComplement('ARYKMSWBDHVN')).toBe('NBDHVWSKMRYT')
    expect(reverseComplement('acgr')).toBe('ycgt')
  })
})

describe('a saved alignment keeps the reads it was computed from', () => {
  const read = (id: string): LoadedRead => ({
    id, name: id, fileName: id + '.ab1', sequence: 'ACGT', quality: [40, 40, 40, 40],
    traceData: { A: [1], T: [1], G: [1], C: [1], peaks: [0, 1, 2, 3] }, rawLength: 4, trimStart: 0, trimEnd: 4,
  })
  it('a read removed from the list after aligning keeps its trace in the file', () => {
    const s: AlignSession = {
      reference: { docTitle: 'c', reference: 'ACGT', referenceName: 'c', referenceFeatures: [], circular: false },
      reads: [read('a')],
      selected: ['a'],
      done: {
        readIds: ['a', 'b'],
        result: { referenceAligned: 'ACGT', reads: [], insertionColumns: 0, insertionsAfter: [] },
        extraReads: [read('b')],
      },
    }
    let n = 0
    const back = parseAlignSession(serializeAlignSession(s), () => `new-${n++}`)
    const ids = back.done!.readIds
    const all = [...back.reads, ...(back.done!.extraReads ?? [])]
    expect(ids.map((id) => all.find((r) => r.id === id)?.traceData?.peaks.length)).toEqual([4, 4])
    expect(back.reads).toHaveLength(1) // the list stays as it was
  })
})
