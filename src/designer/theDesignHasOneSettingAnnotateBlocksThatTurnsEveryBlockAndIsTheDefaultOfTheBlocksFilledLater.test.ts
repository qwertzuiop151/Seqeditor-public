// Issue #219 (29.11.2026): the design has ONE setting "Annotate blocks" (`Design.annotateBlocks`, false where it is off). The button turns every block that holds a sequence in one step, a block filled later
// follows it, the switch of a single block is the exception, the file writes the setting only where it is off, and the hand-over to Custom cloning carries it. Expectations are worked out by hand.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { memoryStorage } from '../enzymes/localStorageMock'
import { annotateStateOf } from '../ui/annotateState'
import { getAnnotateParts, getAssemblyParts, resetAssemblyPartsCache } from '../tools/cloning/assemblyParts'
import { initHistory, pushHistory, undoHistory } from '../util/history'
import { blockPartOf } from './blockPart'
import { assemblyPartsOfDesign, sendDesignToAssembly } from './designToAssembly'
import { designToJson, jsonToDesign } from './designFile'
import { clearBoxPart, fillBox, makeBox, setAnnotateAllBlocks, unmarkedFlagsOfBlocks, updateBox } from './designModel'
import type { Design } from './designTypes'

const part = (name: string) => blockPartOf({ name, sequence: 'GGATCCTTTA', source: `${name}: 1-10` }, name)

/** Four blocks: A and B hold a sequence, C holds none, D holds one. */
function design(): Design {
  let d: Design = { designVersion: 1, title: 'plan', boxes: ['A', 'B', 'C', 'D'].map((n) => makeBox({ id: n, name: n, color: '#7FB2E5' })) }
  for (const id of ['A', 'B', 'D']) d = fillBox(d, id, part(id))
  return d
}
const stateOf = (d: Design) => annotateStateOf(unmarkedFlagsOfBlocks(d), d.annotateBlocks !== false)
const flagsOf = (d: Design) => d.boxes.map((b) => b.unmarked)

describe('the button "Annotate blocks"', () => {
  it('off switches every block that holds a sequence and sets the setting; a placeholder (C) carries no switch', () => {
    const off = setAnnotateAllBlocks(design(), false)
    expect(flagsOf(off)).toEqual([true, true, undefined, true])
    expect(off.annotateBlocks).toBe(false)
    expect(stateOf(off)).toBe('off')
  })

  it('on switches every block back on and drops the setting, so that the design is the one it was', () => {
    const back = setAnnotateAllBlocks(setAnnotateAllBlocks(design(), false), true)
    expect(back).toEqual(design())
    expect(back).not.toHaveProperty('annotateBlocks')
    expect(back.boxes.every((b) => !('unmarked' in b))).toBe(true)
  })

  it('records no edit where nothing would change: the same design comes back', () => {
    const d = design()
    expect(setAnnotateAllBlocks(d, true)).toBe(d)
    const off = setAnnotateAllBlocks(d, false)
    expect(setAnnotateAllBlocks(off, false)).toBe(off)
  })

  it('the switch of one block is the exception: the state reads "some", a click on it turns every block on, and the setting is as the button left it', () => {
    const off = setAnnotateAllBlocks(design(), false)
    const exception = updateBox(off, 'B', { unmarked: undefined })
    expect(flagsOf(exception)).toEqual([true, undefined, undefined, true])
    expect(stateOf(exception)).toBe('some')
    expect(exception.annotateBlocks).toBe(false)
    const all = setAnnotateAllBlocks(exception, true)
    expect(flagsOf(all)).toEqual([undefined, undefined, undefined, undefined])
    expect(stateOf(all)).toBe('on')
  })

  it('with no block that holds a sequence the state is the setting of the design', () => {
    const empty: Design = { designVersion: 1, title: 'e', boxes: [makeBox({ id: 'X', name: 'X' })] }
    expect(stateOf(empty)).toBe('on')
    const off = setAnnotateAllBlocks(empty, false)
    expect(off.annotateBlocks).toBe(false)
    expect(stateOf(off)).toBe('off')
    expect(off.boxes[0]).toEqual(empty.boxes[0])
  })

  it('is ONE step of the undo history: the design before, setting and blocks together', () => {
    const d = design()
    let h = initHistory(d)
    h = pushHistory(h, setAnnotateAllBlocks(d, false))
    expect(stateOf(h.present)).toBe('off')
    expect(undoHistory(h).present).toBe(d)
  })
})

describe('a block filled later', () => {
  it('follows the setting of the design: off, the block is not written as a feature named after it', () => {
    const off = setAnnotateAllBlocks(design(), false)
    const filled = fillBox(off, 'C', part('C'))
    expect(flagsOf(filled)).toEqual([true, true, true, true])
    expect(stateOf(filled)).toBe('off')
  })

  it('on, it is written as before: no switch is set', () => {
    expect(flagsOf(fillBox(design(), 'C', part('C')))).toEqual([undefined, undefined, undefined, undefined])
  })

  it('a block that held a sequence keeps its own switch when it is filled again; once emptied it follows the setting again', () => {
    const off = setAnnotateAllBlocks(design(), false)
    const exception = updateBox(off, 'A', { unmarked: undefined })
    expect(flagsOf(fillBox(exception, 'A', part('A2')))[0]).toBeUndefined() // the exception stays
    const emptied = clearBoxPart(exception, 'A')
    expect(flagsOf(fillBox(emptied, 'A', part('A3')))[0]).toBe(true) // the setting
  })
})

describe('the file', () => {
  it('writes the setting only where it is off, and reads it back with the switch of every block', () => {
    const on = jsonToDesign(designToJson(design()))
    expect(on).not.toHaveProperty('annotateBlocks')
    expect(designToJson(design())).not.toContain('annotateBlocks')
    const off = setAnnotateAllBlocks(design(), false)
    const text = designToJson(off)
    expect(JSON.parse(text).annotateBlocks).toBe(false)
    const back = jsonToDesign(text)
    expect(back.annotateBlocks).toBe(false)
    expect(flagsOf(back)).toEqual([true, true, undefined, true])
  })

  it('a file whose setting is anything but false reads as on', () => {
    const text = JSON.stringify({ designVersion: 1, title: 'x', annotateBlocks: true, boxes: [] })
    expect(jsonToDesign(text)).not.toHaveProperty('annotateBlocks')
    expect(jsonToDesign(JSON.stringify({ designVersion: 1, title: 'x', annotateBlocks: 'off', boxes: [] }))).not.toHaveProperty('annotateBlocks')
  })

  it('the unsaved-changes comparison sees the setting (source guard: the snapshot of a design carries it)', () => {
    const workspace = readFileSync(join(__dirname, '../workspace/Workspace.tsx'), 'utf8').replace(/\r\n/g, '\n')
    expect(workspace).toMatch(/design\.annotateBlocks === false \? \{ annotateBlocks: false as const \} : \{\}/)
  })
})

describe('the hand-over to Custom cloning', () => {
  const store = new Map<string, string>()
  beforeEach(() => {
    store.clear()
    vi.stubGlobal('localStorage', memoryStorage(store))
    vi.stubGlobal('window', { dispatchEvent: () => true, toastr: { success: () => undefined } })
    resetAssemblyPartsCache()
  })
  afterEach(() => vi.unstubAllGlobals())

  it('hands over the switch of every block explicitly: a block that is on in a design that is off for the rest stays on', () => {
    // C is filled so that every block can go
    const d = fillBox(design(), 'C', part('C'))
    const exception = updateBox(setAnnotateAllBlocks(d, false), 'B', { unmarked: undefined })
    expect(assemblyPartsOfDesign(exception).map((p) => p.unmarked)).toEqual([true, false, true, true])
  })

  it('the list takes the setting of the design, and the parts keep what their blocks said; a part added afterwards follows the design', () => {
    const d = fillBox(design(), 'C', part('C'))
    const exception = updateBox(setAnnotateAllBlocks(d, false), 'B', { unmarked: undefined })
    expect(sendDesignToAssembly(exception)).toBe(4)
    expect(getAnnotateParts()).toBe(false)
    expect(getAssemblyParts().map((p) => !!p.unmarked)).toEqual([true, false, true, true])
  })

  it('a design that is on makes the list on, whatever it was', () => {
    sendDesignToAssembly(setAnnotateAllBlocks(fillBox(design(), 'C', part('C')), false))
    expect(getAnnotateParts()).toBe(false)
    sendDesignToAssembly(fillBox(design(), 'C', part('C')))
    expect(getAnnotateParts()).toBe(true)
    expect(getAssemblyParts().map((p) => !!p.unmarked)).toEqual([false, false, false, false])
  })
})
