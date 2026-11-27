// A joined feature (the exons of a CDS: join(101..181,301..401)) taken along with a part keeps its exons: the part holds them relative to its first base, the finished
// construct and the assembly map write them again at the part's place, and the GenBank text of both says join(...). Whole-app review stage 2, defect [5] of the
// computing core (= cc2-02): the part flattened the feature to one range from its first to its last base, so the product drew and wrote one block over the intron.
import { genbankToJson } from '@teselagen/bio-parsers'
import { describe, expect, it } from 'vitest'
import { genbankTextOfRebuilt } from '../../io/exportSequence'
import { ALL_SITES, randomDna } from './cloningTestSequences'
import { planCloning } from './planCloning'
import { productOfPlan } from './cloningProduct'
import { assemblyMapOfPlan } from './assemblyMap'
import { annotationsInRange, reversedAnnotations } from './partAnnotations'
import { isFailure, type CloningPart, type CloningPlan } from './cloningTypes'

// a 2000 bp source: a CDS of two exons (0-based, inclusive) 100..180 and 300..400 (81 + 101 = 182 bp of coding sequence, an intron of 119 bp between them), and a plain feature behind it
const SOURCE_LENGTH = 2000
const gene = { id: 'f1', name: 'ndhB', type: 'CDS', start: 100, end: 400, strand: 1, locations: [{ start: 100, end: 180 }, { start: 300, end: 400 }], notes: { gene: ['ndhB'] } }
const plain = { id: 'f2', name: 'plain', type: 'misc_feature', start: 420, end: 480, strand: -1, notes: {} }
const data = { features: { f1: gene, f2: plain }, primers: {} }
const inRange = (start: number, end: number) => annotationsInRange(data, { start, end }, SOURCE_LENGTH)
const geneIn = (start: number, end: number) => inRange(start, end).find((a) => a.name.includes('ndhB'))

describe('a part cut from a source that has a joined feature', () => {
  it('holds the exons relative to its first base, with the feature drawn from the first to the last of them', () => {
    const a = geneIn(50, 499)!
    expect(a.locations).toEqual([{ start: 50, end: 130 }, { start: 250, end: 350 }])
    expect([a.start, a.end, a.strand, a.type]).toEqual([50, 350, 1, 'CDS'])
    expect(a.clipped).toBeUndefined() // the whole feature is in the part: nothing is said about a cut
  })

  it('leaves an ordinary feature as it was', () => {
    const p = inRange(50, 499).find((a) => a.name === 'plain')!
    expect([p.start, p.end, p.strand, p.locations]).toEqual([370, 430, -1, undefined])
  })

  it('cut through both exons: each exon keeps the bases that are in the part, and the note counts the bases of the exons, not of the intron', () => {
    const a = geneIn(150, 350)!
    expect(a.locations).toEqual([{ start: 0, end: 30 }, { start: 150, end: 200 }]) // 150..180 and 300..350 of the source
    expect([a.start, a.end, a.clippedStart, a.clippedEnd, a.fullLength]).toEqual([0, 200, true, true, 182])
  })

  it('begins inside the intron: only the second exon is in the part, as an ordinary range, and the original is said to go on to the left', () => {
    const a = geneIn(200, 499)!
    expect(a.locations).toBeUndefined()
    expect([a.start, a.end, a.clippedStart ?? false, a.clippedEnd ?? false, a.fullLength]).toEqual([100, 200, true, false, 182])
  })

  it('lies inside the intron altogether: none of the bases of the feature is in the part, so the part carries nothing of it', () => {
    expect(geneIn(200, 250)).toBeUndefined()
  })

  it('across the origin of a circular source: exons on both sides of the origin', () => {
    // source of 1000 bp, CDS join(900..950, 20..60) read across the origin (exons in the order they lie on the circle)
    const wrapped = { features: { w: { id: 'w', name: 'wrapCds', type: 'CDS', start: 900, end: 60, strand: 1, locations: [{ start: 900, end: 950 }, { start: 20, end: 60 }], notes: {} } }, primers: {} }
    const got = annotationsInRange(wrapped, { start: 880, end: 99 }, 1000)[0]
    // the part begins at 880: base 900 is its 20th, base 20 of the source is its 140th (880 + 140 = 1020 = 20 + 1000)
    expect(got.locations).toEqual([{ start: 20, end: 70 }, { start: 140, end: 180 }])
    expect([got.start, got.end]).toEqual([20, 180])
  })

  it('turns round with the part: the exons mirror, in ascending order again', () => {
    const [flipped] = reversedAnnotations([geneIn(50, 499)!], 450)
    expect(flipped.locations).toEqual([{ start: 99, end: 199 }, { start: 319, end: 399 }])
    expect([flipped.start, flipped.end, flipped.strand]).toEqual([99, 399, -1])
    const [back] = reversedAnnotations([flipped], 450)
    expect(back.locations).toEqual([{ start: 50, end: 130 }, { start: 250, end: 350 }])
  })
})

describe('the finished construct and the assembly map of a plan whose part carries a joined feature', () => {
  const source = randomDna(SOURCE_LENGTH, 5, ALL_SITES)
  const parts: CloningPart[] = [
    { id: 'A', name: 'A', sequence: source.slice(50, 500), template: { sequence: source, circular: true, start: 50 } },
    { id: 'B', name: 'B', sequence: randomDna(600, 6, ALL_SITES) },
    { id: 'C', name: 'C', sequence: randomDna(700, 7, ALL_SITES) },
  ]
  const plan = planCloning(parts, { chemistry: 'gibson' }) as CloningPlan
  const annotated = [{ id: 'A', annotations: inRange(50, 499) }]
  const startOfA = plan.parts.flatMap((s) => s.members ?? []).find((m) => m.name === 'A')!.start

  it('is the situation under test: a plan exists', () => {
    expect(isFailure(plan)).toBe(false)
  })

  it('writes the exons at the part\'s place, as a join, in the product', () => {
    const product = productOfPlan(plan, 'built', [], annotated)
    const features = product.features.filter((f) => f.name === 'ndhB')
    expect(features).toHaveLength(1)
    expect(features[0].locations).toEqual([{ start: startOfA + 50, end: startOfA + 130 }, { start: startOfA + 250, end: startOfA + 350 }])
    // the GenBank text, read back by the app's own parser, has the two exons where the source has them, shifted to the part's place (1-based in the text)
    const text = genbankTextOfRebuilt({ ...product })
    expect(text).toContain(`join(${startOfA + 51}..${startOfA + 131},${startOfA + 251}..${startOfA + 351})`)
    const read = genbankToJson(text)[0].parsedSequence.features.find((f: { name: string }) => f.name === 'ndhB')
    expect(read.locations.map((l: { start: number; end: number }) => [l.start, l.end])).toEqual([[startOfA + 50, startOfA + 130], [startOfA + 250, startOfA + 350]])
  })

  it('writes the exons in the assembly map as well, one bar with two segments on the product of the part', () => {
    const map = assemblyMapOfPlan(plan, 'map', annotated)
    const bars = map.features.filter((f) => f.name === 'ndhB')
    expect(bars).toHaveLength(1)
    const exons = bars[0].locations!
    expect(exons).toHaveLength(2)
    // the exons keep their lengths (81 and 101 bases) and their distance (their first bases lie 200 apart in the source)
    expect(exons.map((l) => l.end - l.start + 1)).toEqual([81, 101])
    expect(exons[1].start - exons[0].start).toBe(200)
    // and they lie on the bases of the source they name: the exons are bases 100 to 180 and 300 to 400 of it (0-based)
    expect(exons.map((l) => map.sequence.slice(l.start, l.end + 1))).toEqual([source.slice(100, 181), source.slice(300, 401)])
    expect(map.features.some((f) => f.locations && f.name !== 'ndhB')).toBe(false)
    expect(genbankTextOfRebuilt({ ...map })).toMatch(/CDS\s+join\(\d+\.\.\d+,\d+\.\.\d+\)/)
  })

  it('a part cut through both exons says how many bases of the exons it holds (82 of 182), not how long the stretch is', () => {
    const cut: CloningPart[] = [{ id: 'A', name: 'A', sequence: source.slice(150, 351), template: { sequence: source, circular: true, start: 150 } }, parts[1], parts[2]]
    const cutPlan = planCloning(cut, { chemistry: 'gibson' })
    expect(isFailure(cutPlan)).toBe(false)
    if (isFailure(cutPlan)) return
    const product = productOfPlan(cutPlan, 'cut', [], [{ id: 'A', annotations: inRange(150, 350) }])
    const f = product.features.find((x) => x.name.includes('ndhB'))!
    expect(f.name).toBe('<ndhB>')
    expect(f.notes.note).toContain('Partial annotation: 82 of 182 bp are in this part; the original continues past both its ends.')
  })

  it('a plain feature is written as it was, with no segments', () => {
    const product = productOfPlan(plan, 'built', [], annotated)
    const p = product.features.find((f) => f.name === 'plain')!
    expect(p.locations).toBeUndefined()
    expect([p.start, p.end]).toEqual([startOfA + 370, startOfA + 430])
  })
})
