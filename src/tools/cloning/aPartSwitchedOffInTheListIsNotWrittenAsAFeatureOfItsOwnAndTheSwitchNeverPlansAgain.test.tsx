// The switch "Annotate part" of the parts list of Custom cloning (issue #219, 29.11.2026): a part can be left out as the feature the finished construct writes for every part, named after it; the annotations of the
// part's source stay. A part that came from a Designer block that was switched off shows the switch off. The flag is kept in the list (`um`), and a switch makes NO new plan: it changes what the product writes, not
// what the planners are asked. Expected values follow from the parts written here (three parts of 200, 300 and 250 bases, joined in this order), never from the code under test.
import { createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { memoryStorage } from '../../enzymes/localStorageMock'
import { mount, settled } from '../../workspace/headlessDomForComponentTests'
import { dom, everyNode, pageText, type ShimNode } from '../../workspace/headlessDomNodesForComponentTests'
import { addAssemblyPart, getAssemblyParts, replaceAssemblyParts, resetAssemblyPartsCache, setAssemblyPartUnmarked } from './assemblyParts'
import { ALL_SITES, randomDna } from './cloningTestSequences'
import { productOfPlan } from './cloningProduct'
import { samePartsApartFromTheirMarking, withTheMarkingOf } from './cloningViewModel'
import { isFailure, type CloningPart } from './cloningTypes'
import type { PartAnnotation } from './partAnnotations'
import { planCloning } from './planCloning'
import PartsColumn from './PartsColumn'
import { ANNOTATE_PART_TOOLTIP_CUSTOM_CLONING } from '../../ui/AnnotateSwitch'

describe('the list of parts', () => {
  const store = new Map<string, string>()
  beforeEach(() => {
    store.clear()
    vi.stubGlobal('localStorage', memoryStorage(store))
    vi.stubGlobal('window', { dispatchEvent: () => undefined, addEventListener: () => undefined, removeEventListener: () => undefined })
    resetAssemblyPartsCache()
  })
  afterEach(() => vi.unstubAllGlobals())

  it('writes every part by default, and the switch sets and clears the flag of exactly one part, in place', () => {
    const [a, b, c] = ['a', 'b', 'c'].map((name) => addAssemblyPart({ name, sequence: 'ACGTACGTAC', source: 'x' }))
    expect(getAssemblyParts().map((p) => !!p.unmarked)).toEqual([false, false, false])
    setAssemblyPartUnmarked(b.id, true)
    expect(getAssemblyParts().map((p) => [p.name, !!p.unmarked])).toEqual([['a', false], ['b', true], ['c', false]])
    setAssemblyPartUnmarked(b.id, false)
    expect(getAssemblyParts().every((p) => !p.unmarked)).toBe(true)
    expect('unmarked' in getAssemblyParts()[1] && getAssemblyParts()[1].unmarked === undefined).toBe(true)
    void a
    void c
  })

  it('keeps the flag in storage, so a part switched off stays off after the window and the session', () => {
    const p = addAssemblyPart({ name: 'a', sequence: 'ACGTACGTAC', source: 'x' })
    setAssemblyPartUnmarked(p.id, true)
    expect(JSON.parse(store.get('seqeditor.assembly.parts.v1')!)[0].um).toBe(true)
    resetAssemblyPartsCache()
    expect(getAssemblyParts()[0].unmarked).toBe(true)
    setAssemblyPartUnmarked(p.id, false)
    expect('um' in JSON.parse(store.get('seqeditor.assembly.parts.v1')!)[0]).toBe(false)
  })

  it('a part handed over from a block that was switched off arrives with the switch off', () => {
    replaceAssemblyParts([
      { name: 'Promoter', sequence: 'ACGTACGTAC', source: 'x', unmarked: true },
      { name: 'CDS', sequence: 'GGGGCCCCAA', source: 'x' },
    ])
    expect(getAssemblyParts().map((p) => !!p.unmarked)).toEqual([true, false])
  })
})

describe('what the planners are asked, and what the product opens with', () => {
  const part = (id: string, flag?: boolean) => ({ id, name: id, sequence: 'ACGT', source: '', unmarked: flag })

  it('a list that differs only in a switch is the same list for the planners; any other difference is not', () => {
    const before = [part('p1'), part('p2')]
    expect(samePartsApartFromTheirMarking(before, [before[0], { ...before[1], unmarked: true }])).toBe(true)
    expect(samePartsApartFromTheirMarking(before, [{ ...before[0], unmarked: true }, { ...before[1], unmarked: true }])).toBe(true)
    expect(samePartsApartFromTheirMarking(before, [before[0], { ...before[1], name: 'renamed' }])).toBe(false)
    expect(samePartsApartFromTheirMarking(before, [before[0], { ...before[1], sequence: 'ACGA' }])).toBe(false)
    expect(samePartsApartFromTheirMarking(before, [before[1], before[0]])).toBe(false) // another order
    expect(samePartsApartFromTheirMarking(before, [before[0]])).toBe(false)
    expect(samePartsApartFromTheirMarking(before, before)).toBe(true)
  })

  it('the parts a plan was made for take the switches of the list as it is now, by id; a part that is gone keeps its own', () => {
    const made = [part('p1'), part('p2', true), part('p3')]
    const now = [{ id: 'p1', unmarked: true }, { id: 'p2' }]
    const out = withTheMarkingOf(made, now)
    expect(out.map((p) => [p.id, !!p.unmarked])).toEqual([['p1', true], ['p2', false], ['p3', false]])
    expect(out[2]).toBe(made[2]) // not in the list now: the same object
    expect(withTheMarkingOf(made, [{ id: 'p2', unmarked: true }])[1]).toBe(made[1]) // already right: the same object
  })
})

describe('the finished construct', () => {
  const LENGTHS = [200, 300, 250]
  const parts: CloningPart[] = LENGTHS.map((n, i) => ({ id: `P${i + 1}`, name: `P${i + 1}`, sequence: randomDna(n, 41 + i, ALL_SITES) }))
  const plan = (() => {
    const made = planCloning(parts, { chemistry: 'gibson' })
    if (isFailure(made)) throw new Error(made.reason)
    return made
  })()
  const annotation: PartAnnotation = { name: 'x', type: 'misc_feature', start: 10, end: 29, strand: 1, qualifiers: {} }
  const listed = (flags: boolean[]) => parts.map((p, i) => ({ id: p.id, annotations: i === 1 ? [annotation] : [], unmarked: flags[i] || undefined }))
  const markers = (flags: boolean[]) => productOfPlan(plan, 'p', [], listed(flags)).features.filter((f) => (f.notes.note ?? []).some((n) => /^part \d+ of the assembly/.test(n)))

  it('control: the plan joins the parts in the order of the list, so the first marker starts the circle', () => {
    expect(plan.target.startsWith(parts[0].sequence)).toBe(true)
    expect(plan.target.length).toBe(LENGTHS.reduce((s, n) => s + n, 0))
  })

  it('writes one marker per part named after it, over the part, when no part is switched off', () => {
    expect(markers([false, false, false]).map((f) => [f.name, f.start, f.end])).toEqual([['P1', 0, 199], ['P2', 200, 499], ['P3', 500, 749]])
  })

  it('leaves out the marker of a part that is switched off and no other', () => {
    expect(markers([false, true, false]).map((f) => f.name)).toEqual(['P1', 'P3'])
    expect(markers([true, false, true]).map((f) => f.name)).toEqual(['P2'])
    expect(markers([true, true, true])).toEqual([])
  })

  it('keeps the annotation of the part\'s source over the part, switched off or not', () => {
    for (const flags of [[false, false, false], [false, true, false], [true, true, true]]) {
      const x = productOfPlan(plan, 'p', [], listed(flags)).features.filter((f) => f.name === 'x')
      expect(x.map((f) => [f.start, f.end])).toEqual([[210, 229]]) // the second part begins at 200; the annotation is its bases 10 to 29
    }
  })
})

describe('the switch in the parts list', () => {
  const store = new Map<string, string>()
  let mounted: { unmount: () => Promise<void> } | null = null
  beforeEach(() => {
    store.clear()
    vi.stubGlobal('localStorage', memoryStorage(store))
    vi.stubGlobal('HTMLElement', class {})
    resetAssemblyPartsCache()
  })
  afterEach(async () => {
    await mounted?.unmount()
    mounted = null
    vi.unstubAllGlobals()
  })
  const switches = (): ShimNode[] => everyNode(dom.document.body).filter((n) => n.tagName === 'INPUT' && n.attributes?.type === 'checkbox')
  // the click of a browser flips the box before it reports it
  const tick = (box: ShimNode) =>
    settled(() => {
      box.type = 'checkbox'
      box.checked = !box.checked
      dom.fire(box, 'click')
    })
  const show = async () => {
    const parts = getAssemblyParts()
    mounted = await mount(createElement(PartsColumn, { parts, plan: null, pins: {}, onPin: () => undefined, overhangsChoosable: false }))
  }

  it('every part shows "Annotate part" with its checkbox, on by default and off for a part that is switched off', async () => {
    replaceAssemblyParts([
      { name: 'Promoter', sequence: 'ACGTACGTAC', source: 'x', unmarked: true },
      { name: 'CDS', sequence: 'GGGGCCCCAA', source: 'x' },
    ])
    await show()
    expect(pageText().match(/Annotate part/g)).toHaveLength(2)
    expect(switches().map((s) => !!s.checked)).toEqual([false, true])
    // the tooltip names what the switch does
    expect(everyNode(dom.document.body).some((n) => (n as unknown as { attributes?: Record<string, string> }).attributes?.title === ANNOTATE_PART_TOOLTIP_CUSTOM_CLONING)).toBe(true)
  })

  it('a click on the checkbox of a part switches it off in the list, and a second one on again; only that part', async () => {
    replaceAssemblyParts([
      { name: 'A', sequence: 'ACGTACGTAC', source: 'x' },
      { name: 'B', sequence: 'GGGGCCCCAA', source: 'x' },
    ])
    await show()
    await tick(switches()[1])
    expect(getAssemblyParts().map((p) => !!p.unmarked)).toEqual([false, true])
    await mounted!.unmount()
    await show()
    await tick(switches()[1])
    expect(getAssemblyParts().map((p) => !!p.unmarked)).toEqual([false, false])
  })
})
