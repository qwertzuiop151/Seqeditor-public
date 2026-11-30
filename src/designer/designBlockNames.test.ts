// Designer review 29.11.2026, finding 9: the default block name "New element" did not match "Add block" and "Delete block". New
// blocks are "Block 1", "Block 2", ...; a block read or exported without a name gets the same form.
import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { createEmptyDesign, insertBox, nextBlockName, removeBox, renameBox } from './designModel'
import { designToSkeletonSequence, jsonToDesign } from './designFile'

describe('block names', () => {
  it('a new design starts with Block 1, and each added block takes the next number', () => {
    let d = createEmptyDesign()
    expect(d.boxes[0].name).toBe('Block 1')
    d = insertBox(d, 1)
    d = insertBox(d, 0)
    expect(d.boxes.map((b) => b.name)).toEqual(['Block 3', 'Block 1', 'Block 2'])
  })
  it('a number still in use is skipped', () => {
    let d = createEmptyDesign()
    d = insertBox(d, 1) // Block 2
    d = removeBox(d, d.boxes[0].id) // only Block 2 left
    expect(nextBlockName(d)).toBe('Block 3')
    expect(nextBlockName(renameBox(d, d.boxes[0].id, 'aadA'))).toBe('Block 2')
  })
  it('a block without a name in a file, and an unnamed block on export, is called Block n', () => {
    const d = jsonToDesign(JSON.stringify({ designVersion: 1, boxes: [{ name: 'A' }, {}, { name: '  ' }] }))
    expect(d.boxes.map((b) => b.name)).toEqual(['A', 'Block 2', 'Block 3'])
    const blank = { ...d, boxes: d.boxes.map((b, i) => (i === 1 ? { ...b, name: '' } : b)) }
    expect(designToSkeletonSequence(blank).features[1].name).toBe('Block 2')
  })
  it('with no block the hint does not ask to click a block; the Open dialog names what it opens', () => {
    const src = fs.readFileSync(path.join(__dirname, 'DesignEditor.tsx'), 'utf8')
    expect(src).toContain("design.boxes.length === 0 ? 'Construct sketch from named blocks.' : 'Construct sketch from named blocks. Click a block to edit it; + inserts a block.'")
    const ws = fs.readFileSync(path.join(__dirname, '..', 'workspace', 'Workspace.tsx'), 'utf8')
    expect(ws).toContain("title: 'Open file', extensions: SUPPORTED_EXTS_BARE, filterName: 'Sequence, design, alignment and assembly files'")
  })
})
