// A record name or description changed under Properties > General is written by the save (whole-app review level C, finding c1-01).
//
// The source-preserving save copied the head of the file (LOCUS ... FEATURES) as it was, so a changed name or description was not written
// when the bases were unchanged, while the window counted the edit as unsaved and the save said "Saved". With a base edit the file was
// rebuilt and the name was written, but the description was not: the writer prefers the DEFINITION the parser kept over the description.
//
// Real chain: parseSequenceFile (the open path, which keeps the source text and its fingerprints) and genbankTextOf (what a save writes).
// The expected lines come from the GenBank format: the LOCUS name is the second token of the LOCUS line, the DEFINITION is the text from
// column 13 of the DEFINITION line and its continuation lines (indented by 12 spaces).
import { describe, expect, it } from 'vitest'
import { insertSequenceDataAtPositionOrRange } from '@teselagen/sequence-utils'
import { parseSequenceFile } from './parseSequenceFile'
import { genbankTextOf, type ExportableSequence } from './exportSequence'

const LF = String.fromCharCode(10)
const CRLF = String.fromCharCode(13) + LF
const BASES = 'acgtgcatcg'.repeat(12) // 120 synthetic bases

const origin = (seq: string) => {
  const out: string[] = []
  for (let i = 0; i < seq.length; i += 60) out.push(`${String(i + 1).padStart(9)} ${seq.slice(i, i + 60).match(/.{1,10}/g)!.join(' ')}`)
  return out
}
const source = (definition: string[] | null, ending = LF) =>
  [
    'LOCUS       pSYN1                    120 bp    DNA     circular SYN 01-JAN-2026',
    ...(definition ?? []),
    'ACCESSION   .',
    'KEYWORDS    .',
    'FEATURES             Location/Qualifiers',
    '     misc_feature    11..40',
    '                     /label="partA"',
    'ORIGIN',
    ...origin(BASES),
    '//',
    '',
  ].join(ending)
const TWO_LINE_DEFINITION = ['DEFINITION  Synthetic test record with a definition that runs on to', '            a second line.']

type Doc = ExportableSequence & { sequence: string; name?: string; description?: string }
const open = async (text: string) => (await parseSequenceFile(new File([text], 'pSYN1.gb'))) as Doc
const linesOf = (text: string) => text.split(/\r?\n/)
const locusTokens = (text: string) => linesOf(text)[0].trim().split(/\s+/)
/** The DEFINITION lines of a GenBank text: the DEFINITION line and the lines indented by 12 spaces right after it. */
const definitionLines = (text: string) => {
  const lines = linesOf(text)
  const at = lines.findIndex((l) => l.startsWith('DEFINITION'))
  if (at < 0) return []
  let end = at + 1
  while (end < lines.length && /^ {12}\S/.test(lines[end])) end++
  return lines.slice(at, end)
}
const fromAccessionOn = (text: string) => text.slice(text.indexOf('ACCESSION'))

describe('a name or description changed in Properties is written by the save', () => {
  it('control: an unchanged document saves byte for byte as the file', async () => {
    const text = source(TWO_LINE_DEFINITION)
    expect(genbankTextOf(await open(text))).toBe(text)
  })

  it('a changed name is the LOCUS name when the bases are unchanged; the rest of the LOCUS line and the file stay as they were', async () => {
    const text = source(TWO_LINE_DEFINITION)
    const saved = genbankTextOf({ ...(await open(text)), name: 'pNEWNAME' })
    expect(locusTokens(saved)).toEqual(['LOCUS', 'pNEWNAME', '120', 'bp', 'DNA', 'circular', 'SYN', '01-JAN-2026'])
    expect(definitionLines(saved)).toEqual(TWO_LINE_DEFINITION)
    expect(fromAccessionOn(saved)).toBe(fromAccessionOn(text))
  })

  it('a name longer than the 16 columns of the LOCUS name field is still one token before the length', async () => {
    const saved = genbankTextOf({ ...(await open(source(TWO_LINE_DEFINITION))), name: 'pNEWNAME_LONGER_THAN_SIXTEEN' })
    expect(locusTokens(saved)).toEqual(['LOCUS', 'pNEWNAME_LONGER_THAN_SIXTEEN', '120', 'bp', 'DNA', 'circular', 'SYN', '01-JAN-2026'])
  })

  it('a changed description is the DEFINITION when the bases are unchanged, the old continuation line included', async () => {
    const text = source(TWO_LINE_DEFINITION)
    const saved = genbankTextOf({ ...(await open(text)), description: 'Edited description' })
    expect(definitionLines(saved)).toEqual(['DEFINITION  Edited description'])
    expect(locusTokens(saved)[1]).toBe('pSYN1')
    expect(fromAccessionOn(saved)).toBe(fromAccessionOn(text))
  })

  it('a description given to a file that had no DEFINITION line stands right under the LOCUS line', async () => {
    const saved = genbankTextOf({ ...(await open(source(null))), description: 'Edited description' })
    expect(linesOf(saved).slice(0, 3).map((l) => l.slice(0, 12).trim())).toEqual(['LOCUS', 'DEFINITION', 'ACCESSION'])
    expect(definitionLines(saved)).toEqual(['DEFINITION  Edited description'])
  })

  it('a file with CRLF line ends keeps CRLF on the rewritten lines', async () => {
    const text = source(TWO_LINE_DEFINITION, CRLF)
    const saved = genbankTextOf({ ...(await open(text)), name: 'pNEWNAME', description: 'Edited description' })
    expect(saved.split(CRLF).join('').includes(LF)).toBe(false)
    expect(locusTokens(saved)[1]).toBe('pNEWNAME')
    expect(definitionLines(saved)).toEqual(['DEFINITION  Edited description'])
  })

  it('with a base edit too, the rebuilt file carries the new name and the new description', async () => {
    const sd = await open(source(TWO_LINE_DEFINITION))
    const edited = { ...sd, ...insertSequenceDataAtPositionOrRange({ sequence: 'gg' }, sd, 0), name: 'pNEWNAME', description: 'Edited description' } as Doc
    const saved = genbankTextOf(edited)
    expect(locusTokens(saved).slice(0, 4)).toEqual(['LOCUS', 'pNEWNAME', '122', 'bp'])
    expect(definitionLines(saved)).toEqual(['DEFINITION  Edited description'])
  })
})
