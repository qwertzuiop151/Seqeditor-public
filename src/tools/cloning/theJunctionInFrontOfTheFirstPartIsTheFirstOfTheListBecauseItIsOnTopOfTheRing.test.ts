// The ring starts at the top with the first part, so the junction in front of the first part (the one that closes the circle) is the first thing on the ring and the first of the list of junctions in the
// plan column (03.12.2026: "what is on top in a circle is the beginning, not the end"). The rest follow along the ring.
import { describe, expect, it } from 'vitest'
import { junctionListOrder } from './cloningViewModel'
import { planCloning } from './planCloning'
import { isFailure, type CloningPart } from './cloningTypes'
import { ALL_SITES, randomDna } from './cloningTestSequences'

describe('the order of the list of junctions', () => {
  it('puts the junction in front of the first part first and keeps the others in ring order', () => {
    const junctions = [{ rightPart: 'B' }, { rightPart: 'C' }, { rightPart: 'D' }, { rightPart: 'A' }]
    expect(junctionListOrder(junctions, 'A')).toEqual([3, 0, 1, 2])
  })

  it('leaves the order alone where the junction in front of the first part is already first, or there is none', () => {
    expect(junctionListOrder([{ rightPart: 'A' }, { rightPart: 'B' }], 'A')).toEqual([0, 1])
    expect(junctionListOrder([{ rightPart: 'B' }, { rightPart: 'C' }], 'A')).toEqual([0, 1])
    expect(junctionListOrder([{ rightPart: 'B' }], undefined)).toEqual([0])
  })

  it('on a real plan: the first of the list joins the LAST part to the FIRST one, and every junction is listed once', () => {
    const parts: CloningPart[] = ['P0', 'P1', 'P2', 'P3'].map((name, i) => ({ id: 'p' + i, name, sequence: randomDna(500 + 30 * i, 71 + i, ALL_SITES) }))
    const plan = planCloning(parts, { chemistry: 'typeIIS', typeIIS: { stages: 'single' } })
    if (isFailure(plan)) throw new Error(plan.reason)
    const order = junctionListOrder(plan.junctions, plan.parts[0].name)
    expect([...order].sort()).toEqual(plan.junctions.map((_, i) => i))
    const first = plan.junctions[order[0]]
    expect(first.rightPart).toBe('P0')
    expect(first.leftPart).toBe('P3')
  })
})
