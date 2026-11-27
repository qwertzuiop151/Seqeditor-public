// Codon optimisation must drop the primers it invalidates — and only those.
import { describe, it, expect } from 'vitest'
import { findInvalidatedPrimers, withoutIds } from './invalidatedPrimers'

const LEN = 1000

const features = {
  cds: { id: 'cds', name: 'my CDS', type: 'CDS', start: 100, end: 400 },
  prom: { id: 'prom', name: 'promoter', type: 'promoter', start: 50, end: 99 },
  // OUR primers are PCR_primer and live in the FEATURES bucket — the trap that let user-made
  // primers slip through a naive `kind !== 'primer'` test before.
  pcrIn: { id: 'pcrIn', name: 'fwd screen', type: 'PCR_primer', start: 150, end: 170 },
  pcrOut: { id: 'pcrOut', name: 'far primer', type: 'PCR_primer', start: 800, end: 820 },
}

const primers = {
  bindIn: { id: 'bindIn', name: 'seq primer', type: 'primer_bind', start: 390, end: 410 }, // straddles the end
  bindOut: { id: 'bindOut', name: 'other primer', type: 'primer_bind', start: 500, end: 520 },
  wrap: { id: 'wrap', name: 'origin primer', type: 'primer_bind', start: 990, end: 9 }, // spans the origin
}

describe('findInvalidatedPrimers', () => {
  it('flags primers overlapping the rewritten stretch, from BOTH buckets', () => {
    const r = findInvalidatedPrimers(features, primers, 100, 400, LEN)
    expect(r.featureIds).toEqual(['pcrIn'])
    expect(r.primerIds).toEqual(['bindIn'])
    expect(r.names.sort()).toEqual(['fwd screen', 'seq primer'])
  })

  it('leaves non-primer features alone even when they cover the range', () => {
    const r = findInvalidatedPrimers(features, primers, 100, 400, LEN)
    expect(r.featureIds).not.toContain('cds')
    expect(r.featureIds).not.toContain('prom')
  })

  it('leaves primers outside the range alone', () => {
    const r = findInvalidatedPrimers(features, primers, 100, 400, LEN)
    expect(r.featureIds).not.toContain('pcrOut')
    expect(r.primerIds).not.toContain('bindOut')
    expect(r.primerIds).not.toContain('wrap')
  })

  it('catches an origin-spanning primer when the edit reaches it', () => {
    const r = findInvalidatedPrimers({}, primers, 0, 20, LEN)
    expect(r.primerIds).toEqual(['wrap'])
  })

  // CHANGED 2026-07-26: this used to assert that `end < start` yields nothing, which encoded the
  // bug — a wrapped range is a valid range, and bailing out meant a substitution
  // across the origin silently kept every primer over the bases it had just rewritten.
  it('treats a WRAPPED substitution range as the valid range it is', () => {
    const r = findInvalidatedPrimers(features, primers, 995, 5, LEN) // 995..999 + 0..5
    expect(r.primerIds).toEqual(['wrap'])
    expect(r.featureIds).toEqual([])
    // A wrapped range that covers nearly the whole construct really does hit nearly everything.
    expect(findInvalidatedPrimers(features, primers, 10, 5, LEN).names.length).toBe(5)
  })

  it('returns nothing for a degenerate sequence length', () => {
    expect(findInvalidatedPrimers(features, primers, 0, 10, 0).names).toEqual([])
  })
})

describe('withoutIds', () => {
  it('drops exactly the listed ids', () => {
    expect(Object.keys(withoutIds(features, ['pcrIn', 'cds'])).sort()).toEqual(['pcrOut', 'prom'])
  })
  it('returns the original bucket when there is nothing to drop', () => {
    expect(withoutIds(features, [])).toBe(features)
  })
})
