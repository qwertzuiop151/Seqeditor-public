// A Part survives the save that keeps the source text.
//
// Whole-app review 22.11.2026 (io-sequence-files-14). The source-preserving save matched blocks against
// features and primers only. A Part the file had (`/pragma="Teselagen_Part"`, which the parser puts into
// `parts`) had "no annotation any more", so its block was removed on every save while the window still
// showed the Part; a Part created in the window (Create > New Part) was never written.
// The real chain runs here, as a save does: parseSequenceFile -> genbankTextOf -> parseSequenceFile.
import { describe, expect, it } from 'vitest'
import { parseSequenceFile } from './parseSequenceFile'
import { genbankTextOf } from './exportSequence'
import type { ExportableSequence } from './exportSequence'
import { asOveArray } from '../ove/collections'
import { PRAGMA_BUCKETS } from './preserveLocations'
import { BUCKET_PRAGMAS } from './restoreDroppedQualifiers'

const SEQ = 'atggtgagcaagggcgaggagctgttcaccggggtggtgcccatcctggtcgagctggac'.repeat(20) // 1200 bp

function genbank(featureLines: string[]): string {
  const origin: string[] = []
  for (let i = 0; i < SEQ.length; i += 60) origin.push(`${String(i + 1).padStart(9)} ${SEQ.slice(i, i + 60).match(/.{1,10}/g)!.join(' ')}`)
  return ['LOCUS       parttest                1200 bp    DNA     circular SYN 01-JAN-2026', 'DEFINITION  test.', 'FEATURES             Location/Qualifiers', ...featureLines, 'ORIGIN', ...origin, '//', ''].join('\n')
}

const GFP = ['     CDS             10..300', '                     /label="gfp"']
const PART = ['     misc_feature    400..600', '                     /label="myPart"', '                     /pragma="Teselagen_Part"']
const PROMOTER = ['     promoter        700..800', '                     /label="prom"']

type Annotation = { name?: string; type?: string; start: number; end: number; strand?: number; notes?: Record<string, unknown> }
type Doc = ExportableSequence & { features?: unknown; parts?: unknown }

const open = async (text: string) => (await parseSequenceFile(new File([text], 'p.gb'))) as Doc
const names = (bucket: unknown) => asOveArray<Annotation>(bucket).filter(Boolean).map((a) => a.name)

describe('a Part in a GenBank file is kept by the source-preserving save', () => {
  it('a file with a Part, saved unchanged, is the file', async () => {
    const source = genbank([...GFP, ...PART, ...PROMOTER])
    const sd = await open(source)
    expect(names(sd.parts)).toEqual(['myPart'])
    expect(genbankTextOf(sd)).toBe(source)
  })

  it('the Part stays when another annotation is renamed, and the rest of the file is untouched', async () => {
    const source = genbank([...GFP, ...PART, ...PROMOTER])
    const sd = await open(source)
    asOveArray<Annotation>(sd.features).find((f) => f.name === 'prom')!.name = 'renamed'
    const saved = genbankTextOf(sd)
    expect(saved).toContain(PART.join('\n'))
    const back = await open(saved)
    expect(names(back.parts)).toEqual(['myPart'])
    expect(names(back.features)).toEqual(['gfp', 'renamed'])
  })

  it('a Part created in the window is written, once, and reads back as a Part', async () => {
    const source = genbank([...GFP, ...PROMOTER])
    const sd = await open(source)
    sd.parts = [...asOveArray<Annotation>(sd.parts), { id: 'np1', name: 'newPart', start: 399, end: 599, strand: 1, type: 'misc_feature' }]
    const saved = genbankTextOf(sd)
    // everything the file had is still there, byte for byte, in front of the new block
    expect(saved.startsWith(source.slice(0, source.indexOf('ORIGIN')))).toBe(true)
    expect(saved.split('newPart').length - 1).toBe(1)
    const back = await open(saved)
    expect(names(back.parts)).toEqual(['newPart'])
    expect(names(back.features)).toEqual(['gfp', 'prom'])
  })

  it('a renamed Part is rewritten as a Part; a feature of the same type over the same span keeps its own block', async () => {
    const twin = ['     misc_feature    400..600', '                     /label="twin"']
    const source = genbank([...GFP, ...PART, ...twin, ...PROMOTER])
    const sd = await open(source)
    expect(names(sd.parts)).toEqual(['myPart'])
    asOveArray<Annotation>(sd.parts)[0].name = 'renamedPart'
    const saved = genbankTextOf(sd)
    expect(saved).toContain(twin.join('\n'))
    const back = await open(saved)
    expect(names(back.parts)).toEqual(['renamedPart'])
    expect(names(back.features).sort()).toEqual(['gfp', 'prom', 'twin'])
  })

  it('a renamed feature over the span of a Part stays a feature: it is not given the Part\'s pragma', async () => {
    const twin = ['     misc_feature    400..600', '                     /label="twin"']
    const sd = await open(genbank([...GFP, ...PART, ...twin, ...PROMOTER]))
    const feature = asOveArray<Annotation>(sd.features).find((f) => f.name === 'twin')!
    expect(feature.notes?.pragma).toBeUndefined()
    feature.name = 'renamedTwin'
    const back = await open(genbankTextOf(sd))
    expect(names(back.parts)).toEqual(['myPart'])
    expect(names(back.features).sort()).toEqual(['gfp', 'prom', 'renamedTwin'])
  })

  it('the pragmas the qualifier restore knows are the ones of the buckets (two lists, kept in step here)', () => {
    expect([...BUCKET_PRAGMAS].sort()).toEqual(PRAGMA_BUCKETS.map((b) => b.pragma).sort())
  })

  it('a Part whose name has a double quote is read with it and kept as the file has it', async () => {
    const quoted = ['     misc_feature    400..600', '                     /label="the ""A"" part"', '                     /pragma="Teselagen_Part"']
    const source = genbank([...GFP, ...quoted, ...PROMOTER])
    const sd = await open(source)
    expect(names(sd.parts)).toEqual(['the "A" part'])
    expect(genbankTextOf(sd)).toBe(source)
  })

  it('a deleted Part is gone from the file, the feature of the same type over the same span is not', async () => {
    const twin = ['     misc_feature    400..600', '                     /label="twin"']
    const source = genbank([...GFP, ...PART, ...twin, ...PROMOTER])
    const sd = await open(source)
    sd.parts = []
    const saved = genbankTextOf(sd)
    expect(saved).toBe(genbank([...GFP, ...twin, ...PROMOTER]))
  })
})
