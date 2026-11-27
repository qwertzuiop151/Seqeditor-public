// What a user (or a script) chooses is read as it is meant, and a refusal names the variant that could have kept the choice (whole-app review stage 2, package 6:
// core [3], [4], [11] and cc1b-01).
//   cc1b-01  an overhang chosen in lower or mixed case ("tacc") was searched for as written and refused with "tacc does not occur within 8 nt of the junction"
//            although TACC lies there: the bases of a sequence do not depend on their case.
//   [4]      a one-pot junction pinned to an enzyme by ANOTHER NAME OF THE SAME CUT (SapI for the LguI tube) was planned by planTypeIIS and then refused by planCloning, which
//            compared the names.
//   [3]      with a short part carried in a neighbour's primer, the failure of the first way to carry it (the chosen overhang lies inside the carried part) hid the failure
//            of the way that keeps the choice ("AAAA does not occur within 8 nt").
//   [11]     explicit groups are indices into the user's list; the planners read the list with carried parts folded into their hosts, so a carried part made planCloning throw.
import { describe, expect, it } from 'vitest'
import { planCloning } from './planCloning'
import { ALL_SITES, randomDna } from './cloningTestSequences'
import { isFailure, type CloningPart, type CloningPlan } from './cloningTypes'

const part = (id: string, len: number, seed: number): CloningPart => ({ id, name: id, sequence: randomDna(len, seed, ALL_SITES) })

describe('a chosen overhang is a sequence: its case does not matter', () => {
  const parts = [part('A', 600, 1), part('B', 550, 2), part('C', 500, 3)]
  const free = planCloning(parts, { chemistry: 'typeIIS', typeIIS: { stages: 'single' } })
  if (isFailure(free)) throw new Error('set-up: no plan without a pin')
  const after = free.junctions.find((j) => j.afterPart === 0)!.sequence

  for (const [label, written] of [['upper case', after], ['lower case', after.toLowerCase()], ['mixed case', after[0] + after.slice(1).toLowerCase()]] as const) {
    it(`${label}: the plan keeps it (written as ${written})`, () => {
      const r = planCloning(parts, { chemistry: 'typeIIS', typeIIS: { stages: 'single', overhangs: { 0: written } } })
      expect(isFailure(r) ? r.reason + ' | ' + r.details.join(' | ') : '').toBe('')
      if (!isFailure(r)) expect(r.junctions.find((j) => j.afterPart === 0)!.sequence).toBe(after)
    })
  }
})

describe('a one-pot junction pinned to an enzyme by another name of the same cut', () => {
  const parts = [part('A', 700, 41), part('B', 650, 42), part('C', 600, 43)]
  const onePot = (enzymes: string[], pin: string) => ({ chemistry: 'typeIIS' as const, typeIIS: { stages: 'one-pot' as const, enzymes, candidates: false, junctionEnzymes: { 0: pin } } })

  for (const [enzymes, pin] of [
    [['BsaI', 'SapI', 'LguI'], 'SapI'],
    [['BsaI', 'SapI'], 'LguI'],
    [['BsaI', 'BsmBI'], 'Esp3I'],
  ] as const) {
    it(`enzymes ${enzymes.join(', ')}, pin ${pin}: the plan the layer below makes is not refused`, () => {
      const r = planCloning(parts, onePot([...enzymes], pin))
      expect(isFailure(r) ? r.reason : '').toBe('')
      if (isFailure(r)) return
      expect(r.verification.circleEqualsTarget).toBe(true)
      expect(r.verification.problems).toEqual([])
    })
  }

  it('an enzyme that cuts differently is still refused by name', () => {
    const r = planCloning(parts, onePot(['BsaI', 'SapI'], 'BsmBI'))
    expect(isFailure(r)).toBe(true)
  })
})

describe('a short part carried in a neighbour\'s primer and a chosen overhang inside it', () => {
  const parts = [part('A', 600, 1), part('B', 30, 2), part('C', 600, 3), part('D', 600, 4)]

  it('the refusal tells why the way that keeps the choice fails, and not only that another way loses it', () => {
    const r = planCloning(parts, { chemistry: 'typeIIS', typeIIS: { stages: 'single', overhangs: { 1: 'AAAA' } } })
    expect(isFailure(r)).toBe(true)
    if (!isFailure(r)) return
    const text = [r.reason, ...r.details].join(' || ')
    expect(text).toMatch(/does not occur within|cannot be used at the junction/)
  })

  it('and when every way loses the choice the refusal still says so (a pin inside the only carried molecule)', () => {
    const two = [part('A', 600, 1), part('B', 30, 2), part('C', 600, 3)]
    const r = planCloning(two, { chemistry: 'typeIIS', typeIIS: { stages: 'single', overhangs: { 1: 'AAAA' } } })
    expect(isFailure(r)).toBe(true)
  })
})

describe('explicit groups and a part that is carried in a primer', () => {
  const carried = [part('A', 600, 1), part('B', 30, 2), part('C', 600, 3), part('D', 600, 4)]
  const groups = [[0, 1], [2, 3]]
  const cases = [
    ['gibson', { chemistry: 'gibson' as const, gibson: { stages: 'two-step' as const, groups } }],
    ['typeIIS', { chemistry: 'typeIIS' as const, typeIIS: { stages: 'two-step' as const, groups } }],
    ['hybrid', { chemistry: 'hybrid' as const, hybrid: { groups } }],
  ] as const

  /** The junctions of a plan, one word each: the parts on its two sides (arcs are named by the parts they join) and how it is made. */
  const junctionsOf = (r: CloningPlan) => r.junctions.map((j) => `${j.leftPart}|${j.rightPart}:${j.kind}`)
  // The arcs the user wrote, (A + B) and (C + D), where B rides on A: A + B is one molecule, so the arc (A + B) has no junction of its own; C | D is joined inside its arc, and the two arcs
  // meet in the last reaction. What the arcs are joined with depends on the method: Type IIS joins all of them by overhangs, Gibson all by overlaps, the hybrid plan the parts of an arc by
  // overhangs and the arcs by overlaps. Without the groups the planners cut the circle at D | A and B | C instead, so a method that did not read them gives other junctions.
  const expectedJunctions: Record<string, string[]> = {
    gibson: ['C|D:overlap', 'A + B|C + D:overlap', 'C + D|A + B:overlap'],
    typeIIS: ['C|D:overhang', 'A + B|C + D:overhang', 'C + D|A + B:overhang'],
    hybrid: ['C|D:overhang', 'A + B|C + D:overlap', 'C + D|A + B:overlap'],
  }

  for (const [label, options] of cases) {
    it(`${label}: the groups, written for the user's list, are the arcs of the plan`, () => {
      const r = planCloning(carried, options)
      expect(isFailure(r) ? r.reason + ' | ' + r.details.join(' | ') : '').toBe('')
      if (isFailure(r)) return
      expect(r.verification.circleEqualsTarget).toBe(true)
      expect(junctionsOf(r)).toEqual(expectedJunctions[label])
      // the carried part is in the molecule of its arc, behind A
      const spans = r.parts.map((s) => (s.members ?? [{ name: s.name }]).map((m) => m.name).join('+'))
      expect(spans).toContain('A+B')
    })
  }

  it('Gibson with groups [[0,1],[2,3]] plans: B rides on A, so the arcs are (A + B) and (C + D)', () => {
    const r = planCloning(carried, cases[0][1])
    expect(isFailure(r)).toBe(false)
    if (isFailure(r)) return
    expect(r.verification.circleEqualsTarget).toBe(true)
    // the user's arcs: A + B is one molecule (B rides on A, so it is amplified in one piece), C and D are amplified apart and joined in a first reaction of their own
    const amplified = r.amplicons.map((a) => a.name).sort()
    expect(amplified).toEqual(['A + B', 'C', 'D'])
    expect(r.products).toHaveLength(2)
    expect(r.products[0].closed).toBe(false)
    expect(r.products[0].inputs).toHaveLength(2)
    expect(r.products[1].closed).toBe(true)
  })

  it('groups that cut a carried part away from the molecule that carries it are refused for that variant, never thrown: only the way of carrying that keeps the arcs is planned', () => {
    // the arcs (B, C) and (D, A): B can ride on A or on C; riding on A would put B in the arc of D | A, away from C, so the plan is the one where B rides on C, and every plan of it has the molecule B + C
    const groupsAway = [[1, 2], [3, 0]]
    const molecules = (r: CloningPlan) => r.amplicons.map((a) => a.name).sort()
    for (const [label, options, wanted] of [
      ['gibson', { chemistry: 'gibson' as const, gibson: { stages: 'two-step' as const, groups: groupsAway } }, ['A', 'B + C', 'D']],
      // (a Type IIS plan has a reaction more than the others: the arc product D + A is amplified again for the last tube)
      ['typeIIS', { chemistry: 'typeIIS' as const, typeIIS: { stages: 'two-step' as const, groups: groupsAway } }, ['A', 'B + C', 'D', 'D + A']],
      ['hybrid', { chemistry: 'hybrid' as const, hybrid: { groups: groupsAway } }, ['A', 'B + C', 'D']],
    ] as const) {
      const r = planCloning(carried, options)
      expect(isFailure(r) ? r.reason + ' | ' + r.details.join(' | ') : '', label).toBe('')
      if (isFailure(r)) continue
      expect(r.verification.circleEqualsTarget, label).toBe(true)
      expect(molecules(r), label).toEqual(wanted)
    }
  })

  it('arcs that no way of carrying the short part can keep are refused with the reason, and the call returns', () => {
    // (A, B) | (C, D) keeps B with A; the arcs (B), (A, C, D) cut B away from both of its neighbours: B would have to ride on A or C, which are in the other arc, or stand alone, which it cannot
    const r = planCloning(carried, { chemistry: 'gibson', gibson: { stages: 'two-step', groups: [[1], [0, 2, 3]] } })
    expect(isFailure(r)).toBe(true)
    if (isFailure(r)) expect([r.reason, ...r.details].join(' || ')).toMatch(/short part in another reaction than the part whose primer carries it/)
  })
})

describe('explicit groups of four parts that no part is carried in', () => {
  const four = [part('A', 600, 11), part('B', 550, 12), part('C', 650, 13), part('D', 500, 14)]
  const junctionsOf = (r: CloningPlan) => r.junctions.map((j) => `${j.leftPart}|${j.rightPart}:${j.kind}`)
  // (A, B) and (C, D) are not the cut the planners choose by themselves (they cut at D | A and B | C), so a method that does not read the groups gives other junctions
  const groups = [[0, 1], [2, 3]]

  for (const [label, options, wanted] of [
    ['gibson', { chemistry: 'gibson' as const, gibson: { stages: 'two-step' as const, groups } }, ['A|B:overlap', 'C|D:overlap', 'A + B|C + D:overlap', 'C + D|A + B:overlap']],
    ['typeIIS', { chemistry: 'typeIIS' as const, typeIIS: { stages: 'two-step' as const, groups } }, ['A|B:overhang', 'C|D:overhang', 'A + B|C + D:overhang', 'C + D|A + B:overhang']],
    ['hybrid', { chemistry: 'hybrid' as const, hybrid: { groups } }, ['A|B:overhang', 'C|D:overhang', 'A + B|C + D:overlap', 'C + D|A + B:overlap']],
  ] as const) {
    it(`${label}: the arcs (A, B) and (C, D) are joined first, the arcs then meet`, () => {
      const r = planCloning(four, options)
      expect(isFailure(r) ? r.reason + ' | ' + r.details.join(' | ') : '').toBe('')
      if (isFailure(r)) return
      expect(r.verification.circleEqualsTarget).toBe(true)
      expect(junctionsOf(r)).toEqual(wanted)
    })
  }

  it('the same parts without groups are cut elsewhere, so that the groups above were read and not found by chance', () => {
    for (const options of [
      { chemistry: 'gibson' as const, gibson: { stages: 'two-step' as const } },
      { chemistry: 'typeIIS' as const, typeIIS: { stages: 'two-step' as const } },
      { chemistry: 'hybrid' as const, hybrid: {} },
    ]) {
      const r = planCloning(four, options)
      if (isFailure(r)) throw new Error(r.reason)
      expect(junctionsOf(r)[0].startsWith('D|A:'), options.chemistry).toBe(true)
    }
  })
})
