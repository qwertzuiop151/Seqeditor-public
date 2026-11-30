// UI prototype P3: PCR started WITHOUT a selected region greyed Suggested and Design (the reason in a tooltip only), opened on Manual and was 85 % blank: the two views that carry the
// value of the window were gated by a step that had to be done BEFORE starting the module. Now they can be chosen at any time; without a region they say what to do and the blue button "Use selection of
// <construct>" takes the range that is selected on the construct's map now. The real frame is mounted on the DOM stand-in (workspace/headlessDomForComponentTests.ts); the oligo tables and the live
// selection (an OVE store, which node cannot load) are replaced.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import '../../workspace/headlessDomDeclaresTheInputEvent'
import { mount, settled } from '../../workspace/headlessDomForComponentTests'
import type { ReactElement } from 'react'
import PcrWorkbenchView, { type PcrPayload } from './PcrWorkbenchView'
import { chooseLiveRegion } from './liveRegion'
import { dnaFromLowBits } from '../cloning/cloningTestSequences'
import { dom, everyNode, pageText, type ShimNode } from '../../workspace/headlessDomNodesForComponentTests'

const live = vi.hoisted(() => ({ answer: { region: { start: 1000, end: 1100 } } as { region: { start: number; end: number } } | { reason: string }, asked: [] as string[] }))
vi.mock('./liveRegion', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./liveRegion')>()),
  readLiveRegion: async (editorName: string) => {
    live.asked.push(editorName)
    return live.answer
  },
}))
vi.mock('../../io/useOligoTables', () => {
  const api = { merged: { oligos: [] as unknown[] }, tables: [], reading: false, files: [], refreshFiles: async () => undefined }
  return { useOligoTables: () => api }
})
vi.mock('./PairSequenceView', () => ({ default: () => null }))
Object.defineProperty(dom.Element.prototype, 'options', { get(this: ShimNode) { return this.childNodes.filter((c) => c.tagName === 'OPTION') }, configurable: true })

const button = (label: string): ShimNode | undefined => everyNode(dom.document.body).find((n) => n.tagName === 'BUTTON' && (n.attributes?.['aria-label'] === label || n.textContent === label))
const click = (label: string) => settled(() => void dom.fire(button(label)!, 'click'))
const isDisabled = (n: ShimNode | undefined) => !!n && (n.attributes?.disabled !== undefined || (n as unknown as { disabled?: boolean }).disabled === true)

const mounted: Array<{ unmount: () => Promise<void> }> = []
const toasts: string[] = []
beforeEach(() => {
  live.answer = { region: { start: 1000, end: 1100 } }
  live.asked.length = 0
  toasts.length = 0
  dom.window.toastr = { warning: (text: string) => void toasts.push(text) }
})
afterEach(async () => {
  for (const m of mounted.splice(0)) await m.unmount()
})
const show = async (element: ReactElement) => void mounted.push(await mount(element))
const T = dnaFromLowBits(3000, 7)
const frame = (payload: Partial<PcrPayload> = {}) => <PcrWorkbenchView payload={{ sequence: T, circular: false, docTitle: 'pDC011.sbd', editorName: 'pcr-region-test', ...payload }} api={{} as never} />

describe('PCR started without a region', () => {
  it('opens on Manual as before, with Suggested and Design open to choose (no longer greyed behind a tooltip)', async () => {
    await show(frame())
    expect(isDisabled(button('Suggested'))).toBe(false)
    expect(isDisabled(button('Design'))).toBe(false)
    expect(pageText()).toContain('Primers (0)') // the Manual view
  })

  it('Suggested without a region says what the views work on, how to get it, and offers the blue button that takes the selection', async () => {
    await show(frame())
    await click('Suggested')
    expect(pageText()).toContain('Suggested and Design require a selected region of the construct.')
    expect(pageText()).toContain('Select a region or feature on the map of pDC011.sbd.')
    const use = button('Use selection of pDC011.sbd')
    expect(use).toBeTruthy()
    expect(use!.attributes?.class ?? '').toContain('bp3-intent-primary')
    expect(pageText()).not.toContain('Searches the oligo tables') // the table comes after the region
  })

  it('Design says the same, and pressing the button takes the range and shows the view with it (the header names the region)', async () => {
    await show(frame())
    await click('Design')
    expect(pageText()).toContain('Suggested and Design require a selected region of the construct.')
    await click('Use selection of pDC011.sbd')
    expect(live.asked).toEqual(['pcr-region-test'])
    expect(pageText()).toContain('1,001-1,101 (101 bp)')
    expect(pageText()).toContain('Primers for the selection (101 bp)')
    expect(pageText()).not.toContain('require a selected region of the construct')
  })

  it('with nothing selected the button says why in a message and the note stays', async () => {
    live.answer = { reason: 'No region is selected in pDC011.sbd. Select a region or feature on its map.' }
    await show(frame())
    await click('Suggested')
    await click('Use selection of pDC011.sbd')
    expect(toasts).toEqual([(live.answer as { reason: string }).reason])
    expect(pageText()).toContain('require a selected region of the construct')
  })

  it('a window that was opened by another module (no construct behind it) cannot read a selection and says where a region comes from', async () => {
    await show(frame({ editorName: undefined }))
    await click('Suggested')
    expect(pageText()).toContain('Start PCR from a selection on the map of a construct.')
    expect(button('Use selection of pDC011.sbd')).toBeUndefined()
  })

  it('started WITH a region it opens on Suggested exactly as before, with no note', async () => {
    await show(frame({ region: { start: 1000, end: 1100 } }))
    expect(pageText()).not.toContain('require a selected region of the construct')
    expect(pageText()).toContain('1,001-1,101 (101 bp)')
  })
})

describe('the range that "Use selection" takes, as one pure answer', () => {
  const sel = { start: 1000, end: 1100 }
  it('the selected range of the construct as it was when PCR started', () => {
    expect(chooseLiveRegion(sel, T, T, 'pDC011.sbd')).toEqual({ region: sel })
    expect(chooseLiveRegion(sel, T.toLowerCase(), T, 'pDC011.sbd')).toEqual({ region: sel }) // the case of the bases does not matter
  })

  it('a range across the origin (start > end) is a valid region', () => {
    expect(chooseLiveRegion({ start: 2950, end: 49 }, T, T, 'pDC011.sbd')).toEqual({ region: { start: 2950, end: 49 } })
  })

  it('no selection, a changed construct, a window that is closed, and a range outside the construct each give their own reason', () => {
    expect(chooseLiveRegion(null, T, T, 'pDC011.sbd')).toEqual({ reason: 'No region is selected in pDC011.sbd. Select a region or feature on its map.' })
    expect(chooseLiveRegion(sel, T + 'A', T, 'pDC011.sbd')).toEqual({ reason: 'pDC011.sbd has changed since PCR was started. Start PCR again.' })
    expect(chooseLiveRegion(sel, undefined, T, 'pDC011.sbd')).toEqual({ reason: 'pDC011.sbd is no longer open. Start PCR from an open construct.' })
    expect('reason' in chooseLiveRegion({ start: 10, end: 5000 }, T, T, 'pDC011.sbd')).toBe(true)
  })
})
