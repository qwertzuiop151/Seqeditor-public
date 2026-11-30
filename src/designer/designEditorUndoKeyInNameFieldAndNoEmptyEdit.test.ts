// Ctrl+Z inside the block-name field belongs to the field, and an edit that changes nothing is not
// recorded (whole-app review 22.11.2026: insert a block, type its name, Ctrl+Z removed the block, and
// the name field's commit on unmount then emptied the redo stack with an edit of a vanished block).
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { makeBox, renameBox } from './designModel'
import { initHistory, pushHistory, undoHistory, canRedo } from '../util/history'
import type { Design } from './designTypes'

const src = readFileSync(new URL('./DesignEditor.tsx', import.meta.url), 'utf8')

describe('the designer keyboard handler', () => {
  it('leaves Ctrl+Z and Ctrl+Y to a text field', () => {
    const handler = src.slice(src.indexOf('const onKeyDown = (e: React.KeyboardEvent) => {'))
    // revised 29.11.2026 (the switch "Annotate block"): a checkbox is focused by a click but takes no text, so Ctrl+Z there is the window's (isTextEntryTarget, util/dom.ts)
    const guard = handler.indexOf('if (isTextEntryTarget(e.target)) return')
    const undoBranch = handler.indexOf("if (k === 'z' && !e.shiftKey) {")
    expect(guard).toBeGreaterThan(0)
    expect(guard).toBeLessThan(undoBranch)
  })

  it('does not record an edit that returns the present design', () => {
    const edit = src.slice(src.indexOf('const edit = (next: Design, coalesceKey?: string) => {'))
    expect(edit.indexOf('if (next === h.present) return')).toBeGreaterThan(0)
    expect(edit.indexOf('if (next === h.present) return')).toBeLessThan(edit.indexOf('setHist(pushHistory('))
  })
})

describe('the history under that rule', () => {
  it('a rename of a block an undo has removed leaves redo available', () => {
    const empty: Design = { designVersion: 1, title: 'd', boxes: [] }
    const box = makeBox({ name: 'New block' })
    const withBox: Design = { ...empty, boxes: [box] }
    let h = pushHistory(initHistory(empty), withBox, false) // "+" inserts a block
    h = undoHistory(h) // Ctrl+Z removed it (the old behaviour of the key in the name field)
    expect(canRedo(h)).toBe(true)
    const next = renameBox(h.present, box.id, 'GFP') // the name field's commit on unmount
    expect(next).toBe(h.present) // nothing to record, so the editor records nothing
    // what recording it did: the redo stack was gone
    expect(canRedo(pushHistory(h, { ...h.present }, false))).toBe(false)
  })
})
