// Gibson plans and the oligos of the lab's tables (CloningPart.plainForward / plainReverse, gibsonPlan.ts, planCloning.ts). One primer of a junction carries the overlap, the other is plain; an oligo that is
// exactly the first (or last) bases of a part is its plain primer, and the plan takes it instead of designing one. Found 29.11.2026: two oligos of a lab's list that amplify a stretch exactly were not taken,
// the Gibson plan made two new primers (Type IIS took existing oligos, Gibson never looked at them). The expectations here are made from the parts' own bases (the oligo IS the end of the part, the PCR
// product IS the part), not read from the planner.
import { describe, expect, it } from 'vitest'
import { planCloning } from './planCloning'
import { chooseOverlap, circularPool, planGibson } from './gibsonPlan'
import { DEFAULT_RULES, isFailure, type CloningPart, type CloningPlan } from './cloningTypes'
import { randomDna } from './cloningTestSequences'
import { revComp } from '../../util/dna'

const rich = (len: number, seed: number) => randomDna(len, seed, [], 0.8) // G/C-rich: an overlap of the minimum length is valid at the end of such a part
// two parts whose ends are all G/C-rich, so that at every junction BOTH carriers find an overlap of the shortest length (a tie the planner decides by what the lab has)
const A = rich(40, 51) + randomDna(500, 52) + rich(40, 53)
const B = rich(40, 54) + randomDna(900, 55) + rich(40, 56)
const partA: CloningPart = { id: 'A', name: 'A', sequence: A }
const partB = (extra: Partial<CloningPart> = {}): CloningPart => ({ id: 'B', name: 'B', sequence: B, ...extra })
const fwd = B.slice(0, 30)
const rev = revComp(B.slice(-28))
const gibson = (parts: CloningPart[]): CloningPlan => {
  const plan = planCloning(parts, { chemistry: 'gibson' })
  if (isFailure(plan)) throw new Error(plan.reason + ' | ' + plan.details.join(' | '))
  return plan
}
const existing = (plan: CloningPlan) => plan.primers.filter((p) => p.existing)

describe('the primers of a part whose two ends are plain primers of the lab', () => {
  const plan = gibson([partA, partB({ plainForward: fwd, plainForwardName: 'oB_fwd', plainReverse: rev, plainReverseName: 'oB_rev' })])

  it('are the oligos of the lab under their own names, and the rest of the plan is new primers numbered from one', () => {
    expect(existing(plan).map((p) => [p.name, p.direction, p.sequence, p.tail])).toEqual([
      ['oB_fwd', 'forward', fwd, ''],
      ['oB_rev', 'reverse', rev, ''],
    ])
    expect(plan.primers.filter((p) => !p.existing).map((p) => p.name)).toEqual(['Primer 1', 'Primer 2'])
    expect(plan.stages[0].reactions[0].text).toBe('A: Primer 1 + Primer 2; B: oB_fwd + oB_rev')
  })

  it('make the PCR product that is exactly the part, and the plan is clean: the circle equals the construct', () => {
    expect(plan.verification.circleEqualsTarget).toBe(true)
    expect(plan.verification.problems).toEqual([])
    expect(plan.amplicons.find((a) => a.name === 'B')?.sequence).toBe(B)
  })

  it('cost the plan no longer overlap than the plan without them: the overlaps stay at the shortest length', () => {
    const without = gibson([partA, partB()])
    expect(plan.junctions.map((j) => j.sequence.length)).toEqual(without.junctions.map((j) => j.sequence.length))
    expect(plan.junctions.map((j) => j.sequence.length)).toEqual([20, 20])
  })

  it('make the other junction carry its overlap on the primer of the other part: of two overlaps of one length the plan leaves the oligos of the lab plain', () => {
    // premise: without them the tie goes to the right carrier at both junctions, so the reverse primer of B would carry the overlap of its junction
    const without = gibson([partA, partB()])
    expect(without.junctions.map((j) => j.where)).toEqual([
      expect.stringContaining('carried by the reverse primer of A'),
      expect.stringContaining('carried by the reverse primer of B'),
    ])
    // and both carriers are really valid at the shortest length at the junction B | A (else the tie would not be one)
    const molecule = (id: string, start: number, length: number) => ({ id, name: id, start, length })
    const target = A + B
    const left = molecule('B', A.length, B.length)
    const right = molecule('A', 0, A.length)
    const pool = circularPool(target)
    const wantLeft = chooseOverlap(target, left, right, pool, DEFAULT_RULES, { left: true })
    const wantRight = chooseOverlap(target, left, right, pool, DEFAULT_RULES, { right: true })
    expect(typeof wantLeft === 'string' || typeof wantRight === 'string').toBe(false)
    if (typeof wantLeft !== 'string' && typeof wantRight !== 'string') {
      expect([wantLeft.carrier, wantLeft.length, wantRight.carrier, wantRight.length]).toEqual(['left', 20, 'right', 20])
    }
    expect(plan.junctions.map((j) => j.where)).toEqual([
      expect.stringContaining('carried by the reverse primer of A'),
      expect.stringContaining('carried by the forward primer of A'),
    ])
  })

  it('reuses an existing oligo even when the other side offers a shorter valid overlap (issue #250)', () => {
    // At junction A | B: the right carrier (first bases of B) is G/C-rich -> 20 nt overlap (leaves B's forward primer plain, no existing oligo there);
    // the left carrier (last bases of A) ends in 16 A/T bases -> needs >20 nt to reach 10 G/C, leaving A's reverse primer plain (where an existing oligo sits).
    // Auto must still choose the left carrier so the existing oligo is reused instead of ordering a new primer.
    const atTail = 'AAATTAATTAAATTTA'
    const aMod = rich(40, 81) + randomDna(500, 82) + rich(30, 83) + atTail
    const bMod = rich(40, 84) + randomDna(900, 85) + rich(40, 86)
    const existingARev = revComp(aMod.slice(-28))
    const target = aMod + bMod
    const pool = circularPool(target)
    const molA = { id: 'A', name: 'A', start: 0, length: aMod.length }
    const molB = { id: 'B', name: 'B', start: aMod.length, length: bMod.length }
    // Premise check: without existing oligos, right carrier is strictly shorter (20 nt) than left carrier (>20 nt)
    const noReuse = chooseOverlap(target, molA, molB, pool, DEFAULT_RULES)
    const leftForced = chooseOverlap(target, molA, molB, pool, DEFAULT_RULES, undefined, undefined, 'right')
    expect(typeof noReuse).toBe('object')
    expect(typeof leftForced).toBe('object')
    if (typeof noReuse === 'object' && typeof leftForced === 'object') {
      expect(noReuse.carrier).toBe('right')
      expect(noReuse.length).toBe(20)
      expect(leftForced.carrier).toBe('left')
      expect(leftForced.length).toBeGreaterThan(20)
    }
    // With an existing plain reverse primer on A, Auto must pick the left carrier (overlap on B's forward primer) to reuse it
    const plan = gibson([
      { id: 'A', name: 'A', sequence: aMod, plainReverse: existingARev, plainReverseName: 'oA_rev' },
      { id: 'B', name: 'B', sequence: bMod },
    ])
    expect(existing(plan).map((p) => p.name)).toEqual(['oA_rev'])
    expect(plan.junctions[0].sequence.length).toBeGreaterThan(20)
    expect(plan.verification.circleEqualsTarget).toBe(true)
  })
})

describe('an existing oligo is not taken where its end has to carry an overlap or short parts', () => {
  it('an end whose only possible overlap rides on its own primer designs that primer: the oligo there is left alone, the one at the other end is taken', () => {
    // the last 70 bases of B are A/T-rich: no overlap with 10 G/C ends there, so the overlap of the junction B | A can only ride on the reverse primer of B
    const poor = rich(40, 61) + randomDna(900, 62) + randomDna(70, 63, [], 0.1)
    const parts: CloningPart[] = [partA, { id: 'B', name: 'B', sequence: poor, plainForward: poor.slice(0, 30), plainForwardName: 'oB_fwd', plainReverse: revComp(poor.slice(-28)), plainReverseName: 'oB_rev' }]
    const plan = gibson(parts)
    const reverseOfB = plan.primers.find((p) => p.direction === 'reverse' && p.template === 'B')
    expect(reverseOfB?.existing).toBeUndefined()
    expect(reverseOfB?.tail.length).toBeGreaterThanOrEqual(20)
    expect(existing(plan).map((p) => p.name)).toEqual(['oB_fwd'])
    expect(plan.verification.circleEqualsTarget).toBe(true)
  })

  it('a short part carried on the primer of its neighbour stands between the overlap and the template part, so that end takes no oligo of the lab', () => {
    const linker = rich(30, 64)
    const parts: CloningPart[] = [partA, partB({ carriedRight: [{ id: 'L', name: 'linker', sequence: linker }], plainForward: fwd, plainForwardName: 'oB_fwd', plainReverse: rev, plainReverseName: 'oB_rev' })]
    const plan = planGibson(parts)
    if (isFailure(plan)) throw new Error(plan.reason)
    expect(plan.verification.circleEqualsTarget).toBe(true)
    const reverseOfB = plan.primers.find((p) => p.direction === 'reverse' && p.template.startsWith('B'))
    expect(reverseOfB?.existing).toBeUndefined()
    expect(reverseOfB?.sequence.includes(revComp(linker))).toBe(true)
    expect(plan.primers.some((p) => p.existing && p.name === 'oB_rev')).toBe(false)
  })

  it('the number of a new oligo never repeats the name of an oligo of the lab', () => {
    const plan = gibson([partA, partB({ plainForward: fwd, plainForwardName: 'Primer 1', plainReverse: rev, plainReverseName: 'Primer 2' })])
    expect(plan.primers.map((p) => p.name)).toEqual(['Primer 3', 'Primer 4', 'Primer 1', 'Primer 2'])
  })
})

describe('an oligo of the lab that makes the plan unclean is no reason for a worse plan', () => {
  it('an oligo whose 3′ end also sits inside the part makes a second product: the plan is made again with new primers, and is clean', () => {
    // the 3' 16 bases of the forward oligo occur once more in the part (the oligo table's own test, 18 bases, does not see them), upstream of the reverse primer: a second PCR product
    let body = rich(40, 71) + randomDna(900, 72) + rich(40, 73)
    const oligo = body.slice(0, 30)
    const planted = oligo.slice(14)
    const at = 400
    const different = 'ACGT'.replace(body[13], '')[0]
    body = body.slice(0, at - 1) + different + planted + body.slice(at + planted.length)
    expect(body.length).toBe(980)
    const plan = gibson([partA, { id: 'B', name: 'B', sequence: body, plainForward: oligo, plainForwardName: 'oB_fwd' }])
    expect(plan.verification.problems).toEqual([])
    expect(plan.verification.circleEqualsTarget).toBe(true)
    expect(existing(plan)).toEqual([])
    // the same plan asked of the Gibson planner alone shows what the fallback is for: it takes the oligo and the simulation finds the second product
    const taken = planGibson([partA, { id: 'B', name: 'B', sequence: body, plainForward: oligo, plainForwardName: 'oB_fwd' }])
    if (isFailure(taken)) throw new Error(taken.reason)
    expect(existing(taken).map((p) => p.name)).toEqual(['oB_fwd'])
    expect(taken.verification.problems.some((p) => /PCR products/.test(p))).toBe(true)
  })
})

describe('the Type IIS planner is not changed by the plain primers', () => {
  it('reads fixedForward / fixedReverse as before and never the plain ones', () => {
    const plan = planCloning([partA, partB({ plainForward: fwd, plainForwardName: 'oB_fwd', plainReverse: rev, plainReverseName: 'oB_rev' })], { chemistry: 'typeIIS', typeIIS: { enzymes: ['BsaI', 'BsmBI'] } })
    if (!isFailure(plan)) expect(existing(plan)).toEqual([])
  })
})
