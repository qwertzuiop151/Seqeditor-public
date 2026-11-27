// A chosen overhang (or enzyme) belongs to the junction it was chosen for: the pair of neighbouring parts (whole-app review stage 2, package 6: cui1-04). The window kept it by the id of the part the junction follows, so
// after "Move P2 down" the overhang chosen for P1 | P2 was applied to P1 | P3: four of six trials kept it shown as chosen (the overhang lay at P1's end, which both junctions share), two were refused naming it.
import { describe, expect, it } from 'vitest'
import { carriedBy, choicesByPart, choicesOfPartsThatStay, junctionKey, pinsByIndex } from './cloningViewModel'
import type { AssemblyPart } from './assemblyParts'
import type { CloningPlan } from './cloningTypes'

const ids = (...names: string[]) => names.map((id) => ({ id }))
const listOf = (...names: string[]): AssemblyPart[] => names.map((id) => ({ id, name: id, sequence: 'ACGT', source: id }))

describe('choices kept by junction', () => {
  // the choice made for P1 | P2
  const choices = { [junctionKey('P1', 'P2')]: 'GCTT' }

  it('are read by the part the junction follows, in the list they were made for', () => {
    expect(choicesByPart(choices, ids('P1', 'P2', 'P3', 'P4'))).toEqual({ P1: 'GCTT' })
  })

  it('stay with a junction when a part elsewhere moves', () => {
    expect(choicesByPart(choices, ids('P1', 'P2', 'P4', 'P3'))).toEqual({ P1: 'GCTT' })
  })

  it('are not carried to the new neighbour of a part that was moved away, and come back when the pair is together again', () => {
    expect(choicesByPart(choices, ids('P1', 'P3', 'P2', 'P4'))).toEqual({})
    expect(choicesByPart(choices, ids('P1', 'P2', 'P3', 'P4'))).toEqual({ P1: 'GCTT' })
  })

  it('are not carried to the part that took the place of the left one either', () => {
    expect(choicesByPart(choices, ids('P3', 'P2', 'P1', 'P4'))).toEqual({})
  })

  it('the last part follows the first: the junction that closes the circle has its choices too', () => {
    const closing = { [junctionKey('P4', 'P1')]: 'AATG' }
    expect(choicesByPart(closing, ids('P1', 'P2', 'P3', 'P4'))).toEqual({ P4: 'AATG' })
    // rotated, P4 | P1 is an inner junction and the choice is still its own
    expect(choicesByPart(closing, ids('P4', 'P1', 'P2', 'P3'))).toEqual({ P4: 'AATG' })
  })

  it('a part that left the list takes the choices of its junctions with it, a part that stays keeps those of its other junction', () => {
    const both = { [junctionKey('P1', 'P2')]: 'GCTT', [junctionKey('P2', 'P3')]: 'TTCC' }
    expect(choicesOfPartsThatStay(both, ids('P1', 'P3'))).toEqual({})
    expect(choicesOfPartsThatStay(both, ids('P1', 'P2'))).toEqual({ [junctionKey('P1', 'P2')]: 'GCTT' })
    expect(choicesOfPartsThatStay(both, ids('P1', 'P2', 'P3'))).toEqual(both)
  })
})

// the step from the choices of the junctions to the numbering of the planners, and the label that says who carries a short part: the last links of the chain "a choice belongs to the junction it was made for"
// (review of the tests, layer D, clt1-06: both were pinned by no test)
describe('the choices as the planners read them', () => {
  it('a choice is given the index of the part the junction follows, in the list as it stands', () => {
    const parts = listOf('P1', 'P2', 'P3', 'P4')
    expect(pinsByIndex(parts, { P2: 'GCTT', P4: 'AATG' })).toEqual({ 1: 'GCTT', 3: 'AATG' })
    expect(pinsByIndex(parts, {})).toEqual({})
    // a choice for a part that is not in the list is no choice of the list
    expect(pinsByIndex(parts, { P9: 'AAAA' })).toEqual({})
  })

  it('a choice made for P1 | P2 reaches the planners as the junction after part 0, and after a move of P2 it reaches none', () => {
    const choices = { [junctionKey('P1', 'P2')]: 'GCTT' }
    const parts = listOf('P1', 'P2', 'P3')
    expect(pinsByIndex(parts, choicesByPart(choices, parts))).toEqual({ 0: 'GCTT' })
    const moved = listOf('P1', 'P3', 'P2')
    expect(pinsByIndex(moved, choicesByPart(choices, moved))).toEqual({})
  })

  it('a short part is carried by the molecule it rides on, named by the member that is not carried, whichever place the carried part has among the members', () => {
    const member = (id: string, name: string, carried: boolean) => ({ id, name, start: 0, length: 10, carried })
    const span = (id: string, members: ReturnType<typeof member>[]) => ({ index: 0, id, name: id, start: 0, length: 10, members })
    // the rbs rides on the gene's forward primer (it stands in front of the gene), the linker on the vector's reverse primer (it stands behind it)
    const plan = { parts: [span('A', [member('A', 'A', false)]), span('rg', [member('r', 'rbs', true), member('g', 'gene', false)]), span('vl', [member('v', 'vector', false), member('l', 'linker', true)])] } as unknown as CloningPlan
    expect([...carriedBy(plan)]).toEqual([['r', 'gene'], ['l', 'vector']])
    expect(carriedBy(null).size).toBe(0)
  })
})
