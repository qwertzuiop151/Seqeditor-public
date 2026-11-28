// What a user (or a script) chooses is read as it is meant, and a refusal names the variant that could have kept the choice (whole-app review stage 2, package 6:
// core [3], [4] and cc1b-01). (Core [11], explicit arcs given in the numbering of the user's list, went with the option itself on 27.11.2026: the arcs are always searched.)
//   cc1b-01  an overhang chosen in lower or mixed case ("tacc") was searched for as written and refused with "tacc does not occur within 8 nt of the junction"
//            although TACC lies there: the bases of a sequence do not depend on their case.
//   [4]      a one-pot junction pinned to an enzyme by ANOTHER NAME OF THE SAME CUT (SapI for the LguI tube) was planned by planTypeIIS and then refused by planCloning, which
//            compared the names.
//   [3]      with a short part carried in a neighbour's primer, the failure of the first way to carry it (the chosen overhang lies inside the carried part) hid the failure
//            of the way that keeps the choice ("AAAA does not occur within 8 nt").
import { describe, expect, it } from 'vitest'
import { planCloning } from './planCloning'
import { part } from './cloningTestSequences'
import { isFailure } from './cloningTypes'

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
