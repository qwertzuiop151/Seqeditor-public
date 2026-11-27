// The data of the live map of one primer pair: the stretch from the first primer to the second, the user's own annotations in it, the pair's primers, the region.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { revComp } from '../../util/dna'
import { findRegionPrimerPairs, flanksOf, productExtent } from './primersForRegion'
import { buildPairMap } from './regionMapData'
import { APPEARANCE_PALETTE } from '../../editor/appearance'

function mulberry(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const dna = (len: number, seed: number): string => {
  const r = mulberry(seed)
  return Array.from({ length: len }, () => 'ACGT'[Math.floor(r() * 4)]).join('')
}
const opts = { mode: 'full' as const, maxProduct: 100000 }

describe('the stretch from the first primer to the second', () => {
  const T = dna(3000, 7)
  const fwd = { name: 'oF', sequence: T.slice(100, 122) }
  const rev = { name: 'oR', sequence: revComp(T.slice(2078, 2100)) }
  const region = { start: 1000, end: 1500 }
  const pair = findRegionPrimerPairs(T, true, [fwd, rev], region, opts).pairs[0]
  const source = {
    sequence: T,
    region,
    pair,
    features: { f1: { id: 'f1', name: 'inside', type: 'CDS', start: 1200, end: 1300, strand: 1 }, f2: { id: 'f2', name: 'outside', type: 'CDS', start: 2500, end: 2600, strand: 1 } },
    primers: {},
  }

  it('says how far the product reaches beyond the region, from the template', () => {
    expect(productExtent(pair.fwdHit, pair.revHit, 3000)).toBe(2000)
    expect(flanksOf(pair.fwdHit, pair.revHit, region, 3000)).toEqual({ before: 900, after: 599 })
    const m = buildPairMap(source)
    expect(m.before).toBe(900)
    expect(m.after).toBe(599)
  })

  it('shows EXACTLY the product: from the first base of the first primer to the last base of the second, nothing beyond', () => {
    const m = buildPairMap(source)
    expect(m.sequenceData.sequence).toHaveLength(2000)
    expect(m.sequenceData.sequence).toBe(T.slice(100, 2100))
    expect(m.sequenceData.circular).toBe(false)
  })

  it('shows exactly the product across the origin too, in the construct\'s own order', () => {
    const T2 = dna(1000, 17)
    const f = { name: 'oF', sequence: T2.slice(900, 922) }
    const r = { name: 'oR', sequence: revComp(T2.slice(100, 122)) }
    const reg = { start: 950, end: 49 }
    const pr = findRegionPrimerPairs(T2, true, [f, r], reg, opts).pairs[0]
    const m = buildPairMap({ sequence: T2, features: {}, primers: {}, region: reg, pair: pr })
    expect(m.sequenceData.sequence).toBe(T2.slice(900) + T2.slice(0, 122)) // 900..999 then 0..121: 222 bases
    expect(m.region).toEqual({ start: 50, end: 149 }) // 950 .. 49 across the origin, in the coordinates of the stretch
  })

  it('puts the region where it is, as the selection of the stretch', () => {
    const m = buildPairMap(source)
    expect(m.region).toEqual({ start: 900, end: 1400 }) // 1000 - 100 ... 1500 - 100
    expect(m.sequenceData.sequence.slice(m.region.start, m.region.end + 1)).toBe(T.slice(1000, 1501))
  })

  it('draws the two primers of the pair over the bases they anneal with, in the app\'s green and red', () => {
    const m = buildPairMap(source)
    const f = m.sequenceData.primers.find((p) => p.id === 'pair-forward')!
    const r = m.sequenceData.primers.find((p) => p.id === 'pair-reverse')!
    expect([f.start, f.end, f.strand, f.color]).toEqual([0, 21, 1, APPEARANCE_PALETTE.primerForward]) // the stretch begins with the first primer
    expect([r.start, r.end, r.strand, r.color]).toEqual([1978, 1999, -1, APPEARANCE_PALETTE.primerReverse]) // and ends with the last base of the second
    expect(f.name).toBe('oF')
    expect(m.sequenceData.sequence.slice(f.start, f.end! + 1)).toBe(fwd.sequence)
    expect(revComp(m.sequenceData.sequence.slice(r.start, r.end! + 1))).toBe(rev.sequence)
  })

  it('carries the construct\'s annotations that lie in the stretch, moved to its coordinates, and none that lie outside', () => {
    const m = buildPairMap(source)
    const inside = m.sequenceData.features.find((a) => a.name === 'inside')!
    expect([inside.start, inside.end]).toEqual([1100, 1200])
    expect(m.sequenceData.features.some((a) => a.name === 'outside')).toBe(false)
  })

  it('clips an annotation that crosses the edge of the stretch, as an embedded view does', () => {
    // a feature that starts before the first primer (position 100) and ends inside the product is drawn from the edge on
    const m = buildPairMap({ ...source, features: { f3: { id: 'f3', name: 'edge', type: 'CDS', start: 50, end: 150, strand: 1 } } })
    const edge = m.sequenceData.features.find((a) => a.name === 'edge')!
    expect([edge.start, edge.end]).toEqual([0, 50])
  })

  it('leaves out what the user\'s own map hides', () => {
    const m = buildPairMap({ ...source, visibility: { featureIndividualToHide: { f1: true } } })
    expect(m.sequenceData.features.some((a) => a.name === 'inside')).toBe(false)
    const byType = buildPairMap({ ...source, visibility: { featureTypesToHide: { CDS: true } } })
    expect(byType.sequenceData.features).toHaveLength(0)
  })

  it('does not draw a primer of the user\'s map twice when it is one of the pair', () => {
    const same = { id: 'p1', name: 'oF on the map', type: 'primer_bind', start: 100, end: 121, strand: 1, forward: true }
    const other = { id: 'p2', name: 'another', type: 'primer_bind', start: 400, end: 421, strand: 1, forward: true }
    const m = buildPairMap({ ...source, primers: { p1: same, p2: other } })
    expect(m.sequenceData.primers.map((p) => p.name).sort()).toEqual(['another', 'oF', 'oR'])
  })
})

// A JOINED feature (the exons of join(...), `locations`) in the stretch (review finding pcr1-02): its start and end were moved into the coordinates of the stretch but its segments
// were left in construct coordinates, so OVE found them outside the stretch ("N annotations lay outside the sequence and were moved into it"), once for every pair chosen, and drew
// every segment on the last base. The segments are clipped like the feature itself now (clipBucket, the function every embedded view uses).
describe('a joined feature in the stretch', () => {
  const T = dna(3000, 7)
  const fwd = { name: 'oF', sequence: T.slice(100, 122) }
  const rev = { name: 'oR', sequence: revComp(T.slice(2078, 2100)) }
  const region = { start: 1000, end: 1500 }
  const pair = findRegionPrimerPairs(T, true, [fwd, rev], region, opts).pairs[0] // the stretch is 100..2099
  const gene = { id: 'g1', name: 'gene', type: 'CDS', start: 1200, end: 1700, strand: 1, locations: [{ start: 1200, end: 1299 }, { start: 1600, end: 1700 }] }
  const build = (features: Record<string, unknown>) => buildPairMap({ sequence: T, features, primers: {}, region, pair })

  // OVE's own test for "this annotation lies outside the sequence", taken out of the fork's bundle and run, as src/ove/oveAuditFindingsF2toF5.test.ts does
  const ove = readFileSync(resolve(__dirname, '../../../vendor/ove/index.es.js'), 'utf8')
  const fnStart = ove.indexOf('function seqEditorAnnotationsOutOfRange(')
  const outOfRange = new Function(ove.slice(fnStart, ove.indexOf('\n}\n', fnStart) + 2) + '; return seqEditorAnnotationsOutOfRange;')() as (
    data: unknown,
    size: number,
  ) => string[]

  it('has its segments in the coordinates of the stretch, like its start and end', () => {
    const f = build({ g1: gene }).sequenceData.features.find((a) => a.name === 'gene')!
    // the stretch begins at 100: 1200..1299 -> 1100..1199 and 1600..1700 -> 1500..1600
    expect([f.start, f.end]).toEqual([1100, 1600])
    expect(f.locations).toEqual([{ start: 1100, end: 1199 }, { start: 1500, end: 1600 }])
  })

  it('is not outside the stretch for OVE (no "annotations lay outside the sequence" for the pair)', () => {
    const m = build({ g1: gene, g2: { id: 'g2', name: 'plain', type: 'CDS', start: 1800, end: 1900, strand: 1 } })
    expect(outOfRange(m.sequenceData, m.sequenceData.sequence.length)).toEqual([])
  })

  it('carries only the segments that lie in the stretch, and runs from the first of them to the last', () => {
    // the first exon lies before the stretch (100..2099), the second inside it
    const partly = { ...gene, id: 'g3', name: 'partly', start: 50, end: 1700, locations: [{ start: 50, end: 60 }, { start: 150, end: 200 }, { start: 1600, end: 1700 }] }
    const f = build({ g3: partly }).sequenceData.features.find((a) => a.name === 'partly')!
    expect(f.locations).toEqual([{ start: 50, end: 100 }, { start: 1500, end: 1600 }])
    expect([f.start, f.end]).toEqual([50, 1600])
  })

  it('leaves a feature that is not joined exactly as the plain copy of start and end gave it', () => {
    const f = build({ g4: { id: 'g4', name: 'plain', type: 'CDS', start: 1200, end: 1300, strand: 1 } }).sequenceData.features.find((a) => a.name === 'plain')!
    expect([f.start, f.end, f.locations]).toEqual([1100, 1200, undefined])
  })
})

describe('a linear construct and a product as long as the molecule', () => {
  it('shows exactly the product on a linear construct too', () => {
    const T = dna(1000, 21)
    const fwd = { name: 'oF', sequence: T.slice(5, 27) }
    const rev = { name: 'oR', sequence: revComp(T.slice(900, 922)) }
    const pair = findRegionPrimerPairs(T, false, [fwd, rev], { start: 300, end: 400 }, opts).pairs[0]
    const m = buildPairMap({ sequence: T, features: {}, primers: {}, region: { start: 300, end: 400 }, pair })
    expect(m.sequenceData.sequence.slice(0, 22)).toBe(T.slice(5, 27)) // begins with the first primer
    expect(m.sequenceData.sequence).toHaveLength(917) // 5 .. 921
    expect(m.region).toEqual({ start: 295, end: 395 })
    expect(m.before).toBe(295)
    expect(m.after).toBe(521)
  })

  it('shows the whole molecule, starting at the first primer, when the 3\' ends have crossed', () => {
    const T = dna(554, 31)
    // a forward piece and a reverse piece whose 3' ends crossed (the oDC205 + oDC204 case of the PCR check): the product is longer than the molecule
    const fwd = { name: 'oF', sequence: T.slice(263, 288) }
    const rev = { name: 'oR', sequence: revComp(T.slice(241, 265)) }
    const pair = findRegionPrimerPairs(T, true, [fwd, rev], { start: 239, end: 289 }, opts).pairs[0]
    const m = buildPairMap({ sequence: T, features: {}, primers: {}, region: { start: 239, end: 289 }, pair })
    expect(m.sequenceData.sequence).toHaveLength(554)
    expect(m.sequenceData.sequence.slice(0, 25)).toBe(fwd.sequence) // starts at the forward primer
  })
})
