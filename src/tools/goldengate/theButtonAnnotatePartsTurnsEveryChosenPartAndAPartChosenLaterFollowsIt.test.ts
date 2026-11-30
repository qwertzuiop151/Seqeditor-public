// Issue #219 (29.11.2026): the Golden Gate window has the button "Annotate parts" beside Open product: it turns the name annotation of every chosen part, the setting is the default of a part chosen later, and the
// switch of one part is the exception. The chosen parts are kept as files (chosenParts.ts); what the window does with them is these pure functions, worked out by hand here.
import { describe, expect, it } from 'vitest'
import { annotateStateOf } from '../../ui/annotateState'
import { unmarkedFlagsOfChosen, unmarkedIdsOfChosen, withAllMarkingOf, withChosen, withMarkingOf, type ChosenPart } from './chosenParts'

const FOLDERS = ['F:/kit']
const ID = (rel: string) => `0:${rel}`
const chosen = (...rels: string[]): ChosenPart[] => rels.reduce<ChosenPart[]>((list, rel) => withChosen(list, ID(rel), FOLDERS), [])
const stateOf = (list: readonly ChosenPart[], setting = true) => annotateStateOf(unmarkedFlagsOfChosen(list), setting)

describe('the chosen parts under the button "Annotate parts"', () => {
  it('off switches every part, on switches every part back (the flag is gone, not false, as it was before)', () => {
    const list = chosen('a.gb', 'b.gb', 'c.gb')
    const off = withAllMarkingOf(list, true)
    expect(off).toEqual([{ folder: 'F:/kit', rel: 'a.gb', unmarked: true }, { folder: 'F:/kit', rel: 'b.gb', unmarked: true }, { folder: 'F:/kit', rel: 'c.gb', unmarked: true }])
    expect(stateOf(off)).toBe('off')
    expect(withAllMarkingOf(off, false)).toEqual(list)
    expect(stateOf(withAllMarkingOf(off, false))).toBe('on')
  })

  it('a part chosen after "off" follows the setting, one chosen after "on" is written as before', () => {
    const off = withAllMarkingOf(chosen('a.gb'), true)
    expect(withChosen(off, ID('b.gb'), FOLDERS, true)).toEqual([{ folder: 'F:/kit', rel: 'a.gb', unmarked: true }, { folder: 'F:/kit', rel: 'b.gb', unmarked: true }])
    expect(withChosen(off, ID('b.gb'), FOLDERS)).toEqual([{ folder: 'F:/kit', rel: 'a.gb', unmarked: true }, { folder: 'F:/kit', rel: 'b.gb' }])
    // a part that is chosen already is not added again, and keeps its own switch
    expect(withChosen(off, ID('a.gb'), FOLDERS, false)).toEqual(off)
  })

  it('the switch of one part is the exception: the state reads "some", and the ids of the parts that are off are those of the others', () => {
    const list = withMarkingOf(chosen('a.gb', 'b.gb', 'c.gb'), ID('b.gb'), FOLDERS, true)
    expect(unmarkedFlagsOfChosen(list)).toEqual([false, true, false])
    expect(stateOf(list)).toBe('some')
    expect([...unmarkedIdsOfChosen(list, FOLDERS)]).toEqual([ID('b.gb')])
    // a click on "some" turns every part on
    expect(stateOf(withAllMarkingOf(list, false))).toBe('on')
  })

  it('with nothing chosen the state is the setting, which the next part follows', () => {
    expect(stateOf([], true)).toBe('on')
    expect(stateOf([], false)).toBe('off')
  })
})
