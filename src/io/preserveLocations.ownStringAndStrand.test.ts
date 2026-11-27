// The remembered location string of a feature goes back to THAT feature, and never against an edit.
//
// Whole-app review 22.11.2026 (io-sequence-files-03 and -11). The strings were handed out in the order of
// whatever blocks one serialisation happened to hold, keyed by type + first + last number:
//   * a renamed feature that was not the first of its key took the first one's string (the shape of
//     pAGT10983.gb: three misc_feature over 184..691, written `184..>691`, `<184..>691`, `184..>691`);
//   * a plain location sharing its key with an unsure one took the unsure one's string;
//   * a strand flip or an edited inner span of a join was written back as the file had it, because
//     neither changes the first and last number.
// The real chain runs here, as a save does: parseSequenceFile -> genbankTextOf.
import { describe, expect, it } from 'vitest'
import { parseSequenceFile } from './parseSequenceFile'
import { genbankTextOf } from './exportSequence'
import type { ExportableSequence } from './exportSequence'
import { asOveArray } from '../ove/collections'

const SEQ = 'acgtgcatgcaattggccaa'.repeat(40) // 800 bp

function genbank(featureLines: string[]): string {
  const origin: string[] = []
  for (let i = 0; i < SEQ.length; i += 60) origin.push(`${String(i + 1).padStart(9)} ${SEQ.slice(i, i + 60).match(/.{1,10}/g)!.join(' ')}`)
  return [
    'LOCUS       testfile                 800 bp    DNA     linear   SYN 01-JAN-2026',
    'DEFINITION  test.',
    'FEATURES             Location/Qualifiers',
    ...featureLines,
    '     CDS             600..700',
    '                     /label="other"',
    'ORIGIN',
    ...origin,
    '//',
    '',
  ].join('\n')
}

type Feature = { name?: string; type?: string; start: number; end: number; strand?: number; forward?: boolean; arrowheadType?: string; locations?: { start: number; end: number }[]; notes?: Record<string, unknown> }
type Doc = ExportableSequence & { features: Feature[] | Record<string, Feature> }

async function open(featureLines: string[]): Promise<Doc> {
  return (await parseSequenceFile(new File([genbank(featureLines)], 't.gb'))) as Doc
}
const named = (sd: Doc, name: string) => asOveArray<Feature>(sd.features).find((f) => f && f.name === name)!
/** The location the saved text states for the feature with this label. */
function savedLocation(text: string, label: string): string | null {
  const block = text.split(/\r?\n(?=\s{5}\S)/).find((b) => b.includes(`"${label}"`) || b.includes(`=${label}`))
  if (!block) return null
  return block.split(/\r?\n\s+\//)[0].replace(/^\s{5}\S+/, '').replace(/\s+/g, '')
}
function changeOneBase(sd: Doc): void {
  const s = sd.sequence as string
  sd.sequence = s.slice(0, 750) + (s[750] === 'a' ? 'c' : 'a') + s.slice(751)
}

const TRIO = [
  '     misc_feature    184..>691',
  '                     /label="first"',
  '     misc_feature    <184..>691',
  '                     /label="second"',
  '     misc_feature    184..>691',
  '                     /label="third"',
]

describe('several features of one type over one span keep their own location strings', () => {
  it('a renamed feature that is not the first of the three keeps its own string', async () => {
    const sd = await open(TRIO)
    named(sd, 'second').name = 'renamed'
    const saved = genbankTextOf(sd)
    expect(savedLocation(saved, 'renamed')).toBe('<184..>691')
    expect(savedLocation(saved, 'first')).toBe('184..>691')
    expect(savedLocation(saved, 'third')).toBe('184..>691')
  })

  it('after the first of the three is deleted and a base changed, the other two keep their own strings', async () => {
    const sd = await open(TRIO)
    sd.features = asOveArray<Feature>(sd.features).filter((f) => f.name !== 'first')
    changeOneBase(sd)
    const saved = genbankTextOf(sd)
    expect(savedLocation(saved, 'second')).toBe('<184..>691')
    expect(savedLocation(saved, 'third')).toBe('184..>691')
  })

  it('a plain location keeps being plain beside an unsure one of the same type and span', async () => {
    const sd = await open(['     misc_feature    184..691', '                     /label="plain"', '     misc_feature    <184..>691', '                     /label="unsure"'])
    changeOneBase(sd)
    const saved = genbankTextOf(sd)
    expect(savedLocation(saved, 'plain')).toBe('184..691')
    expect(savedLocation(saved, 'unsure')).toBe('<184..>691')
  })
})

describe('a remembered location string never contradicts an edit', () => {
  it('a feature flipped to the reverse strand is saved on the reverse strand, still with its unsure ends', async () => {
    const sd = await open(['     misc_feature    <100..>500', '                     /label="target"'])
    const f = named(sd, 'target')
    f.strand = -1
    f.forward = false
    f.arrowheadType = 'BOTTOM'
    expect(savedLocation(genbankTextOf(sd), 'target')).toBe('complement(<100..>500)')
  })

  it('a reverse join flipped to forward is saved forward, still as the join', async () => {
    const sd = await open(['     misc_feature    complement(join(100..200,300..500))', '                     /label="target"'])
    const f = named(sd, 'target')
    f.strand = 1
    f.forward = true
    f.arrowheadType = 'TOP'
    expect(savedLocation(genbankTextOf(sd), 'target')).toBe('join(100..200,300..500)')
  })

  it('an edited inner span of a join is saved as edited', async () => {
    const sd = await open(['     misc_feature    join(100..200,300..500)', '                     /label="target"'])
    const f = named(sd, 'target')
    expect(f.locations).toHaveLength(2)
    f.locations = [{ ...f.locations![0], end: 249 }, { ...f.locations![1] }]
    expect(savedLocation(genbankTextOf(sd), 'target')).toBe('join(100..250,300..500)')
  })

  it('a removed middle span of a join is saved as removed', async () => {
    const sd = await open(['     misc_feature    join(100..200,300..350,400..500)', '                     /label="target"'])
    const f = named(sd, 'target')
    expect(f.locations).toHaveLength(3)
    f.locations = [{ ...f.locations![0] }, { ...f.locations![2] }]
    expect(savedLocation(genbankTextOf(sd), 'target')).toBe('join(100..200,400..500)')
  })

  it('control: a moved feature states its new coordinates, a note edit keeps the unsure ends', async () => {
    const moved = await open(['     misc_feature    <100..>500', '                     /label="target"'])
    named(moved, 'target').start = 109
    expect(savedLocation(genbankTextOf(moved), 'target')).toBe('110..500')

    const noted = await open(['     misc_feature    <100..>500', '                     /label="target"'])
    named(noted, 'target').notes = { ...(named(noted, 'target').notes || {}), note: ['x'] }
    expect(savedLocation(genbankTextOf(noted), 'target')).toBe('<100..>500')
  })

  it('control: a trans-spliced join that mixes strands is written as the file has it, however the parser read its strand', async () => {
    // The parser takes the strand from the FIRST line of a location: the same join is forward when
    // its complement() stands on the second line and reverse when it stands on the first.
    const lines = [
      '     CDS             join(100..150,160..170,180..190,200..210,220..230,',
      '                     complement(300..400))',
      '                     /label="wrapped"',
      '     CDS             join(410..450,complement(460..500))',
      '                     /label="short"',
    ]
    const sd = await open(lines)
    expect([named(sd, 'wrapped').strand, named(sd, 'short').strand]).toEqual([1, -1])
    changeOneBase(sd)
    const saved = genbankTextOf(sd)
    expect(savedLocation(saved, 'wrapped')).toBe('join(100..150,160..170,180..190,200..210,220..230,complement(300..400))')
    expect(savedLocation(saved, 'short')).toBe('join(410..450,complement(460..500))')
  })

  it('control: the same file saved unchanged is the file', async () => {
    const lines = [...TRIO, '     misc_feature    complement(join(20..30,40..50))', '                     /label="j"']
    const sd = await open(lines)
    expect(genbankTextOf(sd)).toBe(genbank(lines))
  })
})
