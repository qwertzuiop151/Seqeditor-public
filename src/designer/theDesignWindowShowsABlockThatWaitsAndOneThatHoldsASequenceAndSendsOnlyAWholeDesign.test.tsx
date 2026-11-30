// Issue #219 (29.11.2026): the real Designer window, mounted on the DOM stand-in (headlessDomForComponentTests.ts). A sequence that reaches a block from outside (the menu of a
// sequence window, or the Add to Custom cloning that a waiting block takes) is drawn in the block under ITS OWN name; the waiting block says so and Escape or Cancel ends it; the
// window is known to the sequence windows while it is open and no longer when it closes; "Send to Custom cloning" refuses a design with an empty block and names the blocks, and
// hands over a whole one. What needs real layout (the look of the block) is checked in the packaged build (dev/harness/ui-review-designer-to-assembly-*.mjs).
import { createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount, settled } from '../workspace/headlessDomForComponentTests'
import { dom, everyNode, pageText, type ShimNode } from '../workspace/headlessDomNodesForComponentTests'
import { memoryStorage } from '../enzymes/localStorageMock'
import { OPEN_CUSTOM_CLONING_EVENT, getAssemblyParts, resetAssemblyPartsCache } from '../tools/cloning/assemblyParts'
import DesignEditor from './DesignEditor'
import { blockPartOf } from './blockPart'
import { fillDesignBlock, getWaitingBlock, openDesigns, resetDesignTargetsForTest, waitForSequence } from './designBlockTargets'
import { fillBox, makeBox } from './designModel'
import type { Design } from './designTypes'

const part = (sequence: string, source: string) => blockPartOf({ name: 'x', sequence, source })
const design = (): Design => ({
  designVersion: 1,
  title: 'plan',
  boxes: [makeBox({ id: 'a', name: 'Promoter', color: '#7FB2E5' }), makeBox({ id: 'b', name: 'CDS', color: '#8FCB9B' }), makeBox({ id: 'c', name: 'Terminator', color: '#E5B25D' })],
})
const buttonWith = (label: string): ShimNode | undefined => everyNode(dom.document.body).find((n) => n.tagName === 'BUTTON' && n.textContent === label)
const root = (): ShimNode => everyNode(dom.document.body).find((n) => n.tagName === 'DIV' && n.attributes?.tabindex !== undefined)!

describe('the Designer window with sequences in its blocks', () => {
  const store = new Map<string, string>()
  const mounted: Array<{ unmount: () => Promise<void> }> = []
  let sent: string[]
  let toasts: Array<[string, string]>
  beforeEach(() => {
    store.clear()
    sent = []
    toasts = []
    vi.stubGlobal('localStorage', memoryStorage(store))
    vi.stubGlobal('HTMLElement', class {}) // the stand-in has none: isEditableTarget reads the class (no node of the stand-in is an HTMLElement, so no key is a text entry)
    dom.window.toastr = { success: (m: string, t: string) => void toasts.push([m, t]), warning: (m: string, t: string) => void toasts.push([m, t]) }
    const original = dom.window.dispatchEvent.bind(dom.window)
    vi.spyOn(dom.window, 'dispatchEvent').mockImplementation((e: Event) => {
      sent.push(e.type)
      return original(e)
    })
    resetAssemblyPartsCache()
    resetDesignTargetsForTest()
  })
  afterEach(async () => {
    for (const m of mounted.splice(0)) await m.unmount()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    resetDesignTargetsForTest()
  })

  it('is known to the sequence windows while it is open, and not when it closes (a wait for one of its blocks ends with it)', async () => {
    const m = await mount(createElement(DesignEditor, { initialDesign: design() }))
    expect(openDesigns().map((d) => [d.title, d.blocks.map((b) => b.name)])).toEqual([['plan', ['Promoter', 'CDS', 'Terminator']]])
    const key = openDesigns()[0].key
    waitForSequence(key, 'a')
    await m.unmount()
    expect(openDesigns()).toEqual([])
    expect(getWaitingBlock()).toBeNull()
  })

  it('draws a sequence that arrives from outside in its block, under the name of the block, with its source; the width and the name stay', async () => {
    mounted.push(await mount(createElement(DesignEditor, { initialDesign: design() })))
    const key = openDesigns()[0].key
    expect(pageText()).not.toContain('pDC070: 120-980')
    await settled(() => void fillDesignBlock(key, 'b', part('ACGTACGT', 'pDC070: 120-980')))
    expect(pageText()).toContain('pDC070: 120-980')
    expect(pageText()).toContain('CDS')
    expect(pageText()).not.toContain('pDC070: 120-980pDC070') // once, in one block
    // the block's real length is in its tooltip, not on its face
    const withTitle = everyNode(dom.document.body).find((n) => (n.attributes?.title ?? '').includes('Sequence: 8 bp from pDC070: 120-980'))
    expect(withTitle).toBeDefined()
    expect(pageText()).not.toContain('8 bp')
  })

  it('a block that waits says so and can be cancelled by its button, and by Escape in the window', async () => {
    mounted.push(await mount(createElement(DesignEditor, { initialDesign: design() })))
    const key = openDesigns()[0].key
    await settled(() => waitForSequence(key, 'a'))
    expect(pageText()).toContain('Waiting')
    // only the waiting block carries the word, with a cross that ends the wait
    expect(pageText().match(/Waiting/g)).toHaveLength(1)
    await settled(() => void dom.fire(buttonWith('×'), 'click'))
    expect(getWaitingBlock()).toBeNull()
    expect(pageText()).not.toContain('Waiting')
    await settled(() => waitForSequence(key, 'b'))
    expect(pageText()).toContain('Waiting')
    await settled(() => void dom.fire(root(), 'keydown', { key: 'Escape' }))
    expect(getWaitingBlock()).toBeNull()
    expect(pageText()).not.toContain('Waiting')
  })

  it('Send to Custom cloning refuses a design with an empty block, names it, and leaves Custom cloning alone', async () => {
    mounted.push(await mount(createElement(DesignEditor, { initialDesign: fillBox(design(), 'a', part('ACGTACGT', 'p: 1-8')) })))
    await settled(() => void dom.fire(buttonWith('Send to Custom cloning'), 'click'))
    expect(toasts).toEqual([['Nothing was sent. These blocks hold no sequence: CDS, Terminator.', 'Custom cloning']])
    expect(getAssemblyParts()).toEqual([])
    expect(sent).not.toContain(OPEN_CUSTOM_CLONING_EVENT)
  })

  it('hands a whole design over in design order and asks for the Custom cloning window', async () => {
    let d = design()
    d = fillBox(d, 'a', part('AAAACCCC', 'p: 1-8'))
    d = fillBox(d, 'b', part('GGGGTTTT', 'p: 9-16'))
    d = fillBox(d, 'c', part('ACACACAC', 'p: 17-24'))
    mounted.push(await mount(createElement(DesignEditor, { initialDesign: d })))
    await settled(() => void dom.fire(buttonWith('Send to Custom cloning'), 'click'))
    expect(getAssemblyParts().map((p) => [p.name, p.sequence])).toEqual([['Promoter', 'AAAACCCC'], ['CDS', 'GGGGTTTT'], ['Terminator', 'ACACACAC']])
    expect(sent).toContain(OPEN_CUSTOM_CLONING_EVENT)
  })

  it('the blue button is the one next step: Add block while fresh, Export GenBank once there are blocks, Send to Custom cloning when every block holds a sequence', async () => {
    const m1 = await mount(createElement(DesignEditor, { initialDesign: design(), onExportGenbank: () => undefined }))
    const blue = () => everyNode(dom.document.body).filter((n) => n.tagName === 'BUTTON' && (n.attributes?.class ?? '').includes('bp3-intent-primary')).map((n) => n.textContent)
    expect(blue()).toEqual(['Export GenBank'])
    const key = openDesigns()[0].key
    await settled(() => {
      fillDesignBlock(key, 'a', part('AAAA', 'p: 1-4'))
      fillDesignBlock(key, 'b', part('CCCC', 'p: 5-8'))
    })
    expect(blue()).toEqual(['Export GenBank'])
    await settled(() => void fillDesignBlock(key, 'c', part('GGGG', 'p: 9-12')))
    expect(blue()).toEqual(['Send to Custom cloning'])
    await m1.unmount()
  })
})
