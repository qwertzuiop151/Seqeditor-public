// A /note that states a primer's bases (`sequence: ...`) is written once, and a note that merely
// contains "sequence:" is not lost.
//
// Whole-app review 22.11.2026 (io-sequence-files-16). The parser removes EVERY note containing
// "sequence:" from a feature and keeps the letters as `bases`. For a primer_bind the writer then adds
// `/note="sequence: <bases>"` again. The restore step put the file's note back as well when it was the
// only note, so each reopen-and-rewrite added one more /note line; and where the feature kept another
// note, the one containing "sequence:" was not restored at all and was missing from a rewritten block.
// The real chain runs here, as a save does: parseSequenceFile -> genbankTextOf, repeated.
import { describe, expect, it } from 'vitest'
import { parseSequenceFile } from './parseSequenceFile'
import { genbankTextOf } from './exportSequence'
import type { ExportableSequence } from './exportSequence'
import { asOveArray } from '../ove/collections'

const SEQ = 'atggtgagcaagggcgaggagctgttcaccggggtggtgcccatcctggtcgagctggac'.repeat(10) // 600 bp

function genbank(featureLines: string[]): string {
  const origin: string[] = []
  for (let i = 0; i < SEQ.length; i += 60) origin.push(`${String(i + 1).padStart(9)} ${SEQ.slice(i, i + 60).match(/.{1,10}/g)!.join(' ')}`)
  return ['LOCUS       notetest                 600 bp    DNA     circular SYN 01-JAN-2026', 'FEATURES             Location/Qualifiers', ...featureLines, '     CDS             100..300', '                     /label="other"', 'ORIGIN', ...origin, '//', ''].join('\n')
}

type Annotation = { name?: string; type?: string; bases?: string; notes?: Record<string, string[]> }
type Doc = ExportableSequence & { features?: unknown; primers?: unknown }

const open = async (text: string) => (await parseSequenceFile(new File([text], 'n.gb'))) as Doc
const all = (sd: Doc) => [...asOveArray<Annotation>(sd.features), ...asOveArray<Annotation>(sd.primers)].filter(Boolean)
const blockOf = (text: string, label: string) => text.split(/\n(?=\s{5}\S)/).find((b) => b.includes(`"${label}"`)) ?? ''
const noteLines = (block: string) => block.split('\n').filter((l) => /^\s+\/note=/.test(l)).map((l) => l.trim())

/** Open, rename the annotation, save; `n` times over, each time from the text of the save before. */
async function renameCycles(source: string, label: string, n: number): Promise<string[][]> {
  let text = source
  let name = label
  const notes: string[][] = []
  for (let i = 0; i < n; i++) {
    const sd = await open(text)
    const f = all(sd).find((x) => x.name === name)!
    name = `${label}_r${i}`
    f.name = name
    text = genbankTextOf(sd)
    notes.push(noteLines(blockOf(text, name)))
  }
  return notes
}

const PRIMER = ['     primer_bind     5..24', '                     /label="P1"', '                     /note="color: black; sequence: ATGGTGAGCAAGGGCGAGGA"']

describe('a note stating the bases of a primer', () => {
  it('is written once, as the file has it, however often the primer is rewritten', async () => {
    const notes = await renameCycles(genbank(PRIMER), 'P1', 3)
    for (const n of notes) expect(n).toEqual(['/note="color: black; sequence: ATGGTGAGCAAGGGCGAGGA"'])
  })

  it('states the bases the primer has now, in the note that stated them', async () => {
    const sd = await open(genbank(PRIMER))
    const p = all(sd).find((x) => x.name === 'P1')!
    expect(p.bases).toBe('ATGGTGAGCAAGGGCGAGGA')
    p.bases = 'ATGGTGAGCAAGGGCGAGGT'
    p.name = 'P1b'
    expect(noteLines(blockOf(genbankTextOf(sd), 'P1b'))).toEqual(['/note="color: black; sequence: ATGGTGAGCAAGGGCGAGGT"'])
  })

  it('belongs to its own primer where two primers bind the same site', async () => {
    const twoAtOneSite = [
      '     primer_bind     5..24',
      '                     /label="P1"',
      '                     /note="sequence: ATGGTGAGCAAGGGCGAGGA"',
      '     primer_bind     5..24',
      '                     /label="P2"',
      '                     /note="sequence: ATGGTGAGCAAGGGCGAGGC"',
    ]
    const sd = await open(genbank(twoAtOneSite))
    const [p1, p2] = ['P1', 'P2'].map((n) => all(sd).find((x) => x.name === n)!)
    expect(p1.notes?.note).toEqual(['sequence: ATGGTGAGCAAGGGCGAGGA'])
    expect(p2.notes?.note).toEqual(['sequence: ATGGTGAGCAAGGGCGAGGC'])
  })

  it('control: a primer whose note states no bases keeps exactly that note', async () => {
    const plain = ['     primer_bind     5..24', '                     /label="P1"', '                     /note="color: black"']
    const notes = await renameCycles(genbank(plain), 'P1', 3)
    for (const n of notes) expect(n).toEqual(['/note="color: black"'])
  })
})

describe('a note that merely contains "sequence:"', () => {
  it('survives a rewrite of its feature, in its place among the other notes', async () => {
    const promoter = ['     promoter        400..450', '                     /label="Pr"', '                     /note="strong"', '                     /note="consensus sequence: TATAAT"', '                     /note="last"']
    const sd = await open(genbank(promoter))
    const f = all(sd).find((x) => x.name === 'Pr')!
    expect(f.notes?.note).toEqual(['strong', 'consensus sequence: TATAAT', 'last'])
    f.name = 'Pr2'
    expect(noteLines(blockOf(genbankTextOf(sd), 'Pr2'))).toEqual(['/note="strong"', '/note="consensus sequence: TATAAT"', '/note="last"'])
  })
})
