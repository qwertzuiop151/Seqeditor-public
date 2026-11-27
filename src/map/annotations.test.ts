import { describe, it, expect } from 'vitest'
import { featureColors as _featureColors } from '@teselagen/sequence-utils'

// sequence-utils types featureColors as `{}`; cast for index access in assertions.
const featureColors = _featureColors as Record<string, string>
import {
  DEFAULT_FEATURE_COLOR,
  applyVisibility,
  isPrimerAnnotation,
  isReverse,
  normalizeAnnotations,
  resolveColor,
  type MapAnnotation,
} from './annotations'

describe('isReverse', () => {
  it('is true for strand -1 or forward false', () => {
    expect(isReverse({ strand: -1 })).toBe(true)
    expect(isReverse({ forward: false })).toBe(true)
    expect(isReverse({ strand: 1 })).toBe(false)
    expect(isReverse({})).toBe(false)
  })
})

describe('applyVisibility — parity with OVE Sequence Map', () => {
  const anns: MapAnnotation[] = [
    { id: 'f1', name: 'synthetic DNA construct', type: 'source', kind: 'feature', start: 0, end: 100, forward: true, color: '#000', wraps: false, directionality: 'uni' as const },
    { id: 'f2', name: 'pUC19', type: 'source', kind: 'feature', start: 10, end: 50, forward: true, color: '#000', wraps: false, directionality: 'uni' as const },
    { id: 'f3', name: 'GFP', type: 'CDS', kind: 'feature', start: 5, end: 40, forward: true, color: '#7FB2E5', wraps: false, directionality: 'uni' as const },
    { id: 'p1', name: 'oJF1', type: 'primer', kind: 'primer', start: 1, end: 20, forward: true, color: '#47B972', wraps: false, directionality: 'uni' as const },
  ]

  it('returns all when visibility is missing/empty', () => {
    expect(applyVisibility(anns)).toHaveLength(4)
    expect(applyVisibility(anns, {})).toHaveLength(4)
  })

  it('hides a feature by id but keeps same-type siblings (synthetic-construct case)', () => {
    const out = applyVisibility(anns, { featureIndividualToHide: { f1: true } })
    expect(out.map((a) => a.id)).toEqual(['f2', 'f3', 'p1'])
  })

  it('hides a whole feature type', () => {
    const out = applyVisibility(anns, { featureTypesToHide: { source: true } })
    expect(out.map((a) => a.id)).toEqual(['f3', 'p1'])
  })

  it('hides a primer individually without touching features', () => {
    const out = applyVisibility(anns, { primerIndividualToHide: { p1: true } })
    expect(out.map((a) => a.id)).toEqual(['f1', 'f2', 'f3'])
  })
})

describe('resolveColor', () => {
  it('honors an explicit/stamped color over any type palette', () => {
    // appearance.ts stamps the strand-based primer + CDS scheme into .color; the
    // map just passes it through — the single source of those colors.
    expect(resolveColor({ color: '#123456', type: 'CDS' })).toBe('#123456')
    expect(resolveColor({ color: '#47B972', type: 'primer_bind', strand: 1 })).toBe('#47B972')
  })
  it('uses OVE feature-type palette when no color is stamped (matches Sequence Map)', () => {
    expect(resolveColor({ type: 'CDS' })).toBe(featureColors['CDS'])
    expect(resolveColor({ type: 'misc_feature' })).toBe(featureColors['misc_feature'])
    expect(resolveColor({ type: 'primer_bind' })).toBe(featureColors['primer_bind'])
  })
  it('falls back to OVE neutral grey for a type not in the palette', () => {
    expect(resolveColor({ type: 'totally_unknown_type' })).toBe(DEFAULT_FEATURE_COLOR)
    expect(resolveColor({})).toBe(DEFAULT_FEATURE_COLOR)
  })
})

describe('normalizeAnnotations', () => {
  it('flattens features and primers from id-keyed objects', () => {
    const sd = {
      features: { a: { id: 'a', name: 'gfp', type: 'CDS', start: 5, end: 50, strand: 1 } },
      primers: { p: { id: 'p', name: 'fwd', start: 0, end: 20, strand: -1 } },
    }
    const anns = normalizeAnnotations(sd)
    expect(anns).toHaveLength(2)
    const feat = anns.find((a) => a.kind === 'feature')!
    expect(feat.name).toBe('gfp')
    expect(feat.forward).toBe(true)
    // no stamped color here → OVE's CDS palette color (same as the Sequence Map)
    expect(feat.color).toBe(featureColors['CDS'])
    const prim = anns.find((a) => a.kind === 'primer')!
    expect(prim.forward).toBe(false)
    // a stamped color passes straight through
    const prim2 = normalizeAnnotations({ primers: { p: { id: 'p', name: 'f', start: 0, end: 5, color: '#E4574C' } } })[0]
    expect(prim2.color).toBe('#E4574C')
  })

  it('flags origin-wrapping annotations', () => {
    const anns = normalizeAnnotations({ features: [{ name: 'ori', start: 90, end: 10 }] })
    expect(anns[0].wraps).toBe(true)
  })

  it('tolerates missing buckets and ids', () => {
    const anns = normalizeAnnotations({ features: [{ name: 'x', start: 1, end: 2 }] })
    expect(anns[0].id).toBe('feature-0')
    expect(normalizeAnnotations(undefined)).toEqual([])
    expect(normalizeAnnotations({})).toEqual([])
  })
})

describe('isPrimerAnnotation', () => {
  it('catches the primers bucket (primer_bind → kind "primer")', () => {
    expect(isPrimerAnnotation({ kind: 'primer', type: 'primer_bind' })).toBe(true)
  })

  it('ALSO catches PCR_primer, which lands in the FEATURES bucket', () => {
    // This is the case that made primers show up in the GC profile's feature track: the primers we
    // write ourselves are PCR_primer and genbankToJson buckets them as features.
    expect(isPrimerAnnotation({ kind: 'feature', type: 'PCR_primer' })).toBe(true)
  })

  it('leaves real features alone', () => {
    expect(isPrimerAnnotation({ kind: 'feature', type: 'CDS' })).toBe(false)
    expect(isPrimerAnnotation({ kind: 'feature', type: 'promoter' })).toBe(false)
    expect(isPrimerAnnotation({})).toBe(false)
  })
})
