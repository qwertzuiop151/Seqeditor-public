// Issue #219 (29.11.2026): the selected block that holds a sequence shows it in the lower part of the Designer window, in the real Sequence View (the embedded view, here replaced by a stand-in that keeps the
// props it is handed: the real one needs OVE and its stylesheet); a block without a sequence shows nothing there, not even a sentence; the divider above the view is the app's one grip, laid across the window,
// and the height is a remembered wish. What needs real layout and the real OVE (the bases drawn, the drag of the divider) is checked in the packaged build (dev/harness/ui-review-designer-to-assembly-steps.mjs).
import { createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { memoryStorage } from '../enzymes/localStorageMock'
import { mount, settled } from '../workspace/headlessDomForComponentTests'
import { dom, everyNode, pageText, type ShimNode } from '../workspace/headlessDomNodesForComponentTests'
import DesignEditor, { SEQUENCE_VIEW_GRIP_TOOLTIP } from './DesignEditor'
import { blockPartOf } from './blockPart'
import { fillBox, makeBox } from './designModel'
import { SEQUENCE_VIEW_HEIGHT_KEY } from './designerSequenceViewSize'
import type { Design } from './designTypes'

interface ViewProps {
  viewName: string
  sequenceData: { sequence: string; features: { name: string }[]; primers: unknown[] } | null
  height: number
  enzymeNames: string[]
  releaseOnUnmount?: boolean
}
const views = vi.hoisted(() => ({ last: null as unknown, count: 0, unmounted: 0 }))
vi.mock('../enzymes/EmbeddedSequenceView', async () => {
  const { useEffect } = await import('react')
  return {
    default: (props: unknown) => {
      views.last = props
      views.count++
      useEffect(() => () => void views.unmounted++, [])
      return null
    },
  }
})

const lastView = () => views.last as ViewProps | null
/** The view arrives with the first render of the stand-in (it is loaded lazily): wait for that, not for a fixed time; a cold module cache needs longer than a few milliseconds (this file failed on a cold start with a wait of 20 ms). */
const waitFor = (done: () => boolean) =>
  settled(async () => {
    for (let i = 0; i < 300 && !done(); i++) await new Promise((r) => setTimeout(r, 10))
  })
const viewArrives = () => waitFor(() => lastView() !== null)
const design = (): Design => {
  let d: Design = { designVersion: 1, title: 'plan', boxes: [makeBox({ id: 'a', name: 'Promoter', color: '#7FB2E5' }), makeBox({ id: 'b', name: 'CDS', color: '#8FCB9B', direction: 'reverse' })] }
  d = fillBox(d, 'a', blockPartOf({ name: 'x', sequence: 'GGATCCTTTA', source: 'p: 1-10', annotations: [{ name: 'tail', type: 'misc_feature', start: 6, end: 9, strand: 1, qualifiers: {} }] }))
  return fillBox(d, 'b', blockPartOf({ name: 'x', sequence: 'GGATCCTTTA', source: 'p: 1-10', annotations: [{ name: 'tail', type: 'misc_feature', start: 6, end: 9, strand: 1, qualifiers: {} }] }))
}
const blockNode = (name: string): ShimNode => everyNode(dom.document.body).find((n) => (n.attributes?.title ?? '').startsWith(name + '\n'))!
const select = (name: string) =>
  settled(() => {
    dom.fire(blockNode(name), 'mousedown', { button: 0, clientX: 0, clientY: 0 })
    dom.fire(dom.document, 'mouseup', { button: 0 })
  })
const pane = () => everyNode(dom.document.body).find((n) => n.attributes && 'data-block-sequence-pane' in n.attributes)

describe('the Designer window', () => {
  const store = new Map<string, string>()
  let mounted: { unmount: () => Promise<void> } | null = null
  beforeEach(() => {
    store.clear()
    views.last = null
    views.count = 0
    views.unmounted = 0
    vi.stubGlobal('localStorage', memoryStorage(store))
    vi.stubGlobal('HTMLElement', class {})
  })
  afterEach(async () => {
    await mounted?.unmount()
    mounted = null
    vi.unstubAllGlobals()
  })
  const open = async (initial: Design) => {
    mounted = await mount(createElement(DesignEditor, { initialDesign: initial }))
  }

  it('shows nothing under the blocks while no block is selected', async () => {
    await open(design())
    expect(pane()).toBeUndefined()
    expect(lastView()).toBeNull()
  })

  it('a block that holds a sequence, once selected, shows it in the view: the bases as the design uses them, the annotations of the part, no cut sites, released with the pane', async () => {
    await open(design())
    await select('Promoter')
    await viewArrives()
    expect(pane()).toBeDefined()
    const v = lastView()!
    expect(v.sequenceData?.sequence).toBe('GGATCCTTTA')
    expect(v.sequenceData?.features.map((f) => f.name)).toEqual(['tail'])
    expect(v.enzymeNames).toEqual([])
    expect(v.releaseOnUnmount).toBe(true)
    expect(v.viewName).toBe('design-block-view')
  })

  it('a reversed block shows the reverse strand, and the view follows the selection to another block', async () => {
    await open(design())
    await select('Promoter')
    await viewArrives()
    await select('CDS')
    await waitFor(() => lastView()?.sequenceData?.sequence === 'TAAAGGATCC')
    expect(lastView()!.sequenceData?.sequence).toBe('TAAAGGATCC')
  })

  it('a block without a sequence shows nothing there: no view, no pane, no sentence; and the view goes when the selection goes to it', async () => {
    const d = design()
    d.boxes.push(makeBox({ id: 'c', name: 'Linker', color: '#E5B25D' }))
    await open(d)
    await select('Promoter')
    await viewArrives()
    expect(pane()).toBeDefined()
    const unmountedBefore = views.unmounted
    await select('Linker')
    expect(pane()).toBeUndefined()
    expect(views.unmounted).toBeGreaterThan(unmountedBefore)
    expect(pageText()).not.toMatch(/no sequence|empty|select a block/i)
  })

  it('has a divider above the view, the one grip of the app laid across the window, with its tooltip', async () => {
    await open(design())
    await select('Promoter')
    const grip = everyNode(dom.document.body).find((n) => n.attributes?.title === SEQUENCE_VIEW_GRIP_TOOLTIP)
    expect(grip).toBeDefined()
    expect(SEQUENCE_VIEW_GRIP_TOOLTIP).toBe('Drag to change the size of the sequence view')
  })

  it('takes a remembered height as the height of the view (the window is not measured on the stand-in, so the wish stands as it is)', async () => {
    store.set(SEQUENCE_VIEW_HEIGHT_KEY, '321')
    await open(design())
    await select('Promoter')
    await viewArrives()
    expect(lastView()!.height).toBe(321)
  })

  it('with nothing remembered the view has the fixed height of an unmeasured window', async () => {
    await open(design())
    await select('Promoter')
    await viewArrives()
    expect(lastView()!.height).toBe(300)
  })
})
