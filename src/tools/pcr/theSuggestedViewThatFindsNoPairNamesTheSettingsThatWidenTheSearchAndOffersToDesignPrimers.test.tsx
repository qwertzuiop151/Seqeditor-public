// UI prototype P6: "No pair of oligos gives a product of up to 500 bp that contains the region." was the whole answer of the Suggested view when nothing fits. Now the view says which
// settings widen the search (the match setting only while it is the narrow one) and the blue button leads to the Design view, which needs no oligo of the lists. The real view is mounted on the DOM stand-in
// (workspace/headlessDomForComponentTests.ts); the Sequence View is replaced, as in the other tests of this view.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount } from '../../workspace/headlessDomForComponentTests'
import type { ReactElement } from 'react'
import RegionPairsPanel from './RegionPrimersView'
import { noPairAdvice } from './pcrWorkbench'
import { dnaFromLowBits, rc } from '../cloning/cloningTestSequences'
import { listOf, oligoTablesApi } from '../../io/oligoTablesApiForTests'
import { dom, everyNode, pageText, click } from '../../workspace/headlessDomNodesForComponentTests'

vi.mock('./PairSequenceView', async () => {
  const { createElement } = await import('react')
  return { default: () => createElement('div', { 'data-sequence-view': '' }) }
})

const mounted: Array<{ unmount: () => Promise<void> }> = []
afterEach(async () => {
  for (const m of mounted.splice(0)) await m.unmount()
})
const show = async (element: ReactElement) => {
  const m = await mount(element)
  mounted.push(m)
  return m
}

const T = dnaFromLowBits(3000, 7)
const REGION = { start: 1000, end: 1100 }
// one forward and one reverse oligo, cut from the template: their product is about 1.4 kb, far above a 500 bp limit
const OLIGOS = [
  { name: 'oF1', sequence: T.slice(100, 124) },
  { name: 'oR1', sequence: rc(T.slice(1500, 1524)) },
]
const view = (over: Partial<Parameters<typeof RegionPairsPanel>[0]> = {}, onDesign = () => undefined) => (
  <RegionPairsPanel
    sequence={T}
    region={REGION}
    editorName="no-pair-test"
    features={{}}
    primers={{}}
    circular
    k={12}
    tableOligos={OLIGOS}
    mode="full"
    maxProduct={500}
    onOpenInManual={() => undefined}
    tables={oligoTablesApi([listOf('lab.xlsx', 2)])}
    onDesign={onDesign}
    {...over}
  />
)
const designButton = () => everyNode(dom.document.body).find((n) => n.tagName === 'BUTTON' && n.textContent === 'Design primers for this region')

describe('the advice of the Suggested view when no pair fits', () => {
  // the view that needs no list is the blue button beside the sentence, so the sentence only states what widens the search
  it('names the two settings that widen the search while the match is the narrow one', () => {
    expect(noPairAdvice('full')).toBe('A larger “Product up to” value, or “Match” set to “Full length + 3′-anchored”, widens the search.')
  })

  it('leaves the match setting out once it is the wide one (there is nothing left to switch)', () => {
    expect(noPairAdvice('anchored3')).toBe('A larger “Product up to” value widens the search.')
  })
})

describe('the Suggested view that finds no pair', () => {
  it('keeps the finding, adds the advice, and shows the Design button as the one blue button', async () => {
    await show(view())
    expect(pageText()).toContain('No pair of oligos gives a product of up to 500 bp that contains the region.')
    expect(pageText()).toContain(noPairAdvice('full'))
    const button = designButton()
    expect(button).toBeTruthy()
    expect(button!.attributes?.class ?? '').toContain('bp3-intent-primary')
  })

  it('pressing it switches the window to the Design view', async () => {
    const calls: string[] = []
    await show(view({}, () => void calls.push('design')))
    click(designButton()!)
    expect(calls).toEqual(['design'])
  })

  it('shows nothing of this when pairs are found', async () => {
    await show(view({ maxProduct: 100000 }))
    expect(pageText()).not.toContain('No pair of oligos')
    expect(designButton()).toBeUndefined()
  })
})
