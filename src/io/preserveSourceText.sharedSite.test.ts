// Correctness review 11.11.2026: three faults of the source-preserving save, found by reading the saved files with Biopython after "Annotate primers" had written the lab
// lists onto the 181-file corpus (dev/correctness-review/primer-route-*.{mjs,py}).
//   1. A NEW annotation at the type and location of an existing one was not saved; the existing one was written twice (41 primers in 18 files; every oligo name is its own
//      primer annotation since 09.10.2026, also where two bind the same site). The same for an EDITED annotation behind an unchanged one of the same type and location.
//   2. Every rewritten block was followed by an empty line inside the feature table.
//   3. In a file with `BASE COUNT` between the feature table and ORIGIN, added annotations were written behind that line (Biopython: "Sequence line mal-formed").
// The whole route runs here, as a save does: genbankTextOf with the source text and its fingerprints, and the result is parsed again.
import { describe, expect, it } from 'vitest'
import { genbankToJson } from '@teselagen/bio-parsers'
import { genbankTextOf } from './exportSequence'
import { fingerprintsOf } from './preserveSourceText'

const LF = String.fromCharCode(10)
const CRLF = String.fromCharCode(13) + LF

const lines = (baseCount: boolean) => [
  'LOCUS       SHAREDSITE               640 bp    DNA     circular SYN 16-APR-2026',
  'DEFINITION  .',
  'ACCESSION   .',
  'FEATURES             Location/Qualifiers',
  '     CDS             201..300',
  '                     /label=geneA',
  '     PCR_primer      complement(41..60)',
  '                     /note="oJF1402"',
  '     PCR_primer      101..120',
  '                     /label=oDC130',
  ...(baseCount ? ['BASE COUNT          160 a          160 c          160 g          160 t'] : []),
  'ORIGIN',
  ...Array.from({ length: 10 }, (_, i) => `${String(i * 64 + 1).padStart(9)} atgcatgcatgcatgcatgcatgcatgcatgcatgcatgcatgcatgcatgcatgcatgcatgc`),
  '//',
  '',
]
const SOURCE = lines(false).join(CRLF)
const SOURCE_BASE_COUNT = lines(true).join(CRLF)

type Doc = Record<string, unknown> & { features: Record<string, unknown>[]; primers: Record<string, unknown>[] }

async function open(text: string): Promise<Doc> {
  const parsed = (await genbankToJson(text)) as { parsedSequence: Doc }[]
  const sd = parsed[0].parsedSequence
  sd.originalText = text
  sd.originalFingerprints = fingerprintsOf(sd)
  return sd
}
async function names(text: string): Promise<string[]> {
  const parsed = (await genbankToJson(text)) as { parsedSequence: Doc }[]
  const sd = parsed[0].parsedSequence
  return [...(sd.features || []), ...(sd.primers || [])].map((f) => `${f.type}:${f.name}:${f.start}-${f.end}:${f.strand}`).sort()
}
const primer = (name: string, start: number, end: number, strand: 1 | -1) => ({ name, type: 'PCR_primer', start, end, strand, forward: strand === 1, annotationTypePlural: 'primers' })
const featureTable = (text: string) => text.slice(text.indexOf('FEATURES'), text.indexOf('ORIGIN'))

describe('a second annotation at the site of an existing one survives the save', () => {
  it('a primer ADDED where another primer is drawn is written under its own name, and the existing one once', async () => {
    const sd = await open(SOURCE)
    sd.primers = [...(sd.primers || []), primer('oJF1421', 40, 59, -1), primer('oDC046', 100, 119, 1)]
    const saved = genbankTextOf(sd as never)
    const got = await names(saved)
    expect(got.filter((n) => n.includes('oJF1421'))).toHaveLength(1)
    expect(got.filter((n) => n.includes('oDC046'))).toHaveLength(1)
    // the existing ones are still there exactly once (the fault wrote them twice)
    expect(saved.split('oJF1402').length - 1).toBe(1) // its own note, in the block taken from the source
    expect(got.filter((n) => n.includes('oDC130'))).toHaveLength(1)
    expect(got).toHaveLength(5)
  })

  it('an annotation EDITED behind an unchanged one of the same type and location keeps its edit', async () => {
    const first = await open(SOURCE)
    first.primers = [...(first.primers || []), primer('oDC046', 100, 119, 1)]
    const withTwo = genbankTextOf(first as never)
    // reopen the file that now holds two primers at 101..120, rename the SECOND, save again
    const sd = await open(withTwo)
    const all = [...sd.features, ...sd.primers]
    const second = all.find((f) => f.name === 'oDC046')!
    second.name = 'oDC046_renamed'
    const saved = genbankTextOf(sd as never)
    const got = await names(saved)
    expect(got.filter((n) => n.includes('oDC046_renamed'))).toHaveLength(1)
    expect(got.filter((n) => n.includes(':oDC130:'))).toHaveLength(1)
    expect(got.filter((n) => n.includes(':oDC046:'))).toHaveLength(0)
  })

  it('two primers added at ONE new site are both written', async () => {
    const sd = await open(SOURCE)
    sd.primers = [...(sd.primers || []), primer('oJF224', 400, 419, 1), primer('oJF1960', 400, 419, 1)]
    const got = await names(genbankTextOf(sd as never))
    expect(got.filter((n) => n.includes('oJF224'))).toHaveLength(1)
    expect(got.filter((n) => n.includes('oJF1960'))).toHaveLength(1)
  })
})

describe('what a rewritten block leaves in the file', () => {
  it('no empty line in the feature table, and the lines the source had are still its lines', async () => {
    const sd = await open(SOURCE)
    sd.primers = [...(sd.primers || []), primer('oNEW1', 300, 319, 1), primer('oNEW2', 500, 519, -1)]
    const saved = genbankTextOf(sd as never)
    const table = featureTable(saved)
    expect(table.split(CRLF).filter((l) => l.trim() === '')).toEqual(['']) // only the split after the last line
    expect(saved.startsWith(SOURCE.slice(0, SOURCE.indexOf('ORIGIN')))).toBe(true) // header and every source block byte for byte, the new blocks behind them
    expect(saved.endsWith(SOURCE.slice(SOURCE.indexOf('ORIGIN')))).toBe(true)
  })

  it('with BASE COUNT in the file, an added annotation stands in the feature table, before that line', async () => {
    const sd = await open(SOURCE_BASE_COUNT)
    sd.primers = [...(sd.primers || []), primer('oNEW1', 300, 319, 1)]
    const saved = genbankTextOf(sd as never)
    expect(saved.indexOf('oNEW1')).toBeGreaterThan(0)
    expect(saved.indexOf('oNEW1')).toBeLessThan(saved.indexOf('BASE COUNT'))
    expect(saved.indexOf('BASE COUNT')).toBeLessThan(saved.indexOf('ORIGIN'))
    // the line itself and everything behind it are untouched
    expect(saved.endsWith(SOURCE_BASE_COUNT.slice(SOURCE_BASE_COUNT.indexOf('BASE COUNT')))).toBe(true)
  })

  it('an unchanged document with BASE COUNT is still the file, byte for byte (the control)', async () => {
    const sd = await open(SOURCE_BASE_COUNT)
    expect(genbankTextOf(sd as never)).toBe(SOURCE_BASE_COUNT)
  })
})
