// A hybrid (Type IIS + Gibson) plan with an overhang chosen after a part: the planner searches the groupings of the parts for one that keeps it, instead of
// taking the first clean plan and being refused afterwards. Whole-app review stage 2, defect [2] of the computing core: with AAGG chosen after P0 the window said
// "this plan joins that junction by an overlap" although 11 of the 25 usable groupings give a clean plan that keeps AAGG.
import { describe, expect, it } from 'vitest'
import { ALL_SITES, randomDna } from './cloningTestSequences'
import { planCloning } from './planCloning'
import { planHybrid } from './hybridPlan'
import { isFailure, type CloningPart, type CloningPlan } from './cloningTypes'
import { isClean } from './planPreference'

const enzymes = ['BsaI', 'BsmBI', 'BbsI', 'SapI', 'AarI']
const parts: CloningPart[] = [0, 1, 2, 3, 4].map((k) => ({ id: 'p' + k, name: 'P' + k, sequence: randomDna(500 + 40 * k, 61 + k, ALL_SITES) }))

const junctionAfter = (plan: CloningPlan, part: number) => plan.junctions.find((j) => j.afterPart === part)

describe('a hybrid plan with an overhang chosen after a part', () => {
  // the choice a user makes: the overhang a Type IIS plan puts after P0, kept when the method is switched to Type IIS + Gibson
  const typeIIS = planCloning(parts, { chemistry: 'typeIIS', typeIIS: { enzymes } })
  const pin = !isFailure(typeIIS) ? junctionAfter(typeIIS, 0)?.sequence : undefined

  it('is the situation under test: a Type IIS plan gives an overhang after P0, and the hybrid plan without a choice joins P0 and P1 by an overlap', () => {
    expect(pin).toBeTruthy()
    const free = planCloning(parts, { chemistry: 'hybrid', hybrid: { enzymes } })
    expect(isFailure(free)).toBe(false)
    if (isFailure(free)) return
    expect(isClean(free)).toBe(true)
    expect(junctionAfter(free, 0)?.kind).toBe('overlap')
  })

  it('is found: a clean plan that carries the chosen overhang after P0', () => {
    const plan = planCloning(parts, { chemistry: 'hybrid', hybrid: { enzymes, overhangs: { 0: pin! } } })
    expect(isFailure(plan), isFailure(plan) ? plan.reason : '').toBe(false)
    if (isFailure(plan)) return
    expect(isClean(plan)).toBe(true)
    const j = junctionAfter(plan, 0)
    expect([j?.kind, j?.sequence]).toEqual(['overhang', pin])
    expect(plan.verification.circleEqualsTarget).toBe(true)
  })

  it('keeps every overhang chosen at the same time', () => {
    const afterP2 = junctionAfter(typeIIS as CloningPlan, 2)?.sequence
    expect(afterP2).toBeTruthy()
    const plan = planCloning(parts, { chemistry: 'hybrid', hybrid: { enzymes, overhangs: { 0: pin!, 2: afterP2! } } })
    expect(isFailure(plan), isFailure(plan) ? plan.reason : '').toBe(false)
    if (isFailure(plan)) return
    expect([junctionAfter(plan, 0)?.sequence, junctionAfter(plan, 2)?.sequence]).toEqual([pin, afterP2])
    expect([junctionAfter(plan, 0)?.kind, junctionAfter(plan, 2)?.kind]).toEqual(['overhang', 'overhang'])
  })

  it('still says why when no grouping can keep the overhang', () => {
    // CCCC occurs nowhere near any junction of these parts: no window can read it, so no grouping can keep it
    const plan = planCloning(parts, { chemistry: 'hybrid', hybrid: { enzymes, overhangs: { 0: 'CCCC' } } })
    expect(isFailure(plan)).toBe(true)
    if (isFailure(plan)) expect(plan.reason + ' ' + plan.details.join(' ')).toMatch(/CCCC/)
  })

  it('takes no overhang from a plan given explicit arcs: it returns that plan and lets the caller see that the choice is not kept', () => {
    // arcs (P1 + P2 + P3) | (P4 + P0): the junction after P0 lies between two arcs, joined by an overlap
    const plan = planHybrid(parts, { enzymes, groups: [[1, 2, 3], [4, 0]], overhangs: { 0: pin! } })
    expect(isFailure(plan)).toBe(false)
    if (!isFailure(plan)) expect(junctionAfter(plan, 0)?.kind).toBe('overlap')
  })
})
