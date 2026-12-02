import { describe, expect, it } from 'vitest'
import { digestPart, orientRing, solveRings, type Ring, type SourceFeature, type SourcePart } from './assemble'
import { GREENGATE_SYSTEM, overhangOrder } from './overhangSystems'
import { backboneOfRing, piecesOfRing } from './reactionPieces'
import { BSAI, OH, dest, entry, filler } from './syntheticParts'

const ringOf = (parts: SourcePart[], order: ReadonlyMap<string, number> = overhangOrder(GREENGATE_SYSTEM)): Ring => {
  const found = solveRings(parts.map((p) => digestPart(p, BSAI)), BSAI)
  expect(found.rings.length).toBeGreaterThan(0)
  return orientRing(found.rings[0], order)
}
const origin = (start: number, end: number): SourceFeature => ({ name: 'ori', type: 'rep_origin', start, end, strand: 1, qualifiers: {} })

const three = () => [entry('A', OH.A, filler(200, 11), OH.B, 21), entry('B', OH.B, filler(150, 12), OH.C, 22), entry('C', OH.C, filler(180, 13), OH.D, 23)]

// Requirement revised 2026-12-02: the backbone is the plasmid whose link carries an origin of replication, and the position (the link that runs back from the last overhang to the first) names it only
// where no link carries an origin or several do. The measurement on the real GreenGate kit showed the position alone naming a module in supermodule N.
describe('the backbone of a ring', () => {
  const withOriginAtTheEnd = (d: ReturnType<typeof dest>) => {
    const n = d.part.sequence.length
    d.part.features = [origin(n - 200, n - 1)]
    return d
  }

  it('is the plasmid whose link carries an origin of replication, however the parts were listed and whatever the system names', () => {
    const d = withOriginAtTheEnd(dest('dest', OH.A, OH.D, 5))
    const parts = [...three(), d.part]
    expect(backboneOfRing(ringOf(parts), overhangOrder(GREENGATE_SYSTEM))).toEqual({ partId: 'dest', by: 'origin' })
    expect(backboneOfRing(ringOf([...parts].reverse()), overhangOrder(GREENGATE_SYSTEM))).toEqual({ partId: 'dest', by: 'origin' })
    const none = new Map<string, number>()
    expect(backboneOfRing(ringOf(parts, none), none)).toEqual({ partId: 'dest', by: 'origin' })
  })

  it('is the vector where a module runs back and the vector runs forward (supermodule N of the GreenGate kit: the vector from G to H, a module from H to A)', () => {
    const order = overhangOrder(GREENGATE_SYSTEM)
    const mods = [entry('A', OH.A, filler(200, 11), OH.B, 21), entry('B', OH.B, filler(150, 12), OH.C, 22), entry('C', OH.C, filler(180, 13), OH.G, 23)]
    // the backbone fragment of a destination plasmid runs from its right overhang to its left one (dest(name, left, right)), so G to H is dest('vector', H, G)
    const vector = withOriginAtTheEnd(dest('vector', OH.H, OH.G, 5))
    const moduleBack = entry('H', OH.H, filler(160, 14), OH.A, 24)
    const ring = ringOf([...mods, vector.part, moduleBack], order)
    // the module H runs back from the last overhang to the first: the position alone would name it
    expect(ring.placements.find((p) => p.part.id === 'H')).toMatchObject({ left: OH.H, right: OH.A })
    expect(backboneOfRing(ring, order)).toEqual({ partId: 'vector', by: 'origin' })
  })

  it('is the link that runs back from the last overhang to the first where no link carries an origin, however the parts were listed', () => {
    const d = dest('dest', OH.A, OH.D, 5)
    const parts = [...three(), d.part]
    expect(backboneOfRing(ringOf(parts), overhangOrder(GREENGATE_SYSTEM))).toEqual({ partId: 'dest', by: 'overhangs' })
    expect(backboneOfRing(ringOf([...parts].reverse()), overhangOrder(GREENGATE_SYSTEM))).toEqual({ partId: 'dest', by: 'overhangs' })
  })

  it('is found where the ring starts at the first overhang and ends with the vector at the last (G to A of a six module assembly)', () => {
    const mods = [OH.A, OH.B, OH.C, OH.D, OH.E, OH.F, OH.G]
    const ins = mods.slice(0, -1).map((l, i) => entry(`m${i}`, l, filler(80 + i, 30 + i), mods[i + 1], 40 + i))
    const ring = ringOf([...ins, dest('dest', OH.A, OH.G, 9).part])
    expect(ring.placements.map((p) => p.part.name)).toEqual(['m0', 'm1', 'm2', 'm3', 'm4', 'm5', 'dest'])
    expect(backboneOfRing(ring, overhangOrder(GREENGATE_SYSTEM))).toEqual({ partId: 'dest', by: 'overhangs' })
  })

  it('is the link that runs back where several links carry an origin and it is one of them', () => {
    const d = withOriginAtTheEnd(dest('dest', OH.A, OH.D, 5))
    // an entry plasmid is a left arm of 300 bases, the site, the pad up to the cut, the overhang and the insert: an origin laid 20 bases into the insert makes a second link with an origin
    const a = entry('A', OH.A, filler(200, 11), OH.B, 21)
    const inInsert = 300 + BSAI.topSnipOffset + OH.A.length + 20
    a.features = [origin(inInsert, inInsert + 100)]
    expect(backboneOfRing(ringOf([a, ...three().slice(1), d.part]), overhangOrder(GREENGATE_SYSTEM))).toEqual({ partId: 'dest', by: 'overhangs' })
  })

  it('is nobody where several links carry an origin and the one that runs back is not among them', () => {
    const d = dest('dest', OH.A, OH.D, 5)
    const a = entry('A', OH.A, filler(200, 11), OH.B, 21)
    const b = entry('B', OH.B, filler(150, 12), OH.C, 22)
    const inInsert = 300 + BSAI.topSnipOffset + OH.A.length + 20
    a.features = [origin(inInsert, inInsert + 100)]
    b.features = [origin(inInsert - 5, inInsert + 90)]
    expect(backboneOfRing(ringOf([a, b, three()[2], d.part]), overhangOrder(GREENGATE_SYSTEM))).toBeNull()
  })

  it('is nobody where the system names no overhangs and no link carries an origin', () => {
    const none = new Map<string, number>()
    expect(backboneOfRing(ringOf([...three(), dest('dest', OH.A, OH.D, 5).part], none), none)).toBeNull()
  })

  it('is not named by a feature that is no origin of replication', () => {
    const none = new Map<string, number>()
    const d = dest('dest', OH.A, OH.D, 5)
    d.part.features = [{ ...origin(d.part.sequence.length - 200, d.part.sequence.length - 1), type: 'CDS', name: 'resistance' }]
    expect(backboneOfRing(ringOf([...three(), d.part], none), none)).toBeNull()
  })

  it('is nobody where two links carry an origin and the system names no overhangs', () => {
    const none = new Map<string, number>()
    const d = withOriginAtTheEnd(dest('dest', OH.A, OH.D, 5))
    const a = entry('A', OH.A, filler(200, 11), OH.B, 21)
    const inInsert = 300 + BSAI.topSnipOffset + OH.A.length + 20
    a.features = [origin(inInsert, inInsert + 100)]
    expect(backboneOfRing(ringOf([a, ...three().slice(1), d.part], none), none)).toBeNull()
  })

  it('does not count an origin that lies in the part of a plasmid the enzyme cuts away', () => {
    const none = new Map<string, number>()
    const d = withOriginAtTheEnd(dest('dest', OH.A, OH.D, 5))
    // 250 to 280 lies in the left arm of the entry plasmid, which carries both sites and does not enter the product
    const a = entry('A', OH.A, filler(200, 11), OH.B, 21, BSAI, [origin(250, 280)])
    expect(backboneOfRing(ringOf([a, ...three().slice(1), d.part], none), none)).toEqual({ partId: 'dest', by: 'origin' })
  })

  it('takes the strand that enters the product: a base only the bottom strand of the fragment holds counts where the part lies reversed and not where it lies forward', () => {
    const none = new Map<string, number>()
    const d = dest('dest', OH.A, OH.D, 5)
    const ring = ringOf([...three(), d.part], none)
    const link = ring.placements.find((p) => p.part.id === 'dest')!
    // the last base of the bottom strand lies the length of the overhang beyond the last base of the top strand
    const n = d.part.sequence.length
    const bottomOnly = (link.fragment.botStart + link.fragment.botLen - 1) % n
    expect((link.fragment.topStart + link.fragment.topLen - 1) % n).not.toBe(bottomOnly)
    d.part.features = [origin(bottomOnly, bottomOnly)]
    const as = (flipped: boolean): Ring => ({ ...ring, placements: ring.placements.map((p) => (p === link ? { ...p, flipped } : p)) })
    expect(backboneOfRing(as(false), none)).toBeNull()
    expect(backboneOfRing(as(true), none)).toEqual({ partId: 'dest', by: 'origin' })
  })
})

describe('the pieces of a ring', () => {
  it('lists the backbone first and the others in ring order, each with the length of the whole plasmid', () => {
    const parts = [...three(), dest('dest', OH.A, OH.D, 5).part]
    const ring = ringOf(parts)
    const pieces = piecesOfRing(ring, 'dest')
    expect(pieces.map((p) => [p.name, p.role])).toEqual([['dest', 'backbone'], ['A', 'insert'], ['B', 'insert'], ['C', 'insert']])
    const bp = new Map(parts.map((p) => [p.id, p.sequence.length]))
    expect(pieces.map((p) => p.bp)).toEqual(pieces.map((p) => bp.get(p.id)))
    expect(pieces[1].bp).toBeGreaterThan(ring.placements.find((p) => p.part.id === 'A')!.fragment.length)
  })

  it('takes a concentration the user has stated and 100 ng/uL for every other', () => {
    const ring = ringOf([...three(), dest('dest', OH.A, OH.D, 5).part])
    const pieces = piecesOfRing(ring, 'dest', new Map([['B', 37.5]]))
    expect(pieces.map((p) => [p.name, p.concNgPerUl])).toEqual([['dest', 100], ['A', 100], ['B', 37.5], ['C', 100]])
  })

  it('gives every piece the role of an insert while no backbone is chosen', () => {
    const ring = ringOf([...three(), dest('dest', OH.A, OH.D, 5).part])
    expect(piecesOfRing(ring, null).map((p) => p.role)).toEqual(['insert', 'insert', 'insert', 'insert'])
  })
})
