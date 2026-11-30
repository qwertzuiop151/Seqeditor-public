// Issue #219 (29.11.2026): the two ways a block gets its sequence from a window of a construct. (a) PUSH: the right-click menu of the Sequence Map offers the blocks of
// the open designs ("Add to Designer block"), one click each, no mode and no confirm. (b) The block that WAITS: the next "Add to Custom cloning" from any window fills it instead
// of appending to Custom cloning; only ONE block waits at a time, and while one does the entry says where the selection goes.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../ove/selectors', () => ({
  getSlice: () => ({
    sequenceData: {
      // 40 bases: ACGT x 10; a feature 'gene' on 5-20 (0-based inclusive) on the forward strand
      sequence: 'ACGT'.repeat(10),
      circular: true,
      features: { f1: { name: 'gene', type: 'CDS', start: 5, end: 20, strand: 1 } },
      primers: {},
    },
  }),
}))

import { addRangeToAssembly, addRangeToBlock } from '../tools/cloning/addToAssembly'
import { OPEN_CUSTOM_CLONING_EVENT, getAssemblyParts, resetAssemblyPartsCache } from '../tools/cloning/assemblyParts'
import { memoryStorage } from '../enzymes/localStorageMock'
import { ADD_TO_BLOCK_LABEL, ADD_TO_CUSTOM_CLONING_LABEL, FILLED_BLOCK_SUFFIX, addToCustomCloningLabel, addToMenuItems, designBlockMenuItems } from './designBlockMenu'
import { cancelWaiting, getWaitingBlock, openDesigns, registerDesignTarget, resetDesignTargetsForTest, waitForSequence, waitingBlockNames } from './designBlockTargets'
import { fillBox, makeBox } from './designModel'
import type { Design } from './designTypes'

/** A fake design window: the design it holds, and what it does on a fill (the real one is DesignEditor's `edit`). */
function openWindow(title: string, names: string[]) {
  let design: Design = { designVersion: 1, title, boxes: names.map((n, i) => makeBox({ id: `${title}-${i}`, name: n })) }
  const reg = registerDesignTarget({
    design: () => design,
    fill: (id, part) => {
      const next = fillBox(design, id, part)
      if (next === design) return false
      design = next
      return true
    },
  })
  return { ...reg, get design() { return design } }
}

describe('Add to Designer block / Add to Custom cloning', () => {
  const store = new Map<string, string>()
  let sent: string[]
  let toasts: string[]
  beforeEach(() => {
    store.clear()
    sent = []
    toasts = []
    vi.stubGlobal('localStorage', memoryStorage(store))
    vi.stubGlobal('window', { dispatchEvent: (e: Event) => void sent.push(e.type), toastr: { success: (m: string) => void toasts.push(m), warning: (m: string) => void toasts.push(m) } })
    resetAssemblyPartsCache()
    resetDesignTargetsForTest()
  })
  afterEach(() => vi.unstubAllGlobals())

  describe('the menu', () => {
    it('with no design open there is only the entry that adds to the list of Custom cloning, and it names the window', () => {
      expect(designBlockMenuItems(() => undefined)).toEqual([])
      expect(addToMenuItems(() => undefined, () => undefined).map((i) => i.text)).toEqual([ADD_TO_CUSTOM_CLONING_LABEL])
      expect(ADD_TO_CUSTOM_CLONING_LABEL).toBe('Add to Custom cloning')
      expect(ADD_TO_BLOCK_LABEL).toBe('Add to Designer block')
    })

    it('a design with no block is not offered', () => {
      openWindow('empty', [])
      expect(designBlockMenuItems(() => undefined)).toEqual([])
    })

    it('one open design lists its blocks directly, in design order, a filled one marked; each entry is one click', () => {
      const w = openWindow('plan', ['Promoter', 'CDS'])
      const picked: Array<[string, string]> = []
      const items = designBlockMenuItems((k, b) => picked.push([k, b]))
      expect(items.map((i) => i.text)).toEqual([ADD_TO_BLOCK_LABEL])
      const blocks = items[0].submenu!
      expect(blocks.map((b) => b.text)).toEqual(['Promoter', 'CDS'])
      blocks[1].onClick!()
      expect(picked).toEqual([[w.key, 'plan-1']])
    })

    it('a block that holds a sequence says so, because choosing it replaces that sequence', async () => {
      openWindow('plan', ['Promoter', 'CDS'])
      await addRangeToBlock('doc-1', 'src', { start: 5, end: 20, name: 'gene' }, openDesigns()[0].key, 'plan-0')
      expect(designBlockMenuItems(() => undefined)[0].submenu!.map((b) => b.text)).toEqual([`Promoter${FILLED_BLOCK_SUFFIX}`, 'CDS'])
    })

    it('several open designs list one submenu per design, under its title', () => {
      openWindow('plan A', ['P'])
      openWindow('plan B', ['Q', 'R'])
      const sub = designBlockMenuItems(() => undefined)[0].submenu!
      expect(sub.map((s) => s.text)).toEqual(['plan A', 'plan B'])
      expect(sub[1].submenu!.map((b) => b.text)).toEqual(['Q', 'R'])
    })

    it('a block with no name shows under the default of its place', () => {
      openWindow('plan', ['A', '  '])
      expect(openDesigns()[0].blocks.map((b) => b.name)).toEqual(['A', 'Block 2'])
    })
  })

  describe('pushing a range to a block', () => {
    it('fills that block with the bases, the annotations and the source of the range, and leaves the list of Custom cloning alone', async () => {
      const w = openWindow('plan', ['Promoter', 'CDS'])
      await addRangeToBlock('doc-1', 'src', { start: 5, end: 20, name: 'gene' }, w.key, 'plan-1')
      const part = w.design.boxes[1].part!
      // 0-based 5 to 20 of ACGT x 10 is the 16 bases CGTACGTACGTACGTA (worked out by hand: position 5 is C, since 4 is A and 5 is C)
      expect(part.sequence).toBe('CGTACGTACGTACGTA')
      expect(part.source).toBe('src: 6-21')
      expect(part.feature).toBe('gene')
      expect(part.template).toMatchObject({ circular: true, start: 5 })
      expect(part.annotations).toMatchObject([{ name: 'gene', type: 'CDS', start: 0, end: 15, strand: 1 }])
      expect(w.design.boxes[1].name).toBe('CDS') // the block keeps ITS name
      expect(w.design.boxes[0].part).toBeUndefined()
      expect(getAssemblyParts()).toEqual([])
      expect(sent).toEqual([]) // Custom cloning is not asked for
      expect(toasts).toEqual(['16 bp added to block "CDS" of "plan".'])
    })

    it('a plain selection has no feature name, and chosen again it replaces the sequence', async () => {
      const w = openWindow('plan', ['Promoter'])
      await addRangeToBlock('doc-1', 'src', { start: 0, end: 7 }, w.key, 'plan-0')
      expect(w.design.boxes[0].part).toMatchObject({ sequence: 'ACGTACGT', source: 'src: 1-8' })
      expect(w.design.boxes[0].part!.feature).toBeUndefined()
      await addRangeToBlock('doc-1', 'src', { start: 8, end: 11 }, w.key, 'plan-0')
      expect(w.design.boxes[0].part).toMatchObject({ sequence: 'ACGT', source: 'src: 9-12' })
    })

    it('a block that has gone since the menu opened gets nothing, and says so', async () => {
      const w = openWindow('plan', ['Promoter'])
      await addRangeToBlock('doc-1', 'src', { start: 0, end: 7 }, w.key, 'no-such-block')
      expect(w.design.boxes[0].part).toBeUndefined()
      expect(toasts).toEqual(['The block is no longer in the design.'])
    })

    it('nothing selected pushes nothing', async () => {
      const w = openWindow('plan', ['Promoter'])
      await addRangeToBlock('doc-1', 'src', { start: -1, end: -1 }, w.key, 'plan-0')
      expect(w.design.boxes[0].part).toBeUndefined()
    })
  })

  describe('the block that waits', () => {
    it('only one block waits: setting another to wait takes the wait from the first, even in another design', () => {
      const a = openWindow('plan A', ['P', 'Q'])
      const b = openWindow('plan B', ['R'])
      waitForSequence(a.key, 'plan A-0')
      expect(getWaitingBlock()).toEqual({ key: a.key, blockId: 'plan A-0' })
      waitForSequence(a.key, 'plan A-1')
      expect(getWaitingBlock()).toEqual({ key: a.key, blockId: 'plan A-1' })
      waitForSequence(b.key, 'plan B-0')
      expect(getWaitingBlock()).toEqual({ key: b.key, blockId: 'plan B-0' })
    })

    it('the next Add to Custom cloning from any window fills it, ends the wait, and does not touch the list or ask for Custom cloning', async () => {
      const w = openWindow('plan', ['Promoter', 'CDS'])
      waitForSequence(w.key, 'plan-0')
      await addRangeToAssembly('doc-9', 'src', { start: 5, end: 20, name: 'gene' })
      expect(w.design.boxes[0].part?.sequence).toBe('CGTACGTACGTACGTA')
      expect(getWaitingBlock()).toBeNull()
      expect(getAssemblyParts()).toEqual([])
      expect(sent).toEqual([])
      expect(toasts).toEqual(['16 bp added to block "Promoter" of "plan".'])
      // the wait was for ONE sequence: the next Add goes to the list again
      await addRangeToAssembly('doc-9', 'src', { start: 0, end: 7 })
      expect(getAssemblyParts().map((p) => p.sequence)).toEqual(['ACGTACGT'])
      expect(sent).toContain(OPEN_CUSTOM_CLONING_EVENT)
    })

    it('a pick of the menu for the block that waits fills it and ends the wait as well', async () => {
      const w = openWindow('plan', ['Promoter', 'CDS'])
      waitForSequence(w.key, 'plan-0')
      await addRangeToBlock('doc-1', 'src', { start: 0, end: 7 }, w.key, 'plan-0')
      expect(getWaitingBlock()).toBeNull()
      // a pick for ANOTHER block leaves the wait where it is
      waitForSequence(w.key, 'plan-0')
      await addRangeToBlock('doc-1', 'src', { start: 0, end: 7 }, w.key, 'plan-1')
      expect(getWaitingBlock()).toEqual({ key: w.key, blockId: 'plan-0' })
    })

    it('while a block waits the entry says where the range goes; afterwards it is the old label again', () => {
      const w = openWindow('plan', ['Promoter', 'CDS'])
      expect(addToCustomCloningLabel()).toBe('Add to Custom cloning')
      waitForSequence(w.key, 'plan-1')
      expect(addToCustomCloningLabel()).toBe('Add to Designer block "CDS" (plan)')
      expect(waitingBlockNames()).toEqual({ designTitle: 'plan', blockName: 'CDS' })
      expect(addToMenuItems(() => undefined, () => undefined).map((i) => i.text)).toEqual(['Add to Designer block "CDS" (plan)', ADD_TO_BLOCK_LABEL])
      cancelWaiting()
      expect(addToCustomCloningLabel()).toBe('Add to Custom cloning')
    })

    it('Cancel ends the wait, and the next Add to Custom cloning goes to the list', async () => {
      const w = openWindow('plan', ['Promoter'])
      waitForSequence(w.key, 'plan-0')
      cancelWaiting()
      await addRangeToAssembly('doc-1', 'src', { start: 0, end: 7 })
      expect(w.design.boxes[0].part).toBeUndefined()
      expect(getAssemblyParts()).toHaveLength(1)
    })

    it('the wait ends with the window of its block, and a wait for a window that is not there is no wait', async () => {
      const w = openWindow('plan', ['Promoter'])
      waitForSequence(w.key, 'plan-0')
      w.unregister()
      expect(getWaitingBlock()).toBeNull()
      waitForSequence('design-404', 'x')
      expect(getWaitingBlock()).toBeNull()
      await addRangeToAssembly('doc-1', 'src', { start: 0, end: 7 })
      expect(getAssemblyParts()).toHaveLength(1)
    })

    it('a block that was deleted while it waited: the range goes to the list, not nowhere, and the wait is over', async () => {
      const w = openWindow('plan', ['Promoter'])
      waitForSequence(w.key, 'plan-0')
      // the window removes the block (the real one clears the wait itself; here the fill finds it gone)
      const gone = registerDesignTarget({ design: () => ({ designVersion: 1, title: 'x', boxes: [] }), fill: () => false })
      waitForSequence(gone.key, 'plan-0')
      await addRangeToAssembly('doc-1', 'src', { start: 0, end: 7 })
      expect(getWaitingBlock()).toBeNull()
      expect(getAssemblyParts().map((p) => p.sequence)).toEqual(['ACGTACGT'])
    })
  })
})
