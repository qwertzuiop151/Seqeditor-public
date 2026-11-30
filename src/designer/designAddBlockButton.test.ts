// Designer review 29.11.2026, finding 1: adding a block was a 20-px grey "+" with no button look. It is a real button "Add block"
// at the end of the row, blue (#61) while the design is fresh: no block, or only the untouched first block.
import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { createEmptyDesign, insertBox, isFreshDesign, removeBox, renameBox, resizeBox, updateBox } from './designModel'

describe('Add block', () => {
  it('the design is fresh with its untouched first block or with no block, and not after any edit of the block', () => {
    const d = createEmptyDesign()
    const id = d.boxes[0].id
    expect(isFreshDesign(d)).toBe(true)
    expect(isFreshDesign(removeBox(d, id))).toBe(true)
    expect(isFreshDesign(insertBox(d, 1))).toBe(false)
    expect(isFreshDesign(renameBox(d, id, 'Prrn'))).toBe(false)
    expect(isFreshDesign(resizeBox(d, id, 300))).toBe(false)
    expect(isFreshDesign(updateBox(d, id, { type: 'promoter' }))).toBe(false)
    expect(isFreshDesign(updateBox(d, id, { direction: 'forward' }))).toBe(false)
    expect(isFreshDesign(updateBox(d, id, { note: 'n' }))).toBe(false)
    expect(isFreshDesign(updateBox(d, id, { color: '#000000' }))).toBe(false)
  })
  it('is a Blueprint button with a verb label at the end of the row, blue while the design is fresh', () => {
    const src = fs.readFileSync(path.join(__dirname, 'DesignEditor.tsx'), 'utf8')
    expect(src).toContain("className={`bp3-button bp3-icon-add${fresh ? ' bp3-intent-primary' : ''}`}")
    expect(src).toMatch(/onClick=\{\(\) => doInsert\(design\.boxes\.length\)\}[\s\S]{0,120}Add block/)
    // the small "+" stays between blocks and at the start; after the last block only the drop gap remains
    expect(src).toContain('<DropGap active={dropActive(i + 1)} />')
  })
})
