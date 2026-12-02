import { describe, expect, it } from 'vitest'
import { DEFAULT_REACTION, NG_PER_FMOL_PER_BP, knownEnzymeStock } from '../cloning/digestionLigationVolumes'
import { digestPart, orientRing, solveRings, type Ring, type SourcePart } from './assemble'
import { GREENGATE_SYSTEM, overhangOrder } from './overhangSystems'
import { reactionOfAssembly } from './reactionOfAssembly'
import { BSAI, OH, dest, entry, filler } from './syntheticParts'

const order = overhangOrder(GREENGATE_SYSTEM)
const ringOf = (parts: SourcePart[]): Ring => {
  const found = solveRings(parts.map((p) => digestPart(p, BSAI)), BSAI)
  expect(found.rings.length).toBeGreaterThan(0)
  return orientRing(found.rings[0], order)
}
const parts = () => [entry('A', OH.A, filler(200, 11), OH.B, 21), entry('B', OH.B, filler(150, 12), OH.C, 22), entry('C', OH.C, filler(180, 13), OH.D, 23), dest('dest', OH.A, OH.D, 5).part]
const nothing = { backboneId: null, concOf: new Map<string, number>() }

describe('the reaction of an assembly', () => {
  it('names the backbone from the ring and asks 25 fmol of it and 50 fmol of every insert, the whole plasmid in the tube', () => {
    const ps = parts()
    const r = reactionOfAssembly(ringOf(ps), order, nothing, DEFAULT_REACTION)
    expect(r.backbone).toEqual({ partId: 'dest', by: 'overhangs' })
    expect(r.calc.rows.map((x) => [x.piece.name, x.fmol])).toEqual([['dest', 25], ['A', 50], ['B', 50], ['C', 50]])
    const bp = new Map(ps.map((p) => [p.id, p.sequence.length]))
    r.calc.rows.forEach((x) => expect(x.ng).toBeCloseTo(x.fmol * bp.get(x.piece.id)! * NG_PER_FMOL_PER_BP, 9))
  })

  it('takes the backbone the user named over the one the ring names, where it is in the ring', () => {
    const r = reactionOfAssembly(ringOf(parts()), order, { ...nothing, backboneId: 'B' }, DEFAULT_REACTION)
    expect(r.backbone).toEqual({ partId: 'B', by: 'chosen' })
    expect(r.calc.rows[0].piece.name).toBe('B')
    expect(r.calc.rows[0].fmol).toBe(25)
  })

  it('ignores a backbone that is not in the ring', () => {
    const r = reactionOfAssembly(ringOf(parts()), order, { ...nothing, backboneId: 'gone' }, DEFAULT_REACTION)
    expect(r.backbone).toEqual({ partId: 'dest', by: 'overhangs' })
  })

  it('divides the mass of a plasmid by the stock the user stated and by 100 ng/uL for every other', () => {
    const ps = parts()
    const r = reactionOfAssembly(ringOf(ps), order, { ...nothing, concOf: new Map([['B', 50]]) }, DEFAULT_REACTION)
    const row = (name: string) => r.calc.rows.find((x) => x.piece.name === name)!
    expect(row('B').ul).toBeCloseTo(row('B').ng / 50, 9)
    expect(row('A').ul).toBeCloseTo(row('A').ng / 100, 9)
  })

  it('calculates the water as what is left of the total volume', () => {
    const r = reactionOfAssembly(ringOf(parts()), order, nothing, DEFAULT_REACTION)
    const mix = r.calc.mix.reduce((s, m) => s + m.ul, 0)
    expect(r.calc.waterUl).toBeCloseTo(10 - mix - r.calc.dnaUl!, 6)
  })
})

describe('the stock of an enzyme', () => {
  it('is known for the two the lab sheet names, under either name of the second, and for no other', () => {
    expect(knownEnzymeStock('BsaI')?.stockUnitsPerUl).toBe(20)
    expect(knownEnzymeStock('PaqCI')?.activator?.ul).toBe(0.125)
    expect(knownEnzymeStock('AarI')?.name).toBe('PaqCI')
    expect(knownEnzymeStock('BsaI-HFv2')?.stockUnitsPerUl).toBe(20)
    expect(knownEnzymeStock('Eco31I')).toBeUndefined()
    expect(knownEnzymeStock('BsmBI')).toBeUndefined()
  })
})
