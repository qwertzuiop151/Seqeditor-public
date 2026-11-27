// The saved alignment (.seqaln, 2026-09-27) must come back as it was saved, with fresh read ids that
// still point at the same reads everywhere (list, ticks, the alignment and its per-read rows).
import { describe, it, expect } from 'vitest'
import { parseAlignSession, serializeAlignSession, alignSessionSnapshot, type AlignSession } from './alignSession'
import type { LoadedRead } from './loadReads'

const read = (id: string, name: string): LoadedRead => ({
  id, name, fileName: `${name}.ab1`, sequence: 'ACGTACGT', quality: [30, 30, 30, 30, 30, 30, 30, 30],
  traceData: { A: [0, 5, 0], C: [0, 1, 0], G: [0, 0, 7], T: [2, 0, 0], peaks: [1, 2] },
  rawLength: 10, trimStart: 1, trimEnd: 9,
})

const session: AlignSession = {
  reference: { docTitle: 'pDC003', reference: 'ACGTACGTACGT', referenceName: 'pDC003', referenceFeatures: [], circular: true },
  reads: [read('read-3', 'I_f'), read('read-4', 'I_r'), read('read-5', 'IV_f')],
  selected: ['read-3', 'read-5'],
  done: {
    readIds: ['read-3', 'read-5'],
    result: {
      referenceAligned: 'ACGTACGTACGT',
      reads: [
        { id: 'read-3', name: 'I_f', alignedSeq: 'ACGTACGT----', baseIndices: [0, 1], score: 1, identity: 1, gaps: 0, mismatches: 0, isReversed: false, agreement: null },
        { id: 'read-5', name: 'IV_f', alignedSeq: '----ACGTACGT', baseIndices: [0, 1], score: 1, identity: 1, gaps: 0, mismatches: 0, isReversed: true, agreement: null },
      ],
      insertionColumns: 0,
      insertionsAfter: [],
    },
  },
}

describe('alignment session file', () => {
  it('round-trips, with fresh ids that stay consistent everywhere', () => {
    let n = 100
    const back = parseAlignSession(serializeAlignSession(session), () => `read-${n++}`)
    expect(back.reference).toEqual(session.reference)
    expect(back.reads.map((r) => r.name)).toEqual(['I_f', 'I_r', 'IV_f'])
    expect(back.reads.map((r) => r.id)).toEqual(['read-100', 'read-101', 'read-102'])
    // the ticked reads and the aligned reads are the same READS, under their new ids
    const nameOf = (id: string) => back.reads.find((r) => r.id === id)!.name
    expect(back.selected.map(nameOf)).toEqual(['I_f', 'IV_f'])
    expect(back.done!.readIds.map(nameOf)).toEqual(['I_f', 'IV_f'])
    expect(back.done!.result.reads.map((ra) => nameOf(ra.id))).toEqual(['I_f', 'IV_f'])
    // traces and quality travel with the read
    expect(back.reads[0].traceData).toEqual(session.reads[0].traceData)
    expect(back.done!.result.reads[1].isReversed).toBe(true)
  })

  it('refuses a file that is not a saved alignment, saying what was tested', () => {
    expect(() => parseAlignSession('{"hello":1}', () => 'x')).toThrow(/not a \.seqaln alignment/)
    expect(() => parseAlignSession('not json', () => 'x')).toThrow(/not a \.seqaln alignment/)
  })

  it('the close-guard snapshot carries ids only, never traces', () => {
    const snap = alignSessionSnapshot(session)
    expect(snap).toEqual({ kind: 'alignment', reads: ['read-3', 'read-4', 'read-5'], selected: ['read-3', 'read-5'], aligned: ['read-3', 'read-5'] })
  })
})
