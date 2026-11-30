// UI prototype R61, PCR window: of the buttons of a module only the ONE next required step is blue, and the blue moves with the state. Per state of the real frame (mounted on the DOM stand-in)
// the buttons that carry the blue of the main action are read, ALL of them (the chosen button of a toggle is the pressed one, not blue: src/ui/segmentButton.ts, #61):
//   Suggested, no list ........ Add oligo table…            Suggested, pairs found ..... Open in Manual
//   Suggested, no pair ........ Design primers for this region   no region ............... Use selection of <construct>
//   Design, no list file ...... Add oligo table… (in the row)    Design, list chosen ........ Number oligos
//   Design, oligos numbered ... Add to oligo tables             Design, all in the list ..... none
//   Manual ..................... none (the step is typing in the field, which is not a button)
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import '../../workspace/headlessDomDeclaresTheInputEvent'
import { mount, settled } from '../../workspace/headlessDomForComponentTests'
import type { ReactElement } from 'react'
import PcrWorkbenchView, { type PcrPayload } from './PcrWorkbenchView'
import { dnaFromLowBits, rc } from '../cloning/cloningTestSequences'
import { dom, everyNode, type ShimNode } from '../../workspace/headlessDomNodesForComponentTests'
import { listOf } from '../../io/oligoTablesApiForTests'
import type { StoredOligoTable } from '../../io/oligoTableStore'

const store = vi.hoisted(() => ({ lists: [] as unknown[], oligos: [] as { name: string; sequence: string }[], renamed: false }))
vi.mock('../../io/useOligoTables', () => ({
  useOligoTables: () => ({
    get tables() { return store.lists },
    merged: { get oligos() { return store.oligos } },
    reading: false,
    busy: false,
    refreshFiles: async () => store.lists,
    addFiles: async () => undefined,
    addFolder: async () => undefined,
    rescan: async () => undefined,
    removeTable: () => undefined,
    toggleTable: () => undefined,
    clear: () => undefined,
  }),
}))
vi.mock('./PairSequenceView', () => ({ default: () => null }))
vi.mock('./liveRegion', async (importOriginal) => ({ ...(await importOriginal<typeof import('./liveRegion')>()), readLiveRegion: async () => ({ region: { start: 1000, end: 1100 } }) }))
Object.defineProperty(dom.Element.prototype, 'options', { get(this: ShimNode) { return this.childNodes.filter((c) => c.tagName === 'OPTION') }, configurable: true })

const button = (label: string): ShimNode | undefined => everyNode(dom.document.body).find((n) => n.tagName === 'BUTTON' && (n.attributes?.['aria-label'] === label || n.textContent === label))
const click = (label: string) => settled(() => void dom.fire(button(label)!, 'click'))
/** The visible text of EVERY button that carries the blue of the main action. None is left out: the chosen button of a toggle (Suggested / Manual / Design, Circular / Linear, a list tile) is the pressed one, never blue. */
const blue = () =>
  everyNode(dom.document.body)
    .filter((n) => n.tagName === 'BUTTON' && (n.attributes?.class ?? '').includes('bp3-intent-primary'))
    .map((n) => n.textContent)

const mounted: Array<{ unmount: () => Promise<void> }> = []
beforeEach(() => {
  store.lists = []
  store.oligos = []
  dom.window.toastr = { warning: () => undefined }
})
afterEach(async () => {
  for (const m of mounted.splice(0)) await m.unmount()
})
const show = async (element: ReactElement) => void mounted.push(await mount(element))
const T = dnaFromLowBits(3000, 7)
const REGION = { start: 1000, end: 1100 }
const frame = (payload: Partial<PcrPayload> = {}) => <PcrWorkbenchView payload={{ sequence: T, circular: false, docTitle: 'pDC011.sbd', editorName: 'pcr-blue-test', ...payload }} api={{} as never} />
const list = (name: string): StoredOligoTable => listOf(name, 2)

describe('the blue in the PCR window, state by state', () => {
  it('Suggested with no list: the way to add one', async () => {
    await show(frame({ region: REGION }))
    expect(blue()).toEqual(['Add oligo table…'])
  })

  it('Suggested with a list and a pair: the action that takes the pair on', async () => {
    store.lists = [list('lab.xlsx')]
    store.oligos = [
      { name: 'oF1', sequence: T.slice(100, 124) },
      { name: 'oR1', sequence: rc(T.slice(1500, 1524)) },
    ]
    await show(frame({ region: REGION }))
    expect(blue()).toEqual(['Open in Manual'])
  })

  it('Suggested with a list and no pair that fits: the Design view, which needs no list', async () => {
    store.lists = [list('lab.xlsx')]
    store.oligos = [{ name: 'oF1', sequence: T.slice(100, 124) }]
    await show(frame({ region: REGION }))
    expect(blue()).toEqual(['Design primers for this region'])
  })

  it('without a region: the button that takes the selection', async () => {
    await show(frame())
    await click('Suggested')
    expect(blue()).toEqual(['Use selection of pDC011.sbd'])
  })

  it('Manual: no button of the main action (the step is typing in the field), in the empty reaction', async () => {
    await show(frame())
    expect(blue()).toEqual([])
  })

  it('Design: without a list file the blue is on the way to the list, and the buttons that write into it are ordinary', async () => {
    await show(frame({ region: REGION }))
    await click('Design')
    expect(blue()).toEqual(['Add oligo table…'])
    for (const label of ['Number oligos', 'Copy', 'Add to oligo tables']) expect(button(label)?.attributes?.class ?? '').not.toContain('bp3-intent-primary')
  })

  it('Design: with the one list taken (nothing numbered yet) the blue is on Number oligos, and on it alone', async () => {
    store.lists = [list('lab.xlsx')]
    await show(frame({ region: REGION }))
    await click('Design')
    expect(blue()).toEqual(['Number oligos'])
    expect(button('Copy')?.attributes?.class ?? '').not.toContain('bp3-intent-primary')
  })

  // The overlap of the two prototypes (combined branch): the toggles of this window are the shared segment buttons (src/ui/segmentButton.ts), so the chosen one is the pressed button and the
  // blue stays free for the one next step.
  it('the chosen option of the source toggle and of the topology toggle is the pressed button, never blue', async () => {
    await show(frame({ region: REGION }))
    const cls = (label: string) => button(label)?.attributes?.class ?? ''
    expect(cls('Suggested')).toBe('bp3-button bp3-small app-segment bp3-active')
    expect(cls('Manual')).toBe('bp3-button bp3-small app-segment')
    expect(cls('Circular')).toBe('bp3-button bp3-small app-segment bp3-active') // a PCR always starts circular (TopologyToggle)
    expect(cls('Linear')).toBe('bp3-button bp3-small app-segment')
    await click('Linear')
    expect(cls('Linear')).toBe('bp3-button bp3-small app-segment bp3-active')
    expect(cls('Circular')).toBe('bp3-button bp3-small app-segment')
    await click('Design')
    expect(cls('Design')).toBe('bp3-button bp3-small app-segment bp3-active')
    expect(cls('Suggested')).toBe('bp3-button bp3-small app-segment')
    expect(blue()).toEqual(['Add oligo table…']) // two toggles pressed, one blue
  })
})
