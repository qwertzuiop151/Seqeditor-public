// Golden Gate chosen parts: two chosen parts are one part only where BOTH the folder and the path in it are the same. Found by the mutation test of the core
// (dev/golden-gate/golden-gate-core-mutation-test.mjs): "the same folder OR the same path" (a part of one folder blocking every other part of it, or the file of one name blocking the files of that
// name in every other folder) changed no test of the module, only the window flows of the end-to-end gate. The ids are made by the folders at hand: folder 0 and 1 of this set.
import { describe, expect, it } from 'vitest'
import { idOfFile } from '../../search/librarySearch'
import { idsOfChosen, withChosen, withoutChosen, type ChosenPart } from './chosenParts'

const FOLDERS = ['F:/kit-a', 'F:/kit-b']
const at = (folder: number, rel: string) => idOfFile(folder, rel)
const files = (list: readonly ChosenPart[]) => list.map((c) => `${c.folder}|${c.rel}`)

describe('the parts a user chooses one after the other', () => {
  it('are each kept: two files of one folder, and the file of one name in two folders', () => {
    let list: ChosenPart[] = []
    list = withChosen(list, at(0, 'pA.gb'), FOLDERS)
    list = withChosen(list, at(0, 'pB.gb'), FOLDERS) // same folder, another file
    list = withChosen(list, at(1, 'pA.gb'), FOLDERS) // another folder, the same name
    expect(files(list)).toEqual(['F:/kit-a|pA.gb', 'F:/kit-a|pB.gb', 'F:/kit-b|pA.gb'])
    expect(idsOfChosen(list, FOLDERS)).toEqual([at(0, 'pA.gb'), at(0, 'pB.gb'), at(1, 'pA.gb')])
  })

  it('are kept once where the same file is chosen again, in the order they were chosen', () => {
    let list = withChosen(withChosen([], at(1, 'pA.gb'), FOLDERS), at(0, 'pB.gb'), FOLDERS)
    list = withChosen(list, at(1, 'pA.gb'), FOLDERS)
    expect(files(list)).toEqual(['F:/kit-b|pA.gb', 'F:/kit-a|pB.gb'])
  })

  it('lose only the part that is taken out: not the other file of its folder, not the file of its name in another folder', () => {
    const list = [at(0, 'pA.gb'), at(0, 'pB.gb'), at(1, 'pA.gb')].reduce<ChosenPart[]>((l, id) => withChosen(l, id, FOLDERS), [])
    expect(files(withoutChosen(list, at(0, 'pA.gb'), FOLDERS))).toEqual(['F:/kit-a|pB.gb', 'F:/kit-b|pA.gb'])
    expect(files(withoutChosen(list, at(1, 'pA.gb'), FOLDERS))).toEqual(['F:/kit-a|pA.gb', 'F:/kit-a|pB.gb'])
  })
})
