// A GenBank file with several records: the first is the construct, the others survive every save.
//
// Whole-app review 22.11.2026: after any base edit, Ctrl+S rebuilt the file from the one opened record and wrote it
// over the file. Records 2..n were gone. The real chain is used here: parseSequenceFile -> genbankTextOf.
import { describe, expect, it } from 'vitest'
import { countGenbankRecords, splitFirstGenbankRecord, withTrailingGenbankRecords } from './genbankRecords'
import { parseSequenceFile } from './parseSequenceFile'
import { genbankTextOf } from './exportSequence'
import type { ExportableSequence } from './exportSequence'

function record(name: string, seq: string, eol = '\n'): string {
  return [
    `LOCUS       ${name}                  ${seq.length} bp    DNA     linear   SYN 01-JAN-2026`,
    'FEATURES             Location/Qualifiers',
    '     misc_feature    5..20',
    `                     /label="feat_${name}"`,
    'ORIGIN',
    `        1 ${seq.match(/.{1,10}/g)!.join(' ')}`,
    '//',
  ].join(eol)
}
const A = 'acgtacgtac'.repeat(3)
const B = 'ttttggggcc'.repeat(3)
const C = 'gatcgatcga'.repeat(3)

describe('splitFirstGenbankRecord', () => {
  it('leaves a single record whole, trailing blank lines included', () => {
    const text = `${record('recA', A)}\n\n\n`
    expect(splitFirstGenbankRecord(text)).toEqual({ first: text, rest: '' })
  })

  it('cuts behind the line break of the first `//` when another LOCUS follows', () => {
    const text = `${record('recA', A)}\n${record('recB', B)}\n${record('recC', C)}\n`
    const { first, rest } = splitFirstGenbankRecord(text)
    expect(first).toBe(`${record('recA', A)}\n`)
    expect(rest).toBe(`${record('recB', B)}\n${record('recC', C)}\n`)
    expect(first + rest).toBe(text)
    expect(countGenbankRecords(rest)).toBe(2)
  })

  it('works with Windows line ends', () => {
    const text = `${record('recA', A, '\r\n')}\r\n${record('recB', B, '\r\n')}\r\n`
    const { first, rest } = splitFirstGenbankRecord(text)
    expect(first + rest).toBe(text)
    expect(first.endsWith('//\r\n')).toBe(true)
    expect(rest.startsWith('LOCUS')).toBe(true)
  })

  it('text that is not GenBank is left alone', () => {
    const fasta = '>a\nACGT\n>b\nTTTT\n'
    expect(splitFirstGenbankRecord(fasta)).toEqual({ first: fasta, rest: '' })
  })

  it('joins a rebuilt first record without a final line break to the rest', () => {
    expect(withTrailingGenbankRecords('LOCUS a\n//', 'LOCUS b\n//\n')).toBe('LOCUS a\n//\nLOCUS b\n//\n')
    expect(withTrailingGenbankRecords('LOCUS a\r\n//', 'LOCUS b\r\n//\r\n')).toBe('LOCUS a\r\n//\r\nLOCUS b\r\n//\r\n')
    expect(withTrailingGenbankRecords('LOCUS a\n//\n', undefined)).toBe('LOCUS a\n//\n')
  })
})

describe('a multi-record GenBank file through open and save', () => {
  const second = `${record('recB', B)}\n${record('recC', C)}\n`
  const text = `${record('recA', A)}\n${second}`
  const open = async () => (await parseSequenceFile(new File([text], 'multi.gb'))) as ExportableSequence & { sequence: string }

  it('opens the first record', async () => {
    const sd = await open()
    expect(sd.sequence).toBe(A)
  })

  it('an unchanged save gives the file back byte for byte', async () => {
    expect(genbankTextOf(await open())).toBe(text)
  })

  it('after a base edit the other records are still there, untouched and behind the edited one', async () => {
    const sd = await open()
    sd.sequence = `g${sd.sequence.slice(1)}`
    const saved = genbankTextOf(sd)
    expect((saved.match(/^LOCUS/gm) ?? []).length).toBe(3)
    expect(saved.endsWith(second)).toBe(true)
    // The first record carries the edit and is one complete record.
    const { first } = splitFirstGenbankRecord(saved)
    expect(first).toContain(`gcgtacgtac`)
    expect(first.trimEnd().endsWith('//')).toBe(true)
    // What was saved opens again as the edited construct, with the other records still behind it.
    const again = (await parseSequenceFile(new File([saved], 'multi.gb'))) as ExportableSequence & { sequence: string }
    expect(again.sequence).toBe(`g${A.slice(1)}`)
    expect(genbankTextOf(again).endsWith(second)).toBe(true)
  })

  it('a single-record file saves exactly as before (control)', async () => {
    const single = `${record('recA', A)}\n`
    const sd = (await parseSequenceFile(new File([single], 'one.gb'))) as ExportableSequence
    expect((sd as { originalTrailingRecords?: string }).originalTrailingRecords).toBeUndefined()
    expect(genbankTextOf(sd)).toBe(single)
  })
})
