// The Suggested view of the PCR window (RegionPairsPanel) lists the pairs of the oligo tables whose product contains the selected region, smallest product first, and shows the chosen pair
// in the Sequence View and as a PCR check. Until now no test mounted it: the list, the row that is chosen, "Show more" and the note about oligos that were not searched were pinned
// only by the pure functions below it and by the text of one onClick line. Here the REAL view is mounted (react-dom on the DOM stand-in, workspace/headlessDomForComponentTests.ts) and
// read by what it prints; the expected rows are worked out from where the oligos are cut from the template, never from the code under test. Only the embedded OVE Sequence View (which
// node cannot load) is replaced, by a recorder of what it is handed.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount, settled } from '../../workspace/headlessDomForComponentTests'
// @ts-expect-error -- a plain .mjs script without a declaration file
import * as shim from '../../../dev/whole-app-review/stage1/workspace-windows-and-documents/minimal-dom-shim-for-react-dom.mjs'
import type { ReactElement } from 'react'
import RegionPairsPanel from './RegionPrimersView'
import type { RegionPair } from './primersForRegion'

// the Sequence View of a pair, as far as this file reads it: which two primers it draws and how far the product reaches beyond the region on each side
vi.mock('./PairSequenceView', async () => {
  const { createElement } = await import('react')
  type Mapped = { before: number; after: number; sequenceData: { primers: { id?: string; name?: string }[] } }
  return {
    default: ({ mapData }: { mapData: Mapped | null }) =>
      createElement(
        'div',
        { 'data-sequence-view': '' },
        mapData ? JSON.stringify({ primers: mapData.sequenceData.primers.filter((p) => p.id?.startsWith('pair-')).map((p) => p.name), before: mapData.before, after: mapData.after }) : '',
      ),
  }
})

interface ShimNode {
  tagName?: string
  attributes?: Record<string, string>
  childNodes: ShimNode[]
  textContent: string
}
const dom = shim as { document: { body: ShimNode }; fire(target: unknown, type: string, props?: Record<string, unknown>): unknown }
const everyNode = (n: ShimNode, out: ShimNode[] = []): ShimNode[] => {
  out.push(n)
  for (const c of n.childNodes) everyNode(c, out)
  return out
}
const text = () => dom.document.body.textContent
const button = (label: string): ShimNode => {
  const found = everyNode(dom.document.body).find((n) => n.tagName === 'BUTTON' && n.textContent === label)
  if (!found) throw new Error(`no button "${label}"`)
  return found
}
const click = (node: ShimNode) => settled(() => void dom.fire(node, 'click'))
const pairRows = (): ShimNode[] => {
  const table = everyNode(dom.document.body).find((n) => n.tagName === 'TABLE' && everyNode(n).find((c) => c.tagName === 'TH')?.textContent === 'Forward')
  return table ? everyNode(table).filter((n) => n.tagName === 'TR' && n.childNodes.some((c) => c.tagName === 'TD')) : []
}
const cells = (row: ShimNode): ShimNode[] => row.childNodes.filter((c) => c.tagName === 'TD')
/** The pairs of the table as text: forward, reverse, product, bases beyond the region, number of products. */
const listed = () => pairRows().map((r) => cells(r).map((c) => c.textContent))
/** What the Sequence View was handed: the names of the pair's two primers and the bases the product reaches beyond the region. */
const sequenceView = () => JSON.parse(everyNode(dom.document.body).find((n) => n.attributes && 'data-sequence-view' in n.attributes)!.textContent) as { primers: string[]; before: number; after: number }
/** The products table of the PCR check: size and primer pair. */
const products = () => {
  const table = everyNode(dom.document.body).find((n) => n.tagName === 'TABLE' && everyNode(n).find((c) => c.tagName === 'TH')?.textContent === 'Size (bp)')
  return table ? everyNode(table).filter((n) => n.tagName === 'TR' && n.childNodes.some((c) => c.tagName === 'TD')).map((r) => cells(r).map((c) => c.textContent)) : []
}

const mounted: Array<{ render: (el: ReactElement) => Promise<void>; unmount: () => Promise<void> }> = []
afterEach(async () => {
  for (const m of mounted.splice(0)) await m.unmount()
})
const show = async (element: ReactElement) => {
  const m = await mount(element)
  mounted.push(m)
  return m
}

function dna(n: number, seed: number): string {
  let a = seed | 0
  let s = ''
  for (let i = 0; i < n; i++) {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), a | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    s += 'ACGT'[((t ^ (t >>> 14)) >>> 0) % 4]
  }
  return s
}
const rc = (s: string) => [...s].reverse().map((c) => ({ A: 'T', C: 'G', G: 'C', T: 'A' })[c as 'A']).join('')
const fmt = (n: number) => n.toLocaleString('en-US')

const T = dna(3000, 7)
const REGION = { start: 1000, end: 1100 }
// Four forward oligos upstream of the region and five reverse oligos downstream of it, 24 nt each, cut from the template: 20 pairs. Their offsets are chosen so that no two
// products have the same size (checked below), and every product contains the region.
const FWD = [100, 200, 330, 450].map((at, i) => ({ name: `oF${i + 1}`, at, sequence: T.slice(at, at + 24) }))
const REV = [1500, 1610, 1830, 2050, 2200].map((at, i) => ({ name: `oR${i + 1}`, at, sequence: rc(T.slice(at, at + 24)) }))
const OLIGOS = [...FWD, ...REV].map(({ name, sequence }) => ({ name, sequence }))
/** Every pair, smallest product first: the product runs from the first base of the forward oligo to the last base of the reverse one. */
const GRID = FWD.flatMap((f) =>
  REV.map((r) => ({ fwd: f.name, rev: r.name, length: r.at + 24 - f.at, before: REGION.start - f.at, after: r.at + 23 - REGION.end })),
).sort((a, b) => a.length - b.length)
const asRow = (g: (typeof GRID)[number]) => [g.fwd, g.rev, fmt(g.length), `${fmt(g.before)} / ${fmt(g.after)}`, '1']

const view = (over: Partial<Parameters<typeof RegionPairsPanel>[0]> = {}) => (
  <RegionPairsPanel
    sequence={T}
    region={REGION}
    editorName="suggested-test"
    features={{}}
    primers={{}}
    circular
    k={12}
    tableOligos={OLIGOS}
    mode="full"
    maxProduct={100000}
    onOpenInManual={() => undefined}
    {...over}
  />
)

describe('the grid of oligos of this file', () => {
  it('makes 20 pairs of distinct sizes, each far enough from the next to be told apart', () => {
    expect(GRID).toHaveLength(20)
    expect(new Set(GRID.map((g) => g.length)).size).toBe(20)
  })
})

describe('the pairs that are listed', () => {
  it('are the five of the smallest products at first, with the size, the bases beyond the region on each side and the number of products of each', async () => {
    await show(view())
    expect(text()).toContain('Primer pairs (5 of 20)')
    expect(listed()).toEqual(GRID.slice(0, 5).map(asRow))
  })

  it('"Show more" adds ten pairs at a time, in the same order, until all are listed and the button is gone', async () => {
    await show(view())
    await click(button('Show more'))
    expect(text()).toContain('Primer pairs (15 of 20)')
    expect(listed()).toEqual(GRID.slice(0, 15).map(asRow))
    await click(button('Show more'))
    expect(text()).toContain('Primer pairs (20 of 20)')
    expect(listed()).toEqual(GRID.map(asRow))
    expect(everyNode(dom.document.body).some((n) => n.tagName === 'BUTTON' && n.textContent === 'Show more')).toBe(false)
  })

  it('give the place where each oligo anneals in the tooltip of its cell', async () => {
    await show(view())
    const first = cells(pairRows()[0]) // oF4 (450..473) with oR1 (1500..1523)
    expect(first[0].attributes!.title).toBe(`${FWD[3].sequence}\nanneals at 451-474`)
    expect(first[1].attributes!.title).toBe(`${REV[0].sequence}\nanneals at 1,501-1,524`)
  })

  it('stop at the largest product: a pair above it is not listed, and with none left the view names the limit', async () => {
    await show(view({ maxProduct: 1500 }))
    const within = GRID.filter((g) => g.length <= 1500)
    expect(within.length).toBeGreaterThan(5)
    expect(text()).toContain(`Primer pairs (5 of ${within.length})`)
    expect(listed()).toEqual(within.slice(0, 5).map(asRow))
    await mounted.pop()!.unmount()
    await show(view({ maxProduct: 1000 }))
    expect(listed()).toEqual([])
    expect(text()).toContain('No pair of oligos gives a product of up to 1,000 bp that contains the region.')
  })

  it('offer no "Show more" when the pairs listed are all there are (five of five)', async () => {
    await show(view({ maxProduct: GRID[4].length })) // the size of the fifth pair is within the limit, the sixth is not
    expect(text()).toContain('Primer pairs (5 of 5)')
    expect(listed()).toEqual(GRID.slice(0, 5).map(asRow))
    expect(everyNode(dom.document.body).some((n) => n.tagName === 'BUTTON' && n.textContent === 'Show more')).toBe(false)
  })

  it('are those that bind as the "Match" field says: an oligo that anneals with its last 12 bases is a pair at 3′-anchored and none at full length', async () => {
    const tailed = { name: 'oTailed', sequence: 'ACGTACGTACGT' + rc(T.slice(1500, 1512)) } // a 12 nt tail that does not pair, then 12 bases that do (the reverse strand at 1500..1511)
    const oligos = [FWD[3], tailed]
    await show(view({ tableOligos: oligos, mode: 'anchored3' }))
    expect(listed().map((r) => r.slice(0, 2))).toEqual([['oF4', 'oTailed']])
    await mounted.pop()!.unmount()
    await show(view({ tableOligos: oligos, mode: 'full' }))
    expect(listed()).toEqual([])
  })
})

describe('the pair that is chosen', () => {
  const opened: RegionPair[] = []
  const chosenView = () => view({ onOpenInManual: (p) => void opened.push(p) })

  it('is the smallest product at first; a clicked row is the pair that the Sequence View shows, the PCR check names, its table lists and "Open in Manual" hands over', async () => {
    opened.length = 0
    await show(chosenView())
    const g0 = GRID[0]
    expect(text()).toContain(`PCR check: ${g0.fwd} + ${g0.rev}`)
    expect(sequenceView()).toEqual({ primers: [g0.fwd, g0.rev], before: g0.before, after: g0.after })
    expect(products()).toEqual([[String(g0.length), `${g0.fwd} + ${g0.rev}`]])

    const g3 = GRID[3]
    await click(pairRows()[3])
    expect(text()).toContain(`PCR check: ${g3.fwd} + ${g3.rev}`)
    expect(text()).not.toContain(`PCR check: ${g0.fwd} + ${g0.rev}`)
    expect(sequenceView()).toEqual({ primers: [g3.fwd, g3.rev], before: g3.before, after: g3.after })
    expect(products()).toEqual([[String(g3.length), `${g3.fwd} + ${g3.rev}`]])
    await click(button('Open in Manual'))
    expect(opened.map((p) => [p.fwd.names, p.rev.names, p.length])).toEqual([[[g3.fwd], [g3.rev], g3.length]])
  })

  it('is the first row again, with five rows shown, when the search changes (here the exact 3′ match)', async () => {
    const m = await show(chosenView())
    await click(button('Show more'))
    await click(pairRows()[12])
    expect(listed()).toHaveLength(15)
    expect(text()).toContain(`PCR check: ${GRID[12].fwd} + ${GRID[12].rev}`)
    await m.render(view({ k: 13 }))
    expect(listed()).toEqual(GRID.slice(0, 5).map(asRow))
    expect(text()).toContain(`PCR check: ${GRID[0].fwd} + ${GRID[0].rev}`)
    expect(sequenceView().primers).toEqual([GRID[0].fwd, GRID[0].rev])
  })
})

describe('the PCR check of every pair follows the settings of the window', () => {
  it('is run at the exact 3′ match of the window: a second site that holds 12 bases of the primer makes a second product at 12 and not at 14', async () => {
    const f = FWD[3] // oF4, 450..473: with oR1 (1500..1523) the pair of the smallest product, the first row
    // the last 12 bases of oF4 occur a second time at 700..711, preceded by two other bases (its last 14 bases occur once); oR1 binds downstream of it, so the second site makes a product too
    const decoy = [...f.sequence.slice(-14, -12)].map((c) => 'CGTA'['ACGT'.indexOf(c)]).join('') + f.sequence.slice(-12)
    const sequence = T.slice(0, 698) + decoy + T.slice(712)
    const m = await show(view({ sequence }))
    expect(listed()[0].slice(0, 2)).toEqual(['oF4', 'oR1'])
    expect(listed()[0][4]).toBe('2')
    await m.render(view({ sequence, k: 14 }))
    expect(listed()[0].slice(0, 2)).toEqual(['oF4', 'oR1'])
    expect(listed()[0][4]).toBe('1')
  })

  it('is run on the topology of the window: a second site downstream of the reverse oligo makes a product round the origin on a circle only', async () => {
    const f = FWD[3] // oF4 with oR1: the first row
    // the last 12 bases of oF4 occur a second time at 2590..2601, behind every reverse oligo, preceded by two other bases: its product runs round the origin to oR1
    const decoy = [...f.sequence.slice(-14, -12)].map((c) => 'CGTA'['ACGT'.indexOf(c)]).join('') + f.sequence.slice(-12)
    const sequence = T.slice(0, 2588) + decoy + T.slice(2602)
    const m = await show(view({ sequence, circular: true }))
    expect(listed()[0].slice(0, 2)).toEqual(['oF4', 'oR1'])
    expect(listed()[0][4]).toBe('2')
    await m.render(view({ sequence, circular: false }))
    expect(listed()[0].slice(0, 2)).toEqual(['oF4', 'oR1'])
    expect(listed()[0][4]).toBe('1')
  })

  it('is listed on a circle and not on a linear template when the product of the pair runs over the origin', async () => {
    const across = [
      { name: 'oAcrossF', sequence: T.slice(2900, 2922) },
      { name: 'oAcrossR', sequence: rc(T.slice(100, 122)) },
    ]
    const region = { start: 2950, end: 49 }
    const m = await show(view({ region, tableOligos: across, circular: true }))
    expect(listed()).toEqual([['oAcrossF', 'oAcrossR', '222', '50 / 72', '1']])
    await m.render(view({ region, tableOligos: across, circular: false }))
    expect(listed()).toEqual([])
    expect(text()).toContain('No pair of oligos gives a product of up to 100,000 bp that contains the region.')
  })
})

describe('the oligos that could not be searched', () => {
  const ambiguous = (name: string) => ({ name, sequence: `${T.slice(300, 310)}R${T.slice(311, 324)}` })
  const note = () => everyNode(dom.document.body).find((n) => n.tagName === 'SPAN' && (n.attributes?.title ?? '').startsWith('Not searched'))

  it('are counted beside the heading, with their names in the tooltip, and a single one is said in the singular', async () => {
    await show(view({ tableOligos: [...OLIGOS, ambiguous('oAmb1'), ambiguous('oAmb2')] }))
    expect(note()!.textContent).toBe('· 2 oligos with ambiguous bases not searched')
    expect(note()!.attributes!.title).toBe('Not searched (ambiguous bases): oAmb1, oAmb2')
    expect(listed()).toEqual(GRID.slice(0, 5).map(asRow)) // the others are searched as before
    await mounted.pop()!.unmount()
    await show(view({ tableOligos: [...OLIGOS, ambiguous('oAmb1')] }))
    expect(note()!.textContent).toBe('· 1 oligo with ambiguous bases not searched')
  })

  it('are named also where no pair is found', async () => {
    await show(view({ tableOligos: [FWD[0], ambiguous('oAmb1')] }))
    expect(text()).toContain('No pair of oligos gives a product of up to 100,000 bp that contains the region.')
    expect(note()!.textContent).toBe('· 1 oligo with ambiguous bases not searched')
  })

  it('are not mentioned where there are none', async () => {
    await show(view())
    expect(note()).toBeUndefined()
  })
})
