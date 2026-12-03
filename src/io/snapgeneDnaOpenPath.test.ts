// A SnapGene .dna file through the REAL open path of the app (parseSequenceFile), as the Open button, a dropped file and the library index read it. Until 2.17.13 this path went through the SnapGene reader of
// bio-parsers, which dropped every qualifier, counted a gap segment as a location and did not read the primers (a corpus of 23 public files: 359 qualifier values, 5 gaps and 34 primers lost). The expectation is
// the one of src/fixtures/dna/ (made from the packets of each file and checked against Biopython, not taken from the app).
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parseSequenceFile } from './parseSequenceFile'
import { asOveArray } from '../ove/collections'

interface Expected {
  length: number
  features: { name: string; type: string; strand: number; start: number; end: number; locations: { start: number; end: number }[] | null; notes: Record<string, string[]> }[]
  primerSites: { name: string; strand: number; start: number; end: number }[]
}
const expected = JSON.parse(readFileSync(new URL('../fixtures/dna/expected-by-the-packets-and-biopython.json', import.meta.url), 'utf8')) as Record<string, Expected>
const open = (file: string) => parseSequenceFile(new File([readFileSync(new URL(`../fixtures/dna/${file}`, import.meta.url))], file))
type Opened = Awaited<ReturnType<typeof open>> & { features?: unknown; primers?: unknown; description?: string }

describe('a SnapGene file opened by the app', () => {
  for (const [file, want] of Object.entries(expected)) {
    it(`${file}: every feature with its qualifiers and every primer site`, async () => {
      const sd = (await open(file)) as Opened
      expect(sd.sequence?.length).toBe(want.length)
      const features = asOveArray<{ name: string; type: string; strand: number; start: number; end: number; locations?: { start: number; end: number }[]; notes?: Record<string, string[]> }>(sd.features)
      expect(features.map((f) => ({ name: f.name, type: f.type, strand: f.strand, start: f.start, end: f.end, locations: f.locations ?? null, notes: f.notes ?? {} }))).toEqual(want.features)
      const sites = asOveArray<{ name: string; strand: number; start: number; end: number }>(sd.primers)
      expect(sites.map((p) => ({ name: p.name, strand: p.strand, start: p.start, end: p.end }))).toEqual(want.primerSites)
    })
  }

  it('opens as a ring, as every construct does (the file\'s own statement is not believed, io/openTopology.ts), also a file that says linear', async () => {
    expect(((await open('sample-d.dna')) as Opened).circular).toBe(true)
  })

  it('keeps the /gene and the /label that the tidy-up of bio-parsers would take for the name of the feature', async () => {
    const withGene = asOveArray<{ name: string; notes?: Record<string, string[]> }>(((await open('addgene-plasmid-50004-sequence-74675.dna')) as Opened).features)
    expect(withGene.some((f) => f.notes?.gene?.[0] === 'bla')).toBe(true)
    const withLabel = asOveArray<{ name: string; notes?: Record<string, string[]> }>(((await open('sample-d.dna')) as Opened).features)
    expect(withLabel.find((f) => f.name === 'FeatureD')?.notes?.label).toEqual(['SampleFeatureD'])
  })

  it('does not count the gap of a spliced feature as a part of it', async () => {
    const features = asOveArray<{ name: string; locations?: { start: number; end: number }[] }>(((await open('sample-f.dna')) as Opened).features)
    const spliced = features.find((f) => (f.locations?.length ?? 0) > 1)
    expect(spliced).toBeDefined()
    // sample-f has three gap segments over its two features; no location of the app is one of them
    const wantLocations = expected['sample-f.dna'].features.flatMap((f) => f.locations ?? [])
    expect(features.flatMap((f) => f.locations ?? [])).toEqual(wantLocations)
  })

  it('saved as GenBank, the file keeps what SnapGene held: the qualifiers of every feature and the primer sites', async () => {
    const { genbankTextOf } = await import('./exportSequence')
    const text = genbankTextOf((await open('sample-hybridization-params.dna')) as never)
    const flat = text.replace(/\n\s{21}(?!\/)/g, '')
    expect(flat).toContain('/note="tail for long reverse primer for tagging hht2"')
    expect(flat).toContain('/codon_start="1"')
    expect(flat).toMatch(/\/translation="MARTKQTARKSTGGKAPRKQLASKAARKSAPPTTGGVKKPHRYRPGTVALREIRRYQKSTELLIRKLPFQRLVREIAQDFKTDLRFQSSAIGALQEAVEAYLVSLFEDTNLCAIHGKRVTIQPKDMQLARRLRGERS\*"/)
    // the two primer sites of the file, one on each strand (the file's location is 0-based, the GenBank text 1-based)
    expect(text).toMatch(/primer_bind\s+498\.\.516/)
    expect(text).toMatch(/primer_bind\s+complement\(1397\.\.1411\)/)
  })

  it('names the map after the file where it has no name of its own, and says what is wrong with a file that is none', async () => {
    expect(((await open('T7-promoter.dna')) as Opened).name).toBeTruthy()
    await expect(parseSequenceFile(new File([new TextEncoder().encode('LOCUS       pUC19   2686 bp')], 'not-snapgene.dna'))).rejects.toThrow('The file is not a SnapGene file.')
  })
})
