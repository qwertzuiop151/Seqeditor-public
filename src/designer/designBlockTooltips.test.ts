// Designer review 29.11.2026, findings 2, 4 and 12: the tooltips of a block say how it is handled (move, rename, resize), how an
// edit is undone, and show its note, which was otherwise visible nowhere on the track.
import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { blockTooltip, makeBox, RESIZE_TOOLTIP } from './designModel'

describe('the tooltips on the track', () => {
  it('a block: its name, then move and rename', () => {
    const t = blockTooltip(makeBox({ name: 'aadA' })).split('\n')
    expect(t[0]).toBe('aadA')
    expect(t).toContain('Drag to move; double-click to rename.')
  })
  it('the undo keys are named in the block tooltip and on Delete; no Undo or Redo button in the window (FB-21, 19.11.2026)', () => {
    expect(blockTooltip(makeBox({ name: 'aadA' })).split('\n')).toContain('Ctrl+Z: undo; Ctrl+Y: redo.')
    const src = fs.readFileSync(path.join(__dirname, 'DesignEditor.tsx'), 'utf8')
    expect(src).toContain('title="Delete block; Ctrl+Z restores it"')
    expect(src).not.toMatch(/>\s*Undo\s*</)
    expect(src).not.toMatch(/>\s*Redo\s*</)
  })
  it('the note of a block stands under its name; a block without a note has no empty line', () => {
    const withNote = blockTooltip(makeBox({ name: 'aadA', note: 'spectinomycin resistance' })).split('\n')
    expect(withNote.slice(0, 2)).toEqual(['aadA', 'spectinomycin resistance'])
    const without = blockTooltip(makeBox({ name: 'aadA' })).split('\n')
    expect(without[1]).toBe('Drag to move; double-click to rename.')
  })
  it('the right-edge strip: change the length', () => {
    expect(RESIZE_TOOLTIP).toBe('Drag to change the length')
  })
  it('the block and its strip carry them', () => {
    const src = fs.readFileSync(path.join(__dirname, 'DesignEditor.tsx'), 'utf8')
    // revised 29.11.2026 (issue #219): a block that waits for a sequence adds a line to its tooltip
    expect(src).toContain('title={blockTooltip(box, waiting)}')
    expect(src).toContain('title={RESIZE_TOOLTIP}')
  })
})
