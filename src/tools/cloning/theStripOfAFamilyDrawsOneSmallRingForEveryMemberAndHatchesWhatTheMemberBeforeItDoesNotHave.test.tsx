// The strip of the members of a family (FamilyStrip.tsx, FamilyRing.tsx), mounted on the DOM stand-in (workspace/headlessDomForComponentTests.ts): one small ring for every member, the one on screen framed and
// marked as chosen, a part that the member before it does not have drawn hatched (by shape, not by colour), the arcs to scale (the share of each part in bases), and what a click, the keys and the buttons hand
// to the window. The arcs are checked against the sizes of the parts, read from the path of each arc (the angle it spans), not from the model that draws them.
import { renderToStaticMarkup } from 'react-dom/server'
import { createElement } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount } from '../../workspace/headlessDomForComponentTests'
import { click, dom, everyNode, type ShimNode } from '../../workspace/headlessDomNodesForComponentTests'
import FamilyRing from './FamilyRing'
import FamilyStrip, { type FamilyStripMember, type FamilyStripProps } from './FamilyStrip'

const members: FamilyStripMember[] = [
  { id: 'm1', name: 'Construct 1', parts: [{ id: 'a', name: 'Backbone', bp: 2000 }, { id: 'b', name: 'Module 1', bp: 1000 }, { id: 'c', name: 'Module 2a', bp: 1000 }], changed: new Set<string>() },
  { id: 'm2', name: 'Construct 2', parts: [{ id: 'a', name: 'Backbone', bp: 2000 }, { id: 'b', name: 'Module 1', bp: 1000 }, { id: 'd', name: 'Module 2b', bp: 1000 }], changed: new Set(['d']) },
]
const base: FamilyStripProps = { members, activeId: 'm2', summary: '2 constructs, 12 oligos, 3 fewer than planned individually', renameId: null, onChoose: () => undefined, onAdd: () => undefined, onRename: () => undefined, onRemove: () => undefined, onRenameDone: () => undefined }

/** The angle in radians that an arc path of the ring spans, read from its two ends on the outer circle ("M x y A r r 0 large 1 x y"). */
function spanOf(d: string): number {
  const m = /^M ([\d.-]+) ([\d.-]+) A ([\d.-]+) [\d.-]+ 0 ([01]) 1 ([\d.-]+) ([\d.-]+)/.exec(d)!
  const [x0, y0, r, large, x1, y1] = [m[1], m[2], m[3], m[4], m[5], m[6]].map(Number)
  const c = 48 // the centre of the default size, 96
  let a = Math.atan2(y1 - c, x1 - c) - Math.atan2(y0 - c, x0 - c)
  if (a < 0) a += Math.PI * 2
  void r
  void large
  return a
}

describe('the ring of a member', () => {
  const html = renderToStaticMarkup(createElement(FamilyRing, { parts: members[1].parts, changed: members[1].changed, label: 'Construct 2: 3 parts' }))

  it('is one arc for each part, to scale: a part of half the circle spans half of it', () => {
    const arcs = [...html.matchAll(/<path d="([^"]+)" fill="#2b79c2"/g)].map((m) => m[1])
    expect(arcs).toHaveLength(3)
    const spans = arcs.map(spanOf)
    // 2000 of 4000 bases is half the circle; the other two a quarter each (less the hair between two arcs)
    expect(spans[0] / (Math.PI * 2)).toBeCloseTo(0.5, 1)
    expect(spans[1] / (Math.PI * 2)).toBeCloseTo(0.25, 1)
    expect(spans[2] / (Math.PI * 2)).toBeCloseTo(0.25, 1)
  })

  it('draws a hatched overlay on the part that the member before it does not have, and on no other', () => {
    expect([...html.matchAll(/fill="url\(#famHatch[A-Za-z0-9]+\)"/g)]).toHaveLength(1)
    const none = renderToStaticMarkup(createElement(FamilyRing, { parts: members[0].parts, changed: new Set<string>(), label: 'x' }))
    expect(none).not.toMatch(/url\(#famHatch/)
  })

  it('says what it is to a reader: the name of the member and the number of its parts', () => {
    expect(html).toContain('role="img"')
    expect(html).toContain('aria-label="Construct 2: 3 parts"')
  })
})

let mounted: { unmount: () => Promise<void> } | null = null
afterEach(async () => {
  await mounted?.unmount()
  mounted = null
})
const radios = () => everyNode().filter((n) => n.attributes?.role === 'radio')
const buttons = () => everyNode().filter((n) => n.tagName === 'BUTTON')
const byText = (text: string): ShimNode => buttons().find((b) => b.textContent.trim() === text)!

describe('the strip of the family', () => {
  it('has one choice for each member and marks the one on screen as chosen, with the count of the family after the button', async () => {
    mounted = await mount(createElement(FamilyStrip, base))
    expect(radios().map((r) => [r.attributes?.['data-family-member'], r.attributes?.['aria-checked']])).toEqual([['m1', 'false'], ['m2', 'true']])
    expect(everyNode().find((n) => n.attributes?.role === 'radiogroup')?.attributes?.['aria-label']).toBe('Constructs of the family')
    expect(dom.document.body.textContent).toContain('Add family member')
    expect(dom.document.body.textContent).toContain('2 constructs, 12 oligos, 3 fewer than planned individually')
    // the tooltip of a ring says what differs from the construct before it
    expect(radios()[1].attributes?.title).toBe('Construct 2: differs from the construct before in Module 2b')
    expect(radios()[0].attributes?.title).toBe('Construct 1')
  })

  it('hands a click on a member to the window, and the button and the cross of a member too', async () => {
    const chosen = vi.fn()
    const added = vi.fn()
    const removed = vi.fn()
    mounted = await mount(createElement(FamilyStrip, { ...base, onChoose: chosen, onAdd: added, onRemove: removed }))
    await click(radios()[0])
    expect(chosen).toHaveBeenCalledWith('m1')
    await click(byText('Add family member'))
    expect(added).toHaveBeenCalledTimes(1)
    await click(buttons().find((b) => b.attributes?.['aria-label'] === 'Remove Construct 1 from the family')!)
    expect(removed).toHaveBeenCalledWith('m1')
    // the cross is no choice of the member: the click on it chose nothing more
    expect(chosen).toHaveBeenCalledTimes(1)
  })

  it('answers Enter and Space with the choice, and Delete with the removal, of the member that holds the focus', async () => {
    const chosen = vi.fn()
    const removed = vi.fn()
    mounted = await mount(createElement(FamilyStrip, { ...base, onChoose: chosen, onRemove: removed }))
    const first = radios()[0]
    for (const key of ['Enter', ' ']) dom.fire(first, 'keydown', { key, target: first, currentTarget: first, preventDefault: () => undefined })
    expect(chosen).toHaveBeenCalledTimes(2)
    dom.fire(first, 'keydown', { key: 'Delete', target: first, currentTarget: first, preventDefault: () => undefined })
    expect(removed).toHaveBeenCalledWith('m1')
  })

  it('offers the cross only where there is more than one member to take it from', async () => {
    mounted = await mount(createElement(FamilyStrip, { ...base, members: [members[0]], activeId: 'm1' }))
    expect(buttons().filter((b) => (b.attributes?.['aria-label'] ?? '').startsWith('Remove '))).toHaveLength(0)
  })
})
