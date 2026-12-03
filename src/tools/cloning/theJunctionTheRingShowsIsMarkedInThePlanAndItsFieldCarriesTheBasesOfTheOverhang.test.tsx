// The junction the ring of the parts shows (the seam that is picked or pointed at) is marked in the plan (shownJunction.ts, JunctionLines.tsx): the frame of ITS row has a light ground and a bar at its left edge and
// nothing else changes; the title of a junction row begins with a field that carries the bases of the overhang (the look of the field on the ring, stronger while the junction is shown), and a pick of the seam
// asks that row to come into view. Mounted on the DOM stand-in (headlessDomForComponentTests.ts); what the page shows is measured in dev/harness/ui-review-custom-cloning-ring-states.mjs.
import { createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount, settled } from '../../workspace/headlessDomForComponentTests'
import { dom, everyNode, type ShimNode } from '../../workspace/headlessDomNodesForComponentTests'
import { RowFrame, RowTitle } from './JunctionLines'
import { getShownJunction, revealJunction, setShownJunction } from './shownJunction'

const marked = () => everyNode(dom.document.body).filter((n) => n.attributes?.['data-shown-junction'] === 'true')

describe('the row of the junction the ring shows', () => {
  let mounted: { unmount: () => Promise<void> } | null = null
  const scrolled: unknown[] = []
  beforeEach(async () => {
    vi.stubGlobal('HTMLElement', class {})
    scrolled.length = 0
    ;(dom.Element.prototype as { scrollIntoView?: unknown }).scrollIntoView = function (this: ShimNode, options: unknown) {
      scrolled.push({ row: this.attributes?.['data-row'], options })
    }
    setShownJunction(null)
    mounted = await mount(
      createElement(
        'div',
        null,
        createElement(RowFrame, { afterPart: 0, children: createElement('span', { 'data-row': 'first' }) }),
        createElement(RowFrame, { afterPart: 1, children: createElement('span', { 'data-row': 'second' }) }),
        createElement(RowFrame, { afterPart: undefined, children: createElement('span', { 'data-row': 'no junction' }) }),
      ),
    )
  })
  afterEach(async () => {
    setShownJunction(null)
    await mounted?.unmount()
    mounted = null
    vi.unstubAllGlobals()
  })

  it('marks no row while no seam is shown', () => {
    expect(getShownJunction()).toBe(null)
    expect(marked()).toEqual([])
  })

  it('marks the row of the junction after the shown part, only that one, and takes the mark away again', async () => {
    await settled(() => setShownJunction(1))
    expect(marked().length).toBe(1)
    expect(everyNode(marked()[0]).some((n) => n.attributes?.['data-row'] === 'second')).toBe(true)
    await settled(() => setShownJunction(0))
    expect(marked().length).toBe(1)
    expect(everyNode(marked()[0]).some((n) => n.attributes?.['data-row'] === 'first')).toBe(true)
    await settled(() => setShownJunction(null))
    expect(marked()).toEqual([])
  })

  it('never marks a row that follows no part of the list (a junction inside a carried run)', async () => {
    await settled(() => setShownJunction(2))
    expect(marked()).toEqual([])
  })

  it('asks the row of a picked seam to come into view, and no other row', async () => {
    await settled(() => revealJunction(1))
    expect(scrolled).toEqual([{ row: undefined, options: { block: 'nearest', behavior: 'smooth' } }])
    await settled(() => revealJunction(0))
    expect(scrolled.length).toBe(2)
    await settled(() => revealJunction(7)) // no row follows part 7
    expect(scrolled.length).toBe(2)
  })

  it('does not scroll a row that mounts after the request was made', async () => {
    await settled(() => revealJunction(1))
    scrolled.length = 0
    const late = await mount(createElement(RowFrame, { afterPart: 1, children: createElement('span') }))
    expect(scrolled).toEqual([])
    await late.unmount()
  })
})

describe('the title of a junction row', () => {
  let mounted: { unmount: () => Promise<void> } | null = null
  beforeEach(() => {
    vi.stubGlobal('HTMLElement', class {})
    setShownJunction(null)
  })
  afterEach(async () => {
    setShownJunction(null)
    await mounted?.unmount()
    mounted = null
    vi.unstubAllGlobals()
  })
  const field = () => everyNode(dom.document.body).find((n) => n.attributes?.['data-junction-plan-pill'] !== undefined)
  // the stand-in keeps an inline style as a plain object of what react-dom wrote
  const borderOf = (n: ShimNode) => String((n as unknown as { style: { border?: string } }).style.border ?? '')

  it('begins with a field that carries the bases of the overhang, and the parts it joins and the note follow', async () => {
    mounted = await mount(createElement(RowTitle, { title: 'P1 | P2', note: 'overhang, BsaI', pill: 'ACAC', afterPart: 0 }))
    expect(field()?.textContent).toBe('ACAC')
    expect(field()?.attributes?.['data-junction-plan-pill']).toBe('0')
    expect(dom.document.body.textContent).toBe('ACACP1 | P2overhang, BsaI')
  })

  it('names an overlap by its length', async () => {
    mounted = await mount(createElement(RowTitle, { title: 'P1 | P2', note: 'overlap', pill: '24 nt', afterPart: 0 }))
    expect(field()?.textContent).toBe('24 nt')
  })

  it('has no field on the row of a part made by overlap extension', async () => {
    mounted = await mount(createElement(RowTitle, { title: 'P3', note: 'overlap extension, assembled from 4 oligos, 120 bp', pill: null, afterPart: undefined }))
    expect(field()).toBeUndefined()
  })

  it('draws the field stronger while the ring shows its junction: a white border of 2 px, otherwise 1.6 px of the quiet one', async () => {
    mounted = await mount(createElement(RowTitle, { title: 'P1 | P2', note: 'overhang, BsaI', pill: 'ACAC', afterPart: 0 }))
    expect(borderOf(field() as ShimNode)).toBe('1.6px solid #d4dbe6')
    await settled(() => setShownJunction(0))
    expect(borderOf(field() as ShimNode)).toBe('2px solid #ffffff')
    await settled(() => setShownJunction(1)) // another junction: this field is quiet again
    expect(borderOf(field() as ShimNode)).toBe('1.6px solid #d4dbe6')
  })
})
