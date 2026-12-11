// Issue #219 (29.11.2026). A source guard: DocPane reaches the OVE store, whose css the node tests cannot load, and the Workspace is too large to mount.
// (1) The menus that offered "Add to Custom cloning" (a selection, a feature, a part) take both entries, the list or the waiting block and the blocks of the open designs, from ONE function.
// (2) The unsaved-changes comparison of a design window reads a block's sequence as its short signature, not as the whole construct it was cut out of (it runs every 1.5 s).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const read = (f: string) => readFileSync(join(__dirname, f), 'utf8').replace(/\r\n/g, '\n')
const pane = read('DocPane.tsx')
const workspace = read('Workspace.tsx')

describe('the right-click menus of a selection, a feature and a part', () => {
  it('build their entries from addToItems, which combines addToMenuItems with replacePartMenuItems', () => {
    expect(pane).toContain("import { addToMenuItems } from '../designer/designBlockMenu'")
    expect(pane).toMatch(/const addToItems = \(range: \{ start: number; end: number; name\?: string \}\) => \[\s*\.\.\.addToMenuItems\(\s*\(memberId\) => void addRangeToAssembly\(editorName, title, range, memberId\),\s*\(designKey, blockId\) => void addRangeToBlock\(editorName, title, range, designKey, blockId\),/)
    expect(pane).toContain('...replacePartMenuItems((partId, memberId) => void replaceRangeInAssembly(editorName, title, range, partId, memberId))')
    expect(pane.match(/\.\.\.addToItems\(/g)?.length).toBe(2) // the selection menu, and withAssemblyItem (feature and part)
  })

  it('no menu has a literal entry of its own: the label says where the range goes while a block waits, and it names the window (29.11.2026: "Add to Custom cloning" did not say which window)', () => {
    expect(pane).not.toMatch(/text: 'Add to (assembly|Custom cloning)'/)
    expect(pane).not.toContain('Add to ' + 'assembly') // the old name; it did not say which window the entry leads to
  })
})

describe('the unsaved-changes signature of a design window', () => {
  it('stands for the sequence of a block by blockPartSignature', () => {
    expect(workspace).toContain("import { blockPartSignature } from '../designer/blockPart'")
    expect(workspace).toContain('b.part ? { ...b, part: blockPartSignature(b.part) } : b')
  })
})
