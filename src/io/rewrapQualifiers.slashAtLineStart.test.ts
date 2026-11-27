// A wrapped qualifier value never continues on a line that begins with a slash.
//
// Whole-app review 22.11.2026 (io-sequence-files-19). Every reader (ours and the parser) takes a line
// of the feature table that begins with `/` for a new qualifier. The writer cuts a long value by
// character count, so a note whose 52nd character is a slash continued on a line `/12345/"`; the
// re-wrap took that line for a new qualifier, left the note unterminated, and on reopen the note had
// lost its end and the feature had gained a qualifier named `12345/`. The re-wrap's own breaking at
// spaces could do the same with a word that begins with a slash.
// The real chain runs here: the annotation's note -> genbankTextOf / genbankTextOfRebuilt -> parseSequenceFile.
import { describe, expect, it } from 'vitest'
import { parseSequenceFile } from './parseSequenceFile'
import { genbankTextOf, genbankTextOfRebuilt } from './exportSequence'
import type { ExportableSequence } from './exportSequence'
import { rewrapQualifiers, wrapQualifier } from './rewrapQualifiers'
import { asOveArray } from '../ove/collections'

const SEQ = 'acgtgcatgcaattggccaa'.repeat(30) // 600 bp

function genbank(): string {
  const origin: string[] = []
  for (let i = 0; i < SEQ.length; i += 60) origin.push(`${String(i + 1).padStart(9)} ${SEQ.slice(i, i + 60).match(/.{1,10}/g)!.join(' ')}`)
  return ['LOCUS       slashtest                600 bp    DNA     circular SYN 01-JAN-2026', 'FEATURES             Location/Qualifiers', '     misc_feature    100..300', '                     /label="target"', 'ORIGIN', ...origin, '//', ''].join('\n')
}

type Annotation = { name?: string; notes?: Record<string, string[]> }
type Doc = ExportableSequence & { features?: unknown }
const open = async (text: string) => (await parseSequenceFile(new File([text], 's.gb'))) as Doc
const target = (sd: Doc) => asOveArray<Annotation>(sd.features).find((f) => f && f.name === 'target')!

/** No line of the feature table that continues a value begins with a slash: every `/` line is `/name` or `/name=`. */
function slashLinesAreQualifiers(text: string): boolean {
  const table = text.slice(text.indexOf('FEATURES'), text.indexOf('ORIGIN'))
  return table.split(/\r?\n/).filter((l) => l.trimStart().startsWith('/')).every((l) => /^\s{21}\/(label|note)="/.test(l))
}

const NOTES = [
  // 58 characters; the writer's first line holds 51 of them, so its continuation begins with `/12345/`
  'Backbone from Addgene; map: https://www.addgene.org/12345/',
  // breaking at spaces would put the word `/label=x` at the start of a line
  'cloned between the sites given in the vendor map as /label=x and /note=y of the kit, see the sheet',
  // a slash exactly where both the writer and a space break would start a line
  'aaaaaaaaaa bbbbbbbbbb cccccccccc dddddddddd eeeeeeeee /f /g /h /i /j /k /l /m /n /o /p /q /r /s /t /u /v /w',
]

describe('a note with slashes round-trips whole', () => {
  for (const note of NOTES) {
    it(`through both save paths: ${note.slice(0, 40)}`, async () => {
      for (const save of [genbankTextOf, genbankTextOfRebuilt]) {
        const sd = await open(genbank())
        target(sd).notes = { note: [note] }
        const saved = save(sd)
        expect(slashLinesAreQualifiers(saved)).toBe(true)
        const back = await open(saved)
        expect(target(back).notes).toEqual({ note: [note] })
        // and it stays so on the save after
        target(back).name = 'target'
        expect(target(await open(genbankTextOfRebuilt(back))).notes).toEqual({ note: [note] })
      }
    })
  }

  it('control: a note of the same length without slashes round-trips', async () => {
    const note = 'Backbone from Addgene; map: https:__www.addgene.org_12345_'
    const sd = await open(genbank())
    target(sd).notes = { note: [note] }
    expect(target(await open(genbankTextOf(sd))).notes).toEqual({ note: [note] })
  })
})

describe('rewrapQualifiers', () => {
  it('takes a slash line for a continuation while the value before it is still open', () => {
    const pad = ' '.repeat(21)
    const written = ['FEATURES             Location/Qualifiers', '     misc_feature    100..300', `${pad}/label="target"`, `${pad}/note="Backbone from Addgene; map: https://www.addgene.org`, `${pad}/12345/"`, 'ORIGIN      '].join('\r\n')
    // the value is one value again, broken at a space
    expect(rewrapQualifiers(written).split('\n').slice(3, 5)).toEqual([`${pad}/note="Backbone from Addgene; map:`, `${pad}https://www.addgene.org/12345/"`])
  })

  it('never starts a continuation line with a slash', () => {
    const lines = wrapQualifier(`/note="${NOTES[2]}"`, false)
    expect(lines.slice(1).every((l) => !l.trimStart().startsWith('/'))).toBe(true)
    expect(lines.map((l) => l.trimStart()).join(' ')).toBe(`/note="${NOTES[2]}"`)
  })
})
