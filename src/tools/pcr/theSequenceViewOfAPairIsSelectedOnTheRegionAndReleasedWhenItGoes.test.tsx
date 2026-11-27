// The Sequence View of a primer pair (RegionSequenceCard) hands the real OVE Sequence View the stretch of the product and writes the selected region into it. It is an editor of its own: its state has to be
// released when the view goes (otherwise every pair that was ever chosen leaves an editor state behind), it is read-only, and it is selected without taking the keyboard focus. embeddedViewHost.test.ts
// pins the function that releases and the name; here the card is mounted and what it hands to the view and to the one selection writer is read. Only the two modules that load OVE are replaced,
// by recorders of what they are given.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '../../workspace/headlessDomForComponentTests'
import { EmbeddedViewHostContext } from '../../enzymes/embeddedViewHost'
import RegionSequenceCard from './RegionSequenceCard'
import type { PairMap } from './regionMapData'

const seen = vi.hoisted(() => ({ views: [] as Record<string, unknown>[], selections: [] as unknown[][] }))
vi.mock('../../enzymes/EmbeddedSequenceView', () => ({
  default: (props: Record<string, unknown>) => {
    seen.views.push(props)
    return null
  },
}))
vi.mock('../../map/selection', () => ({
  setMapSelection: (...args: unknown[]) => void seen.selections.push(args),
}))

const mapData = { sequenceData: { name: 'PCR product', sequence: 'ACGT', circular: false, features: [], primers: [] }, region: { start: 12, end: 88 }, before: 3, after: 4 } as unknown as PairMap
const mounted: Array<{ unmount: () => Promise<void> }> = []
beforeEach(() => {
  seen.views.length = 0
  seen.selections.length = 0
})
afterEach(async () => {
  for (const m of mounted.splice(0)) await m.unmount()
})

describe('the Sequence View of a pair', () => {
  it('is the real view, fed with the stretch of the product, read-only in effect (no enzymes), as tall as its rows need, and released when it goes', async () => {
    mounted.push(await mount(<RegionSequenceCard viewName="pcr-pcrseq" mapData={mapData} />))
    const view = seen.views.at(-1)!
    expect(view.sequenceData).toBe(mapData.sequenceData)
    expect(view.enzymeNames).toEqual([])
    expect(view.height).toBe('fit')
    expect(view.fitUncapped).toBe(true)
    expect(view.releaseOnUnmount).toBe(true) // the editor state of a pair that is no longer shown does not stay behind
  })

  it('takes the height that was made by hand', async () => {
    mounted.push(await mount(<RegionSequenceCard viewName="pcr-pcrseq" mapData={mapData} height={321} />))
    expect(seen.views.at(-1)!.height).toBe(321)
  })

  it('is named after the window it is mounted in, and the region is selected in THAT editor, through the one selection writer, without taking the focus', async () => {
    mounted.push(
      await mount(
        <EmbeddedViewHostContext.Provider value="doc-7">
          <RegionSequenceCard viewName="pcr-pcrseq" mapData={mapData} />
        </EmbeddedViewHostContext.Provider>,
      ),
    )
    expect(seen.views.at(-1)!.viewName).toBe('doc-7-pcr-pcrseq')
    expect(seen.selections).toEqual([[12, 88, 'doc-7-pcr-pcrseq', { noFocus: true }]])
  })

  it('shows nothing and selects nothing while there is no pair', async () => {
    mounted.push(await mount(<RegionSequenceCard viewName="pcr-pcrseq" mapData={null} />))
    expect(seen.views.at(-1)!.sequenceData).toBeNull()
    expect(seen.selections).toEqual([])
  })
})
