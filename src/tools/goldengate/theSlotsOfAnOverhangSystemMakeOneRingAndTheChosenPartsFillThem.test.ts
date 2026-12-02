import { describe, expect, it } from 'vitest'
import { revComp } from '../../util/dna'
import { GOLDEN_GATE_SYSTEM, GREENBRAID_SYSTEM, GREENGATE_SYSTEM } from './overhangSystems'
import { ringIsFull, slotRingOf, slotSearchText } from './slotRingModel'
import { OH } from './syntheticParts'

const link = (partId: string, left: string, right: string) => ({ partId, left, right })
const names = (id: string) => `plasmid ${id}`

describe('the slots of an overhang system as a ring', () => {
  it('has one slot between every two neighbouring overhangs and the last runs round to the first', () => {
    const m = slotRingOf(GREENGATE_SYSTEM, [], names)
    expect(m.junctions.map((j) => j.label)).toEqual(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'])
    expect(m.slotCount).toBe(8)
    expect(m.segments).toHaveLength(8)
    expect(m.segments.every((s) => s.kind === 'empty')).toBe(true)
    expect(m.segments.map((s) => [s.from, s.to])).toEqual([[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 7], [7, 0]])
    expect(m.filledSlots).toBe(0)
  })

  it('shows a module in the slot between its two overhangs and the vector over the slots it runs back across', () => {
    const m = slotRingOf(GREENGATE_SYSTEM, [link('a', OH.A, OH.B), link('b', OH.B, OH.C), link('v', OH.G, OH.A)], names)
    expect(m.segments).toEqual([
      { kind: 'part', from: 0, to: 1, partId: 'a', name: 'plasmid a' },
      { kind: 'part', from: 1, to: 2, partId: 'b', name: 'plasmid b' },
      { kind: 'empty', from: 2, to: 3 },
      { kind: 'empty', from: 3, to: 4 },
      { kind: 'empty', from: 4, to: 5 },
      { kind: 'empty', from: 5, to: 6 },
      { kind: 'part', from: 6, to: 0, partId: 'v', name: 'plasmid v' },
    ])
    expect(m.filledSlots).toBe(4)
    expect(ringIsFull(m)).toBe(false)
  })

  it('is full where the modules of level 1 and the vector close the ring', () => {
    const o = [OH.A, OH.B, OH.C, OH.D, OH.E, OH.F, OH.G]
    const modules = o.slice(0, -1).map((l, i) => link(`m${i}`, l, o[i + 1]))
    const m = slotRingOf(GREENGATE_SYSTEM, [...modules, link('v', OH.G, OH.A)], names)
    expect(m.filledSlots).toBe(8)
    expect(ringIsFull(m)).toBe(true)
    expect(m.segments.filter((s) => s.kind === 'empty')).toHaveLength(0)
  })

  it('does not call an overhang a seam where a part runs across it (the vector from G to A runs across H)', () => {
    const only = slotRingOf(GREENGATE_SYSTEM, [link('v', OH.G, OH.A)], names)
    expect(only.junctions.map((j) => j.inside)).toEqual([false, false, false, false, false, false, false, true])
    const o = [OH.A, OH.B, OH.C, OH.D, OH.E, OH.F, OH.G]
    const full = slotRingOf(GREENGATE_SYSTEM, [...o.slice(0, -1).map((l, i) => link(`m${i}`, l, o[i + 1])), link('v', OH.G, OH.A)], names)
    expect(full.junctions.filter((j) => j.inside).map((j) => j.label)).toEqual(['H'])
    expect(slotRingOf(GREENGATE_SYSTEM, [], names).junctions.some((j) => j.inside)).toBe(false)
  })

  it('turns a part that is stored the other way round (its overhangs named by their reverse complements)', () => {
    const m = slotRingOf(GREENGATE_SYSTEM, [link('a', revComp(OH.B), revComp(OH.A))], names)
    expect(m.segments[0]).toEqual({ kind: 'part', from: 0, to: 1, partId: 'a', name: 'plasmid a' })
  })

  it('puts a part that runs past the last overhang at the slots it covers', () => {
    const m = slotRingOf(GREENGATE_SYSTEM, [link('w', OH.H, OH.B)], names)
    expect(m.filledSlots).toBe(2)
    const w = m.segments.find((s) => s.kind === 'part')!
    expect([w.from, w.to]).toEqual([7, 1])
  })

  it('leaves a part out that names an overhang the system does not know, and says so', () => {
    const m = slotRingOf(GREENGATE_SYSTEM, [link('x', 'TTCG', OH.A), link('a', OH.A, OH.B)], names)
    expect(m.unplaced).toEqual([{ partId: 'x', name: 'plasmid x', why: 'unknown overhang' }])
    expect(m.filledSlots).toBe(1)
  })

  it('leaves out the part that claims a slot another part holds, and keeps the first', () => {
    const m = slotRingOf(GREENGATE_SYSTEM, [link('a', OH.A, OH.B), link('a2', OH.A, OH.C)], names)
    expect(m.unplaced).toEqual([{ partId: 'a2', name: 'plasmid a2', why: 'slot taken' }])
    expect(m.segments[0]).toMatchObject({ kind: 'part', partId: 'a' })
  })

  it('names an unnamed overhang by its bases', () => {
    const m = slotRingOf(GOLDEN_GATE_SYSTEM, [], names)
    expect(m.slotCount).toBe(12)
    expect(m.junctions[0].label).toBe('GGAG')
  })

  it('draws the three slots of GreenBraid, A to GB, GB to G and G back to A', () => {
    const m = slotRingOf(GREENBRAID_SYSTEM, [link('u1', 'ACCT', 'GTCA'), link('u2', 'GTCA', 'GTAT'), link('y', 'GTAT', 'ACCT')], names)
    expect(m.junctions.map((j) => j.label)).toEqual(['A', 'GB', 'G'])
    expect(m.filledSlots).toBe(3)
    expect(ringIsFull(m)).toBe(true)
  })

  it('has no segments where the system names fewer than two overhangs', () => {
    expect(slotRingOf(undefined, [], names).segments).toEqual([])
    expect(slotRingOf({ ...GREENGATE_SYSTEM, overhangs: [{ seq: 'ACCT', name: 'A' }] }, [], names).slotCount).toBe(0)
  })
})

describe('what a click on an empty slot puts into the search', () => {
  it('is the overhang the slot begins at, with an arrow behind it: "G>" lists the fragments that START there, not those that end there', () => {
    const m = slotRingOf(GREENGATE_SYSTEM, [link('a', OH.A, OH.B)], names)
    const empty = (from: number) => m.segments.find((s) => s.kind === 'empty' && s.from === from)!
    expect(slotSearchText(m, empty(6))).toBe('G>') // G to H
    expect(slotSearchText(m, empty(2))).toBe('C>') // C to D
  })

  it('takes the bases where the name of the overhang is no word the search can read (a name with a space, or none)', () => {
    const odd = { ...GREENGATE_SYSTEM, overhangs: GREENGATE_SYSTEM.overhangs.map((o, i) => (i === 3 ? { ...o, name: 'second overhang' } : i === 4 ? { seq: o.seq, name: '' } : o)) }
    const m = slotRingOf(odd, [], names)
    expect(slotSearchText(m, m.segments[3])).toBe(`${odd.overhangs[3].seq}>`)
    expect(slotSearchText(m, m.segments[4])).toBe(`${odd.overhangs[4].seq}>`)
  })
})
