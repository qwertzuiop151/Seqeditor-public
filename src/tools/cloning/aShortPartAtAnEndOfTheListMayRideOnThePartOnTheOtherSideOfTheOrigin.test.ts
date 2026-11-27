// A circle has no first part (whole-app review stage 2, package 6: core [10]). A short part at the start of the list was carried by the part after it only, one at the end by the part before it, so that the same circle
// planned or did not plan depending on which part the list started with: P0 (34 bp) and P1 (39 bp) first can only ride on P2 together (73 bases, limit 70), and written from another part the same circle plans.
// Where list order gives no plan the runs at the two ends of the list are one run round the origin and may ride on the part on the other side too.
import { describe, expect, it } from 'vitest'
import { carriedVariants } from './carryParts'
import { sameCircle } from './cloningMath'
import { planCloning, type Chemistry } from './planCloning'
import { ALL_SITES, randomDna } from './cloningTestSequences'
import { isFailure, type CloningPart } from './cloningTypes'

const P: CloningPart[] = [
  { id: 'P0', name: 'P0', sequence: randomDna(34, 1, ALL_SITES) },
  { id: 'P1', name: 'P1', sequence: randomDna(39, 2, ALL_SITES) },
  { id: 'P2', name: 'P2', sequence: randomDna(446, 3, ALL_SITES) },
  { id: 'P3', name: 'P3', sequence: randomDna(51, 4, ALL_SITES) },
]
const rot = <T,>(a: T[], k: number): T[] => [...a.slice(k), ...a.slice(0, k)]
const circleOf = (list: CloningPart[]) => list.map((p) => p.sequence).join('')

describe('the ways to carry short parts', () => {
  const list = ['c0', 'c1', 'H2', 'H3'].map((id, i): CloningPart => ({ id, name: id, sequence: randomDna(i < 2 ? 30 : 400, 10 + i, ALL_SITES) }))
  const carried = new Set(['c0', 'c1'])

  it('in list order, a run at the start of the list goes to the part after it, nothing else', () => {
    const v = carriedVariants(list, carried)
    expect(Array.isArray(v) ? v.map((x) => x.members) : v).toEqual([[[0, 1, 2], [3]]])
  })

  it('round the origin, every split of it between the part before the run (the last of the list) and the part after it', () => {
    const v = carriedVariants(list, carried, true)
    expect(Array.isArray(v) ? v.map((x) => JSON.stringify(x.members)).sort() : v).toEqual([[[0, 1, 2], [3]], [[1, 2], [3, 0]], [[2], [3, 0, 1]]].map((m) => JSON.stringify(m)).sort())
  })

  it('a carried part at each end of the list is one run round the origin: the part before the one at the end and the part after the one at the start are its hosts', () => {
    // the list is c1, H2, H3, c0: on the circle c0 stands before c1, and the run c0 + c1 lies between H3 and H2
    const wrapped = [{ ...list[1] }, list[2], list[3], { ...list[0] }]
    const v = carriedVariants(wrapped, new Set(['c0', 'c1']), true)
    expect(Array.isArray(v)).toBe(true)
    if (!Array.isArray(v)) return
    // both go to the part after them (H2), one each way (c0 behind H3, c1 in front of H2), both go to the part before them (H3): the molecules are listed from the first part that is not carried
    expect(v.map((x) => JSON.stringify(x.members)).sort()).toEqual([[[3, 0, 1], [2]], [[0, 1], [2, 3]], [[1], [2, 3, 0]]].map((m) => JSON.stringify(m)).sort())
  })
})

describe('the same circle written from each of its parts', () => {
  for (const chemistry of ['gibson', 'typeIIS'] as Chemistry[]) {
    for (const k of [0, 1, 2, 3]) {
      it(`${chemistry}: ${rot(P, k).map((p) => p.name).join(' ')} plans, and the plan is that circle`, () => {
        const list = rot(P, k)
        const plan = planCloning(list, { chemistry })
        expect(isFailure(plan) ? plan.reason : '').toBe('')
        if (isFailure(plan)) return
        expect(plan.verification.circleEqualsTarget).toBe(true)
        expect(plan.verification.problems).toEqual([])
        // the construct is the circle of the list, from whichever base the plan starts
        expect(sameCircle(plan.target, circleOf(list))).toBe(true)
        // every junction says after which part of the USER's list it lies: the part the molecule before it ends with
        const idOf = (i: number) => list[i].id
        for (const j of plan.junctions) {
          const span = plan.parts.find((s) => s.name === j.leftPart)
          expect(span, j.leftPart).toBeDefined()
          const last = span!.members![span!.members!.length - 1]
          expect(idOf(j.afterPart!), `${j.leftPart} | ${j.rightPart}`).toBe(last.id)
        }
        // one junction after every molecule, and no two after the same part
        expect(new Set(plan.junctions.map((j) => j.afterPart)).size).toBe(plan.junctions.length)
      })
    }
  }

  it('a list that plans in its own order is planned as before (the round-the-origin pass is only for the lists that did not plan)', () => {
    const easy = [
      { id: 'a', name: 'a', sequence: randomDna(500, 21, ALL_SITES) },
      { id: 'b', name: 'b', sequence: randomDna(30, 22, ALL_SITES) },
      { id: 'c', name: 'c', sequence: randomDna(600, 23, ALL_SITES) },
      { id: 'd', name: 'd', sequence: randomDna(450, 24, ALL_SITES) },
    ]
    const plan = planCloning(easy, { chemistry: 'gibson' })
    expect(isFailure(plan)).toBe(false)
    if (isFailure(plan)) return
    // the construct starts where the list does
    expect(plan.target).toBe(circleOf(easy))
    expect(plan.parts[0].members?.[0].name).toBe('a')
  })
})

describe('the product of a plan that starts at another part than the list does', () => {
  it('numbers its parts as the list does, and holds the circle of the list with every part at its own place', async () => {
    const { productOfPlan } = await import('./cloningProduct')
    const list = rot(P, 2) // P2 P3 P0 P1
    const plan = planCloning(list, { chemistry: 'gibson' })
    if (isFailure(plan)) throw new Error(plan.reason)
    const product = productOfPlan(plan, 'built', [], list.map((p) => ({ id: p.id })))
    expect(sameCircle(product.sequence, circleOf(list))).toBe(true)
    for (const [i, p] of list.entries()) {
      const bar = product.features.find((f) => f.name === p.name && f.notes.note?.[0]?.startsWith('part '))
      expect(bar?.notes.note?.[0], p.name).toMatch(new RegExp(`^part ${i + 1} of the assembly, ${p.sequence.length} bp`))
      // the bar lies on the part's own bases (the product is circular: a bar may run across its origin)
      const at = bar!.start
      const read = product.sequence.slice(at) + product.sequence.slice(0, at)
      expect(read.startsWith(p.sequence), p.name).toBe(true)
    }
  })
})
