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
import { isFailure, type CloningPart } from './cloningTypes'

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

  for (const [label, options] of cases) {
    it(`${label}: the groups, written for the user's list, plan or are refused, they do not throw`, () => {
      const r = planCloning(carried, options)
      if (!isFailure(r)) {
        expect(r.verification.circleEqualsTarget).toBe(true)
        // the user's arcs are kept where the carried part lies inside one of them: A + B | C + D
        const spans = r.parts.map((s) => (s.members ?? [{ name: s.name }]).map((m) => m.name).join('+'))
        expect(spans.join(' ')).toMatch(/A/)
      } else {
        expect(r.reason.length).toBeGreaterThan(0)
      }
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

  it('groups that cut a carried part away from the molecule that carries it are refused for that variant, never thrown', () => {
    // C + D | A + B: B lies in the middle of the arc of A, and the only way to keep that arc whole is B behind A
    const r = planCloning(carried, { chemistry: 'gibson', gibson: { stages: 'two-step', groups: [[1, 2], [3, 0]] } })
    // either a plan whose arcs the groups allow, or a refusal; the call returns
    expect(r).toBeDefined()
  })
})
