// A double quote or a backslash inside a GenBank qualifier value survives open, edit, save and reopen.
// Whole-app review 22.11.2026 (io/genbankQualifierQuotes.ts). The real chain: parseSequenceFile -> genbankTextOf -> parseSequenceFile.
import { describe, expect, it } from 'vitest'
import { doubleQuotesForExport, shieldQualifierValues, unshieldAnnotations } from './genbankQualifierQuotes'
import { parseSequenceFile } from './parseSequenceFile'
import { genbankTextOf } from './exportSequence'
import type { ExportableSequence } from './exportSequence'
import { asOveArray } from '../ove/collections'

const SEQ = 'acgtacgtac'.repeat(6)
const gb = (...qualifierLines: string[]): string =>
  [
    'LOCUS       q                         60 bp    DNA     linear   SYN 01-JAN-2026',
    'FEATURES             Location/Qualifiers',
    '     misc_feature    5..40',
    ...qualifierLines.map((l) => `                     ${l}`),
    'ORIGIN',
    `        1 ${SEQ.match(/.{10}/g)!.join(' ')}`,
    '//',
    '',
  ].join('\n')

type Feature = { name?: string; notes?: Record<string, string[]> }
type Doc = ExportableSequence & { sequence: string; features?: unknown }
const open = async (text: string) => (await parseSequenceFile(new File([text], 'q.gb'))) as Doc
const feature = (sd: Doc): Feature => asOveArray<Feature>(sd.features)[0]
const note = (sd: Doc): string => (feature(sd).notes?.note ?? []).join('|')

describe('shield and unshield', () => {
  it('touches only quotes and backslashes INSIDE a quoted value', () => {
    const line = '                     /note="a ""b"" c\\d"'
    const shielded = shieldQualifierValues(line)
    expect(shielded).not.toBe(line)
    expect(shielded.match(/"/g)).toHaveLength(2) // the two that delimit the value
    expect(shielded).not.toContain('\\')
    const f: Feature = { name: shielded.slice(28, -1), notes: { note: [shielded.slice(28, -1)] } }
    unshieldAnnotations([f])
    expect(f.notes!.note[0]).toBe('a "b" c\\d')
    expect(f.name).toBe('a "b" c\\d')
  })

  it('returns the very same text when there is nothing to shield', () => {
    const text = gb('/note="plain value"', '/label="f1"')
    expect(shieldQualifierValues(text)).toBe(text)
  })

  it('doubles quotes on the export copy', () => {
    const f: Feature = { name: 'the "A" site', notes: { note: ['say "x"', 'plain'] } }
    doubleQuotesForExport([f])
    expect(f).toEqual({ name: 'the ""A"" site', notes: { note: ['say ""x""', 'plain'] } })
  })
})

describe('a quoted qualifier value through open, edit, save, reopen', () => {
  const FULL = 'similar to "hypothetical protein" from E. coli'

  it('reads the whole value', async () => {
    expect(note(await open(gb('/note="similar to ""hypothetical protein"" from E. coli"', '/label="f1"')))).toBe(FULL)
  })

  it('reads a value that begins and ends with a quote (the form in pJF1485.gb)', async () => {
    expect(note(await open(gb('/note="""A"" overhang from GreenGate"', '/label="f1"')))).toBe('"A" overhang from GreenGate')
    expect(note(await open(gb('/note="overhang ""A"""', '/label="f1"')))).toBe('overhang "A"')
  })

  it('an unchanged save gives the file back byte for byte', async () => {
    const text = gb('/note="similar to ""hypothetical protein"" from E. coli"', '/label="f1"')
    expect(genbankTextOf(await open(text))).toBe(text)
  })

  it('after a base edit the value is written doubled and reads back whole', async () => {
    const sd = await open(gb('/note="similar to ""hypothetical protein"" from E. coli"', '/label="f1"'))
    sd.sequence = `g${sd.sequence.slice(1)}` // the sequence changed: the whole file is rebuilt
    const saved = genbankTextOf(sd)
    expect(saved).toContain('/note="similar to ""hypothetical protein"" from E. coli"')
    const again = await open(saved)
    expect(note(again)).toBe(FULL)
    expect(again.sequence[0]).toBe('g')
  })

  it('a quote typed into a note or a name in the app is saved doubled and survives the reopen', async () => {
    const sd = await open(gb('/note="plain"', '/label="f1"'))
    const f = feature(sd)
    f.notes = { ...f.notes, note: ['the "A" overhang'] }
    f.name = 'site "A"'
    const saved = genbankTextOf(sd)
    expect(saved).toContain('/note="the ""A"" overhang"')
    const again = await open(saved)
    expect(note(again)).toBe('the "A" overhang')
    expect(feature(again).name).toBe('site "A"')
  })

  it('a backslash in a value is kept (the parser turned it into a space)', async () => {
    const sd = await open(gb('/note="path C:\\lab\\maps"', '/label="f1"'))
    expect(note(sd)).toBe('path C:\\lab\\maps')
    sd.sequence = `g${sd.sequence.slice(1)}`
    expect(note(await open(genbankTextOf(sd)))).toBe('path C:\\lab\\maps')
  })

  it('a value without quotes is unaffected (control)', async () => {
    const sd = await open(gb('/note="similar to hypothetical protein from E. coli"', '/label="f1"'))
    expect(note(sd)).toBe('similar to hypothetical protein from E. coli')
    sd.sequence = `g${sd.sequence.slice(1)}`
    expect(note(await open(genbankTextOf(sd)))).toBe('similar to hypothetical protein from E. coli')
  })
})
