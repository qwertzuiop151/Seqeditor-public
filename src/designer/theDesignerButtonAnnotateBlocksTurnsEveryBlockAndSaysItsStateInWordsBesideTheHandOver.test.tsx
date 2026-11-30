// Issue #219 (29.11.2026, his wish: one button instead of a tick for every single block). The Designer window shows the button "Annotate blocks" in its title bar, directly before "Send to Custom cloning": a
// click turns the name annotation of every block that holds a sequence off or on in ONE edit, the switch of a single block (its edit row) is the exception and changes the word to "some", and a click on "some"
// brings every block to on. The stand-in for the Sequence View keeps OVE out of the node test (as in the test of the view under the blocks).
import { createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { memoryStorage } from '../enzymes/localStorageMock'
import { mount, settled } from '../workspace/headlessDomForComponentTests'
import { dom, everyNode, type ShimNode } from '../workspace/headlessDomNodesForComponentTests'
import DesignEditor from './DesignEditor'
import { blockPartOf } from './blockPart'
import { fillBox, makeBox } from './designModel'
import type { Design } from './designTypes'

vi.mock('../enzymes/EmbeddedSequenceView', () => ({ default: () => null }))

/** Three blocks: Promoter and CDS hold a sequence, Linker holds none. */
const design = (): Design => {
  let d: Design = { designVersion: 1, title: 'plan', boxes: [makeBox({ id: 'a', name: 'Promoter', color: '#7FB2E5' }), makeBox({ id: 'b', name: 'CDS', color: '#8FCB9B' }), makeBox({ id: 'c', name: 'Linker', color: '#E5B25D' })] }
  d = fillBox(d, 'a', blockPartOf({ name: 'x', sequence: 'GGATCCTTTA', source: 'p: 1-10' }))
  return fillBox(d, 'b', blockPartOf({ name: 'x', sequence: 'TTTAGGATCC', source: 'p: 11-20' }))
}
const blockNode = (name: string): ShimNode => everyNode(dom.document.body).find((n) => (n.attributes?.title ?? '').startsWith(name + '\n'))!
const select = (name: string) =>
  settled(() => {
    dom.fire(blockNode(name), 'mousedown', { button: 0, clientX: 0, clientY: 0 })
    dom.fire(dom.document, 'mouseup', { button: 0 })
  })
const buttons = () => everyNode(dom.document.body).filter((n) => n.tagName === 'BUTTON')
const allButton = (): ShimNode => buttons().find((n) => n.attributes?.['data-annotate-state'] !== undefined)!
const switches = () => everyNode(dom.document.body).filter((n) => n.tagName === 'INPUT' && n.attributes?.type === 'checkbox')

describe('the Designer window', () => {
  let mounted: { unmount: () => Promise<void> } | null = null
  let last: Design | null
  beforeEach(async () => {
    last = null
    vi.stubGlobal('localStorage', memoryStorage(new Map()))
    vi.stubGlobal('HTMLElement', class {})
    mounted = await mount(createElement(DesignEditor, { initialDesign: design(), onChange: (d: Design) => void (last = d) }))
  })
  afterEach(async () => {
    await mounted?.unmount()
    mounted = null
    vi.unstubAllGlobals()
  })
  const press = () => settled(() => void dom.fire(allButton(), 'click'))
  const flags = () => last!.boxes.map((b) => b.unmarked)
  // the click of a browser flips the box before it reports it
  const tick = (box: ShimNode) =>
    settled(() => {
      box.type = 'checkbox'
      box.checked = !box.checked
      dom.fire(box, 'click')
    })

  it('shows "Annotate blocks: on" in the title bar, directly before "Send to Custom cloning", with the tooltip that says what it does', () => {
    expect(allButton().textContent).toBe('Annotate blocks: on')
    expect(allButton().attributes?.title).toBe('Turns the feature named after each block on or off for all blocks at once; blocks added later follow the setting, and the switch of a single block is the exception.')
    const texts = buttons().map((n) => n.textContent)
    expect(texts.indexOf('Annotate blocks: on')).toBeGreaterThan(-1)
    expect(texts.indexOf('Send to Custom cloning')).toBe(texts.indexOf('Annotate blocks: on') + 1)
  })

  it('a click turns every block that holds a sequence off in ONE edit, sets the setting of the design, and the placeholder carries no switch', async () => {
    await press()
    expect(allButton().textContent).toBe('Annotate blocks: off')
    expect(flags()).toEqual([true, true, undefined])
    expect(last!.annotateBlocks).toBe(false)
  })

  it('a second click turns every block on again and the design is the one it was', async () => {
    await press()
    await press()
    expect(allButton().textContent).toBe('Annotate blocks: on')
    expect(flags()).toEqual([undefined, undefined, undefined])
    expect(last).not.toHaveProperty('annotateBlocks')
  })

  it('the switch of a single block is the exception: after "off" it reads "some", and a click on "some" turns every block on', async () => {
    await press()
    await select('Promoter')
    expect(switches().map((s) => !!s.checked)).toEqual([false]) // the edit row of the selected block: its switch is off
    await tick(switches()[0])
    expect(flags()).toEqual([undefined, true, undefined])
    expect(allButton().textContent).toBe('Annotate blocks: some')
    expect(last!.annotateBlocks).toBe(false) // the setting is as the button left it
    await press()
    expect(allButton().textContent).toBe('Annotate blocks: on')
    expect(flags()).toEqual([undefined, undefined, undefined])
  })

  it('switching one block off by its own switch reads "some" while the setting stays on', async () => {
    await select('CDS')
    await tick(switches()[0])
    expect(flags()).toEqual([undefined, true, undefined])
    expect(allButton().textContent).toBe('Annotate blocks: some')
    expect(last).not.toHaveProperty('annotateBlocks')
  })
})
