// The parts chosen in the Golden Gate window are kept by their file (folder and path), not by the folder's number in the set. Whole-app review stage 2, gg-01 (= ggB-04):
// removing a folder shifted the numbers of the folders behind it, and the chosen part of such a folder vanished or became the same-named file of another folder.
// The window itself cannot be mounted in the node test environment: this is the part of it that decides, and a source guard that the window uses it.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { chosenOfId, idsOfChosen, withChosen, withoutChosen, type ChosenPart } from './chosenParts'
import { recordId } from './fragmentIndex'
import { fileOfId, idOfFile, type SearchRecord } from '../../search/librarySearch'

const A = '/kits/A'
const B = '/kits/B'
const C = '/kits/C'

describe('a chosen part', () => {
  it('is the same file after a folder in front of its folder was removed: only its number changes (1 to 0)', () => {
    const chosen = chosenOfId('1:pTag.gb', [A, B])!
    expect(chosen).toEqual({ folder: B, rel: 'pTag.gb' })
    expect(idsOfChosen([chosen], [B])).toEqual(['0:pTag.gb'])
  })

  it('does not become the same-named file of another folder', () => {
    // pTag.gb in B and in C; the one in B is chosen, folder A (in front of both) is removed: B is 0 and C is 1 now
    const chosen = chosenOfId('1:pTag.gb', [A, B, C])!
    expect(idsOfChosen([chosen], [B, C])).toEqual(['0:pTag.gb'])
    // folder B itself is removed: the part is gone, and C's file of the same name (number 1 before, 0 now) is not it
    expect(idsOfChosen([chosen], [A, C])).toEqual([])
  })

  it('follows its folder when the set is reordered or a folder is added in front of it', () => {
    const chosen = chosenOfId('0:pProm.gb', [A, B])!
    expect(idsOfChosen([chosen], [B, A])).toEqual(['1:pProm.gb'])
    expect(idsOfChosen([chosen], [C, A, B])).toEqual(['1:pProm.gb'])
  })

  it('has no id when its folder is no longer in the set, and comes back when the folder does', () => {
    const chosen = chosenOfId('1:pTag.gb', [A, B])!
    expect(idsOfChosen([chosen], [A])).toEqual([])
    expect(idsOfChosen([chosen], [A, B])).toEqual(['1:pTag.gb'])
  })

  it('keeps a path in a subfolder, also one that has a colon in it', () => {
    expect(chosenOfId('0:level 1/pTag.gb', [A])).toEqual({ folder: A, rel: 'level 1/pTag.gb' })
    expect(chosenOfId('0:odd:name.gb', [A])).toEqual({ folder: A, rel: 'odd:name.gb' })
    expect(idsOfChosen([{ folder: A, rel: 'odd:name.gb' }], [A])).toEqual(['0:odd:name.gb'])
  })

  it('is read from an id of the form the records carry, and from nothing else', () => {
    expect(chosenOfId('7:pTag.gb', [A, B])).toBeNull() // no folder 7 in this set
    expect(chosenOfId('pTag.gb', [A, B])).toBeNull()
    expect(chosenOfId(':pTag.gb', [A, B])).toBeNull()
    expect(chosenOfId('x:pTag.gb', [A, B])).toBeNull()
  })
})

describe('the list of chosen parts', () => {
  it('takes a part once and drops it by its id', () => {
    const once = withChosen([], '1:pTag.gb', [A, B])
    expect(withChosen(once, '1:pTag.gb', [A, B])).toEqual(once)
    expect(once).toEqual([{ folder: B, rel: 'pTag.gb' }])
    expect(withoutChosen(once, '1:pTag.gb', [A, B])).toEqual([])
  })

  it('keeps the order they were chosen in, whatever the numbers do afterwards', () => {
    let list: ChosenPart[] = []
    list = withChosen(list, '1:pTag.gb', [A, B])
    list = withChosen(list, '0:pProm.gb', [A, B])
    expect(idsOfChosen(list, [B, A])).toEqual(['0:pTag.gb', '1:pProm.gb'])
  })

  it('leaves the list alone for an id of no folder', () => {
    const list = [{ folder: A, rel: 'pProm.gb' }]
    expect(withChosen(list, '5:pTag.gb', [A, B])).toEqual(list)
    expect(withoutChosen(list, '5:pTag.gb', [A, B])).toEqual(list)
  })
})

describe('the id of a record', () => {
  it('is made of the folder number and the path, in one place', () => {
    expect(idOfFile(2, 'a/b.gb')).toBe('2:a/b.gb')
    expect(fileOfId('2:a/b.gb')).toEqual({ folderIdx: 2, rel: 'a/b.gb' })
    const record = { folderIdx: 3, rel: 'pTag.gb' } as SearchRecord
    expect(recordId(record)).toBe(idOfFile(3, 'pTag.gb'))
  })
})

describe('the Golden Gate window', () => {
  const src = readFileSync(new URL('./GoldenGateView.tsx', import.meta.url), 'utf8')

  it('keeps what is chosen as files and makes the ids of its lists from them', () => {
    // `withChosen(s, id, recordFolders` goes on with the setting of the assembly (`!annotateParts`, revised 29.11.2026): a part chosen now follows the button "Annotate parts"
    for (const call of ['idsOfChosen(selected, recordFolders)', 'withChosen(s, id, recordFolders', 'withoutChosen(s, id, recordFolders)']) expect(src.includes(call), call).toBe(true)
  })

  it('never reads a chosen part as an id again: the lists go through selectedIds', () => {
    expect(/\bselected\.(includes|map|filter|some|find)\(/.test(src)).toBe(false)
    // the one lookup of the chosen member of a row (fragmentIndex.ts chosenMemberOf) is given selectedIds, and nothing else
    expect(/chosenMemberOf\(g, selectedIds\)/.test(src)).toBe(true)
  })
})
