// The tabs of a family (FamilyStrip.tsx, FamilyRing.tsx), mounted on the DOM stand-in (workspace/headlessDomForComponentTests.ts): the tab "Family" first (his word 09.12.2026: before the tabs of the constructs), then a tab with one small ring for every member,
// the tab on screen framed and marked as selected (the page of a construct, or the page of the family, never both), a part that the member before it does not have drawn hatched (by shape, not by colour), the arcs
// to scale (the share of each part in bases), and what a click, the keys and the buttons hand to the window. The arcs are checked against the sizes of the parts, read from the path of each arc (the angle it
// spans), not from the model that draws them.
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
const base: FamilyStripProps = { members, activeId: 'm2', view: 'member', renameId: null, onChoose: () => undefined, onShowFamily: () => undefined, onAdd: () => undefined, onRename: () => undefined, onRemove: () => undefined, onRenameDone: () => undefined }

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
const tabs = () => everyNode().filter((n) => n.attributes?.role === 'tab')
// the tabs of the constructs, in the order of the strip, and the tab of the family
const memberTabs = () => tabs().filter((n) => n.attributes?.['data-family-member'] !== undefined)
const familyTab = () => tabs().find((n) => n.attributes?.['data-family-tab'] !== undefined)!
const buttons = () => everyNode().filter((n) => n.tagName === 'BUTTON')
const byText = (text: string): ShimNode => buttons().find((b) => b.textContent.trim() === text)!

describe('the tabs of the family', () => {
  it('has the tab Family first, then one tab for each member, and marks the one on screen as selected', async () => {
    mounted = await mount(createElement(FamilyStrip, base))
    expect(memberTabs().map((r) => [r.attributes?.['data-family-member'], r.attributes?.['aria-selected']])).toEqual([['m1', 'false'], ['m2', 'true']])
    expect(familyTab().attributes?.['aria-selected']).toBe('false')
    expect(familyTab().textContent.trim()).toBe('Family')
    // the tab of the family is the FIRST of the tabs, before the constructs, and the button that adds a construct comes after the constructs
    expect(tabs().map((t) => t.attributes?.['data-family-tab'] !== undefined)).toEqual([true, false, false])
    const order = everyNode().filter((n) => n.attributes?.role === 'tab' || (n.tagName === 'BUTTON' && n.textContent.trim() === 'Add family member'))
    expect(order.map((n) => (n.attributes?.['data-family-tab'] !== undefined ? 'family' : n.tagName === 'BUTTON' ? 'add' : 'construct'))).toEqual(['family', 'construct', 'construct', 'add'])
    expect(everyNode().find((n) => n.attributes?.role === 'tablist')?.attributes?.['aria-label']).toBe('Constructs of the family and the family')
    expect(dom.document.body.textContent).toContain('Add family member')
    // the line with the count of the oligos is on the page of the family now, not in the tabs
    expect(dom.document.body.textContent).not.toMatch(/\d+ constructs, \d+ oligos/)
    // the tooltip of a ring says what differs from the construct before it
    expect(memberTabs()[1].attributes?.title).toBe('Construct 2: differs from the construct before in Module 2b')
    expect(memberTabs()[0].attributes?.title).toBe('Construct 1')
  })

  it('marks the tab of the family as selected, and no construct, while the page of the family is on screen', async () => {
    mounted = await mount(createElement(FamilyStrip, { ...base, view: 'family' }))
    expect(familyTab().attributes?.['aria-selected']).toBe('true')
    expect(memberTabs().map((r) => r.attributes?.['aria-selected'])).toEqual(['false', 'false'])
  })

  it('draws the frame of the tab on screen as a ring of box-shadow, never as an outline (Blueprint takes the outline from the focused element once the mouse was used, and a tab just pressed is the focused one)', () => {
    const html = renderToStaticMarkup(createElement(FamilyStrip, base))
    expect(html).not.toMatch(/outline/)
    // one tab is selected: its ring is the thick one and the others have the thin one
    expect([...html.matchAll(/box-shadow:0 0 0 2px/g)]).toHaveLength(1)
    expect([...html.matchAll(/box-shadow:0 0 0 1px/g)]).toHaveLength(2)
    expect([...renderToStaticMarkup(createElement(FamilyStrip, { ...base, view: 'family' })).matchAll(/box-shadow:0 0 0 2px/g)]).toHaveLength(1)
  })

  it('says in the blue of the main action that the next step of the oligo chain is on the page of the family, while a page of a construct is on screen, and says nothing otherwise', () => {
    const blueWord = (props: Partial<FamilyStripProps>) => /<span style="[^"]*background:#2d72d2[^"]*">Family<\/span>/.test(renderToStaticMarkup(createElement(FamilyStrip, { ...base, ...props })))
    expect(blueWord({ familyNext: true })).toBe(true)
    // the page of the family is on screen: its own buttons carry the blue
    expect(blueWord({ familyNext: true, view: 'family' })).toBe(false)
    // nothing left to number or to write
    expect(blueWord({ familyNext: false })).toBe(false)
    expect(blueWord({})).toBe(false)
    // the word is bold in both cases (a shape, not only a colour) and the label of the tab stays the same word
    expect(renderToStaticMarkup(createElement(FamilyStrip, { ...base, familyNext: true }))).toMatch(/font-weight:700[^"]*">Family<\/span>/)
  })

  it('hands a click on a member to the window, and the tab Family, the button and the cross of a member too', async () => {
    const chosen = vi.fn()
    const shown = vi.fn()
    const added = vi.fn()
    const removed = vi.fn()
    mounted = await mount(createElement(FamilyStrip, { ...base, onChoose: chosen, onShowFamily: shown, onAdd: added, onRemove: removed }))
    await click(memberTabs()[0])
    expect(chosen).toHaveBeenCalledWith('m1')
    await click(familyTab())
    expect(shown).toHaveBeenCalledTimes(1)
    await click(byText('Add family member'))
    expect(added).toHaveBeenCalledTimes(1)
    await click(buttons().find((b) => b.attributes?.['aria-label'] === 'Remove Construct 1 from the family')!)
    expect(removed).toHaveBeenCalledWith('m1')
    // the cross is no choice of the member, and the tab of the family chose no member: the choices are still the one click
    expect(chosen).toHaveBeenCalledTimes(1)
  })

  it('answers Enter and Space with the choice, and Delete with the removal, of the member that holds the focus, and Enter and Space on the tab Family with its page', async () => {
    const chosen = vi.fn()
    const removed = vi.fn()
    const shown = vi.fn()
    mounted = await mount(createElement(FamilyStrip, { ...base, onChoose: chosen, onRemove: removed, onShowFamily: shown }))
    const first = memberTabs()[0]
    for (const key of ['Enter', ' ']) dom.fire(first, 'keydown', { key, target: first, currentTarget: first, preventDefault: () => undefined })
    expect(chosen).toHaveBeenCalledTimes(2)
    dom.fire(first, 'keydown', { key: 'Delete', target: first, currentTarget: first, preventDefault: () => undefined })
    expect(removed).toHaveBeenCalledWith('m1')
    const family = familyTab()
    for (const key of ['Enter', ' ']) dom.fire(family, 'keydown', { key, target: family, currentTarget: family, preventDefault: () => undefined })
    expect(shown).toHaveBeenCalledTimes(2)
    // Delete on the tab of the family takes nothing out
    dom.fire(family, 'keydown', { key: 'Delete', target: family, currentTarget: family, preventDefault: () => undefined })
    expect(removed).toHaveBeenCalledTimes(1)
  })

  it('offers the cross only where there is more than one member to take it from', async () => {
    mounted = await mount(createElement(FamilyStrip, { ...base, members: [members[0]], activeId: 'm1' }))
    expect(buttons().filter((b) => (b.attributes?.['aria-label'] ?? '').startsWith('Remove '))).toHaveLength(0)
  })
})
