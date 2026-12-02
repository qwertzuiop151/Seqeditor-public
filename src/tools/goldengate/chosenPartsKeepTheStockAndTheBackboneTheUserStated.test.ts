import { describe, expect, it } from 'vitest'
import { idOfFile } from '../../search/librarySearch'
import { backboneIdOfChosen, concsOfChosen, withAllMarkingOf, withBackboneOf, withChosen, withConcOf, withMarkingOf, withoutChosen, type ChosenPart } from './chosenParts'

const folders = ['F1', 'F2']
const id = (folder: number, rel: string) => idOfFile(folder, rel)
const parts = (): ChosenPart[] => [
  { folder: 'F1', rel: 'a.gb' },
  { folder: 'F1', rel: 'b.gb' },
  { folder: 'F2', rel: 'a.gb' },
]

describe('the stock and the backbone the user stated for a chosen part', () => {
  it('states the stock of one part and of no other, by the id the lists carry', () => {
    const list = withConcOf(parts(), id(0, 'b.gb'), folders, 37.5)
    expect(list[1]).toEqual({ folder: 'F1', rel: 'b.gb', conc: 37.5 })
    expect(list[0]).toEqual({ folder: 'F1', rel: 'a.gb' })
    expect([...concsOfChosen(list, folders)]).toEqual([[id(0, 'b.gb'), 37.5]])
  })

  it('takes a stated stock away again with null, and changes it where it is stated again', () => {
    let list = withConcOf(parts(), id(1, 'a.gb'), folders, 80)
    list = withConcOf(list, id(1, 'a.gb'), folders, 120)
    expect(concsOfChosen(list, folders).get(id(1, 'a.gb'))).toBe(120)
    list = withConcOf(list, id(1, 'a.gb'), folders, null)
    expect(list[2]).toEqual({ folder: 'F2', rel: 'a.gb' })
    expect(concsOfChosen(list, folders).size).toBe(0)
  })

  it('does not count a stock that is no positive number', () => {
    const list: ChosenPart[] = [{ folder: 'F1', rel: 'a.gb', conc: 0 }, { folder: 'F1', rel: 'b.gb', conc: -3 }, { folder: 'F2', rel: 'a.gb', conc: Number.NaN }]
    expect(concsOfChosen(list, folders).size).toBe(0)
  })

  it('names one backbone: naming another takes the name from the first', () => {
    let list = withBackboneOf(parts(), id(0, 'a.gb'), folders)
    expect(backboneIdOfChosen(list, folders)).toBe(id(0, 'a.gb'))
    list = withBackboneOf(list, id(0, 'b.gb'), folders)
    expect(backboneIdOfChosen(list, folders)).toBe(id(0, 'b.gb'))
    expect(list.filter((c) => c.backbone)).toHaveLength(1)
    list = withBackboneOf(list, id(0, 'b.gb'), folders, false)
    expect(backboneIdOfChosen(list, folders)).toBeNull()
  })

  it('leaves the list as it is for an id that names no chosen part', () => {
    expect(withConcOf(parts(), id(0, 'gone.gb'), folders, 5)).toEqual(parts())
    expect(withBackboneOf(parts(), id(0, 'gone.gb'), folders)).toEqual(parts())
  })

  it('keeps the stock and the backbone through the other switches of the part and through its removal elsewhere', () => {
    let list = withConcOf(parts(), id(0, 'a.gb'), folders, 55)
    list = withBackboneOf(list, id(0, 'a.gb'), folders)
    list = withMarkingOf(list, id(0, 'a.gb'), folders, true)
    list = withAllMarkingOf(list, true)
    expect(list[0]).toEqual({ folder: 'F1', rel: 'a.gb', conc: 55, backbone: true, unmarked: true })
    list = withoutChosen(list, id(0, 'b.gb'), folders)
    expect(list[0].conc).toBe(55)
  })

  it('does not give a part chosen later a stock or the backbone', () => {
    const list = withChosen(withBackboneOf(withConcOf(parts(), id(0, 'a.gb'), folders, 55), id(0, 'a.gb'), folders), id(1, 'z.gb'), folders)
    expect(list[3]).toEqual({ folder: 'F2', rel: 'z.gb' })
  })

  it('has no backbone and no stock for a part whose folder is not in the set', () => {
    const list: ChosenPart[] = [{ folder: 'F9', rel: 'a.gb', conc: 40, backbone: true }]
    expect(backboneIdOfChosen(list, folders)).toBeNull()
    expect(concsOfChosen(list, folders).size).toBe(0)
  })
})
