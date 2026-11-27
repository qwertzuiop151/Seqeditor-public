// Two primers whose annealing parts overlap on the template make the SHORT overlap product (the forward primer, then what the reverse primer adds beyond it),
// on a circular template as on a linear one. Whole-app review stage 2, defect [1] of the computing core: on a circle pcrProducts returned only the product the long
// way round the circle, so a part cut from a circular source (the normal case) was refused for a primer pair that a linear template accepts.
import { describe, expect, it } from 'vitest'
import { revComp } from '../../util/dna'
import { ALL_SITES, randomDna } from './cloningTestSequences'
import { intendedProduct, pcrProducts } from './pcrSim'
import { planCloning } from './planCloning'
import { isFailure, type CloningPart } from './cloningTypes'
import { isClean } from './planPreference'

describe('a primer pair whose footprints overlap, on a circular template', () => {
  const t = randomDna(300, 5, ALL_SITES)
  // both primers cover t[111..139]: the forward one reads t[100..140), the reverse one t[111..152) from the other strand; each has a 10 nt tail
  const forwardAnnealing = t.slice(100, 140)
  const reverseAnnealing = revComp(t.slice(111, 152))
  const forward = 'GGGGGGGGGG' + forwardAnnealing
  const reverse = 'CCCCCCCCCC' + reverseAnnealing
  // read off the template alone: forward tail, template from the forward 5' end of the footprint to the reverse one, the reverse tail as it stands on the top strand
  const expected = 'GGGGGGGGGG' + t.slice(100, 152) + 'GGGGGGGGGG'

  it('makes the short overlap product on the line (control: the case that always worked)', () => {
    const products = pcrProducts(t, false, forward, reverse)
    expect(products.map((p) => p.sequence)).toEqual([expected])
  })

  it('makes the same single product on the circle, not the one the long way round (372 bp)', () => {
    const products = pcrProducts(t, true, forward, reverse)
    expect(products.map((p) => p.sequence)).toEqual([expected])
  })

  it('is the product the planners take as the designed one', () => {
    const products = pcrProducts(t, true, forward, reverse)
    expect(intendedProduct(products, t, true, forwardAnnealing, reverseAnnealing)?.sequence).toBe(expected)
  })

  it('makes it wherever the origin of the circle lies, also when the footprints cross it', () => {
    for (const turn of [0, 50, 105, 120, 135, 200, 299]) {
      const rotated = t.slice(turn) + t.slice(0, turn)
      expect(pcrProducts(rotated, true, forward, reverse).map((p) => p.sequence), `origin moved by ${turn}`).toEqual([expected])
    }
  })

  it('leaves a pair whose footprints do not overlap alone: one product, the same on the circle and on the line', () => {
    const f = t.slice(100, 140)
    const r = revComp(t.slice(150, 190))
    const want = t.slice(100, 190)
    expect(pcrProducts(t, false, f, r).map((p) => p.sequence)).toEqual([want])
    expect(pcrProducts(t, true, f, r).map((p) => p.sequence)).toEqual([want])
  })

  it('still makes the long way round where the reverse site lies far behind the forward one on the circle', () => {
    // reverse site upstream of the forward one by more than a primer length: the only product is the one that runs round the circle
    const f = t.slice(200, 230)
    const r = revComp(t.slice(20, 60))
    const way = t.slice(200, 300) + t.slice(0, 60)
    expect(pcrProducts(t, true, f, r).map((p) => p.sequence)).toEqual([way])
    expect(pcrProducts(t, false, f, r)).toEqual([])
  })
})

/** Parts cut from sources: a short AT-rich part needs annealing parts so long that the two primers of its PCR overlap on it. */
function partsOfShortAtRichPart(kind: 'none' | 'linear' | 'circular'): CloningPart[] {
  const make = (id: string, len: number, sourceLength: number, seed: number, gc: number, withSource: boolean): CloningPart => {
    const source = randomDna(sourceLength, seed, ALL_SITES, gc)
    const start = 100 + (seed % 300)
    return { id, name: id.toUpperCase(), sequence: source.slice(start, start + len), template: withSource && kind !== 'none' ? { sequence: source, circular: kind === 'circular', start } : undefined }
  }
  return [make('p0', 700, 3000, 11, 0.5, false), make('p1', 78, 2500, 12, 0.28, true), make('p2', 650, 3000, 13, 0.5, false)]
}

describe('a Gibson plan with a short part whose two primers overlap on it', () => {
  const planOf = (kind: 'none' | 'linear' | 'circular') => planCloning(partsOfShortAtRichPart(kind), { chemistry: 'gibson', gibson: {} })

  it('is the situation under test: the annealing parts of the two primers of P1 together are longer than P1', () => {
    const plan = planOf('none')
    expect(isFailure(plan)).toBe(false)
    if (isFailure(plan)) return
    const forward = plan.primers.find((p) => p.template === 'P1' && p.direction === 'forward')!
    const reverse = plan.primers.find((p) => p.template === 'P1' && p.direction === 'reverse')!
    expect(forward.annealing.length + reverse.annealing.length).toBeGreaterThan(78)
  })

  it('is clean with no source, with the source as a linear template and with the source as a circular template', () => {
    for (const kind of ['none', 'linear', 'circular'] as const) {
      const plan = planOf(kind)
      expect(isFailure(plan), `${kind}: ${isFailure(plan) ? plan.reason + ' ' + plan.details.join(' | ') : ''}`).toBe(false)
      if (!isFailure(plan)) {
        expect(plan.verification.circleEqualsTarget, kind).toBe(true)
        expect(isClean(plan), `${kind}: ${plan.verification.problems.join('; ')}`).toBe(true)
      }
    }
  })
})

describe('a one-pot plan with a 50 bp part whose primers overlap on it', () => {
  // P2 and P3 (33 and 27 bp) ride on the primers of P4 (50 bp, AT-rich): the annealing parts of P4's pair together are longer than P4
  const partsOf = (kind: 'none' | 'linear' | 'circular'): CloningPart[] => {
    const make = (id: string, len: number, sourceLength: number, seed: number, gc: number, withSource: boolean): CloningPart => {
      const source = randomDna(sourceLength, seed, ALL_SITES, gc)
      const start = 100 + (seed % 300)
      return { id, name: id.toUpperCase(), sequence: source.slice(start, start + len), template: withSource && kind !== 'none' ? { sequence: source, circular: kind === 'circular', start } : undefined }
    }
    return [make('p0', 359, 2000, 11, 0.5, false), make('p1', 479, 2000, 12, 0.5, false), make('p2', 33, 1500, 13, 0.5, false), make('p3', 27, 1500, 14, 0.5, false), make('p4', 50, 1914, 15, 0.28, true)]
  }
  const planOf = (kind: 'none' | 'linear' | 'circular') => planCloning(partsOf(kind), { chemistry: 'typeIIS', typeIIS: { stages: 'one-pot', enzymes: ['BsaI', 'BsmBI', 'SapI'], candidates: false } })

  it('is clean whatever the source of P4 is', () => {
    for (const kind of ['none', 'linear', 'circular'] as const) {
      const plan = planOf(kind)
      expect(isFailure(plan), `${kind}: ${isFailure(plan) ? plan.reason + ' ' + plan.details.join(' | ') : ''}`).toBe(false)
      if (!isFailure(plan)) expect(isClean(plan), `${kind}: ${plan.verification.problems.join('; ')}`).toBe(true)
    }
  })
})
