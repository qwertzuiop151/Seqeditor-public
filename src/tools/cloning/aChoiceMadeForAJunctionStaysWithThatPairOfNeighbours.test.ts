// A chosen overhang (or enzyme) belongs to the junction it was chosen for: the pair of neighbouring parts (whole-app review stage 2, package 6: cui1-04). The window kept it by the id of the part the junction follows, so
// after "Move P2 down" the overhang chosen for P1 | P2 was applied to P1 | P3: four of six trials kept it shown as chosen (the overhang lay at P1's end, which both junctions share), two were refused naming it.
import { describe, expect, it } from 'vitest'
import { choicesByPart, choicesOfPartsThatStay, junctionKey } from './cloningViewModel'

const ids = (...names: string[]) => names.map((id) => ({ id }))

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
