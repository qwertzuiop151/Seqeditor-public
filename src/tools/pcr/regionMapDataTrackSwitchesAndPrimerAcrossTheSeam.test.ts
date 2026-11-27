// The live view of a suggested pair (regionMapData.ts) draws what the user's own map draws and what the pair is made of:
//  - the TRACK switches of the display options hide the features and the construct's own primers here as they do on every map (review finding pcr1-11);
//  - a reverse primer that lies across the seam of a whole-molecule product (the 3' ends have crossed, the view starts at the forward primer) is drawn as two ordinary
//    ranges, as the clipper does for every annotation, not as ONE range with start > end on a linear stretch, which OVE ends at the end of the sequence (finding pcr1-03).
import { describe, expect, it } from 'vitest'
import { findRegionPrimerPairs } from './primersForRegion'
import { buildPairMap } from './regionMapData'
import { applyVisibility, normalizeAnnotations } from '../../map/annotations'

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
const randomDna = (len: number, seed: number): string => {
  const r = mulberry(seed)
  return Array.from({ length: len }, () => 'ACGT'[Math.floor(r() * 4)]).join('')
}
const comp = (s: string) => [...s].reverse().map((c) => ({ A: 'T', C: 'G', G: 'C', T: 'A' })[c as 'A'] ?? 'N').join('')

describe('the track switches of the display options (finding pcr1-11)', () => {
  const T = randomDna(3000, 7)
  const region = { start: 1000, end: 1500 }
  const pair = findRegionPrimerPairs(T, true, [{ name: 'oF', sequence: T.slice(100, 122) }, { name: 'oR', sequence: comp(T.slice(2078, 2100)) }], region, { mode: 'full', maxProduct: 100000 }).pairs[0]
  const features = { f1: { id: 'f1', name: 'inside', type: 'CDS', start: 1200, end: 1300, strand: 1 } }
  const primers = { p1: { id: 'p1', name: 'mapPrimer', type: 'primer_bind', start: 400, end: 421, strand: 1, forward: true } }
  const draw = (visibility: Parameters<typeof buildPairMap>[0]['visibility']) => {
    const m = buildPairMap({ sequence: T, features, primers, visibility, region, pair })
    return { features: m.sequenceData.features.map((a) => a.name), primers: m.sequenceData.primers.map((a) => a.name).filter((n) => n !== 'oF' && n !== 'oR') }
  }
  const userMap = (visibility: Parameters<typeof buildPairMap>[0]['visibility']) => applyVisibility(normalizeAnnotations({ features, primers }), visibility).map((a) => a.name)

  it('with nothing hidden the view draws the feature and the map primer, as the user\'s map does', () => {
    expect(draw({})).toEqual({ features: ['inside'], primers: ['mapPrimer'] })
    expect(userMap({}).sort()).toEqual(['inside', 'mapPrimer'])
  })

  it('draws no more than the user\'s map draws when the Features track, the Primers track or both are off; the pair\'s own primers are always drawn', () => {
    for (const vis of [{ features: false }, { primers: false }, { features: false, primers: false }]) {
      const drawn = draw(vis)
      for (const n of [...drawn.features, ...drawn.primers]) expect(userMap(vis), JSON.stringify(vis)).toContain(n)
      const names = buildPairMap({ sequence: T, features, primers, visibility: vis, region, pair }).sequenceData.primers.map((p) => p.name)
      expect(names).toEqual(expect.arrayContaining(['oF', 'oR']))
    }
    expect(draw({ features: false })).toEqual({ features: [], primers: ['mapPrimer'] })
    expect(draw({ primers: false })).toEqual({ features: ['inside'], primers: [] })
  })

  it('the single hides still work', () => {
    expect(draw({ featureIndividualToHide: { f1: true } }).features).toEqual([])
    expect(draw({ featureTypesToHide: { CDS: true } }).features).toEqual([])
    expect(draw({ primerIndividualToHide: { p1: true } }).primers).toEqual([])
  })
})

describe('a reverse primer across the seam of a whole-molecule product (finding pcr1-03)', () => {
  const T = randomDna(554, 31) // the oDC205 + oDC204 shape: the two 3' ends cross
  const opts = { mode: 'full' as const, maxProduct: 100000 }
  const viewOf = (fwdStart: number, fwdLen: number, revStart: number, revLen: number) => {
    const fwd = { name: 'oF', sequence: T.slice(fwdStart, fwdStart + fwdLen) }
    const rev = { name: 'oR', sequence: comp(T.slice(revStart, revStart + revLen)) }
    const pair = findRegionPrimerPairs(T, true, [fwd, rev], { start: 239, end: 289 }, opts).pairs[0]
    return pair ? buildPairMap({ sequence: T, features: {}, primers: {}, region: { start: 239, end: 289 }, pair }) : null
  }
  /** The bases of the stretch the reverse primer anneals to: the origin of the stretch is the forward primer's first base. */
  const expected = (fwdStart: number, revStart: number, revLen: number) => new Set(Array.from({ length: revLen }, (_, i) => (revStart + i - fwdStart + T.length) % T.length))
  const covered = (m: NonNullable<ReturnType<typeof viewOf>>) => {
    const out = new Set<number>()
    for (const p of m.sequenceData.primers.filter((x) => String(x.id).startsWith('pair-reverse'))) {
      expect(p.start! <= p.end!, `a piece of the reverse primer is one ordinary range: ${p.id} ${p.start}..${p.end}`).toBe(true)
      for (let x = p.start!; x <= p.end!; x++) out.add(x)
    }
    return out
  }

  it('begins 22 bases before the forward primer: the 22 bases before the seam and the 2 after it, as two pieces', () => {
    const m = viewOf(263, 25, 241, 24)!
    expect(m.sequenceData.sequence).toHaveLength(554)
    expect([...covered(m)].sort((a, b) => a - b)).toEqual([...expected(263, 241, 24)].sort((a, b) => a - b))
    expect(m.sequenceData.primers.filter((x) => String(x.id).startsWith('pair-reverse'))).toHaveLength(2)
  })

  it('begins ONE base before the forward primer: the last base of the stretch and the first 23 after the seam', () => {
    const m = viewOf(263, 25, 262, 24)!
    expect([...covered(m)].sort((a, b) => a - b)).toEqual([...expected(263, 262, 24)].sort((a, b) => a - b))
  })

  it('a reverse primer inside the forward primer\'s footprint is one piece over exactly its bases, under its own id', () => {
    const m = viewOf(263, 25, 270, 24)!
    expect([...covered(m)].sort((a, b) => a - b)).toEqual([...expected(263, 270, 24)].sort((a, b) => a - b))
    expect(m.sequenceData.primers.map((p) => p.id)).toEqual(['pair-forward', 'pair-reverse'])
  })
})
