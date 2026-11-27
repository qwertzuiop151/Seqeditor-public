// The frame of the PCR window (PcrWorkbenchView) owns what its three views share: the topology (the window starts circular and offers Linear; the topology a file states is never
// used, issues #66/#74), the exact 3' match, the largest product, and the reaction of the Manual view. Until now this was pinned by regexes on the text of the frame, which a
// reordering of the lines breaks and a wrong value passed on does not; here the REAL frame is mounted (react-dom on the DOM stand-in, workspace/headlessDomForComponentTests.ts)
// and the three views are read by what they print. Only the oligo tables (a store) and the embedded OVE Sequence View (which node cannot load) are replaced.
import { afterEach, describe, expect, it, vi } from 'vitest'
// React decides at load whether the DOM supports the input event; the stand-in declares none, so it is declared before react-dom loads (typing into a field is driven below)
await vi.hoisted(async () => {
  // @ts-expect-error -- a plain .mjs script without a declaration file
  const stand = (await import('../../../dev/whole-app-review/stage1/workspace-windows-and-documents/minimal-dom-shim-for-react-dom.mjs')) as { document: Record<string, unknown> }
  stand.document.oninput = null
})
import { mount, settled } from '../../workspace/headlessDomForComponentTests'
// @ts-expect-error -- a plain .mjs script without a declaration file
import * as shim from '../../../dev/whole-app-review/stage1/workspace-windows-and-documents/minimal-dom-shim-for-react-dom.mjs'
import type { ReactElement } from 'react'
import PcrWorkbenchView, { type PcrPayload } from './PcrWorkbenchView'

const tables = vi.hoisted(() => ({ oligos: [] as { name: string; sequence: string }[] }))
vi.mock('../../io/useOligoTables', () => {
  const api = { merged: { get oligos() { return tables.oligos } }, tables: [], reading: false, files: [], refreshFiles: async () => undefined }
  return { useOligoTables: () => api }
})
// the embedded OVE Sequence View cannot be loaded in node: the view of a pair is not what this file reads
vi.mock('./PairSequenceView', () => ({ default: () => null }))

interface ShimNode {
  tagName?: string
  attributes?: Record<string, string>
  childNodes: ShimNode[]
  textContent: string
  value?: string
  type?: string
}
const dom = shim as { document: { body: ShimNode }; Element: { prototype: object }; fire(target: unknown, type: string, props?: Record<string, unknown>): unknown }
// React reads select.options when it mounts a <select> (the "Match" field); the stand-in has none
Object.defineProperty(dom.Element.prototype, 'options', { get(this: ShimNode) { return this.childNodes.filter((c) => c.tagName === 'OPTION') }, configurable: true })

const everyNode = (n: ShimNode, out: ShimNode[] = []): ShimNode[] => {
  out.push(n)
  for (const c of n.childNodes) everyNode(c, out)
  return out
}
const button = (label: string): ShimNode => {
  const found = everyNode(dom.document.body).find((n) => n.tagName === 'BUTTON' && (n.attributes?.['aria-label'] === label || n.textContent === label))
  if (!found) throw new Error(`no button "${label}"`)
  return found
}
const click = (label: string) => settled(() => void dom.fire(button(label), 'click'))
const text = () => dom.document.body.textContent
/** The body rows of the table whose first column is headed `first`, as the text of their cells. */
const rowsOf = (first: string): string[][] => {
  const table = everyNode(dom.document.body).find((n) => n.tagName === 'TABLE' && everyNode(n).find((c) => c.tagName === 'TH')?.textContent === first)
  if (!table) return []
  return everyNode(table)
    .filter((n) => n.tagName === 'TR' && n.childNodes.some((c) => c.tagName === 'TD'))
    .map((tr) => tr.childNodes.filter((c) => c.tagName === 'TD').map((c) => c.textContent))
}
/** The field whose lower bound is `min` (the exact 3' match: 10; the largest product: 100). */
const numberField = (min: number): ShimNode => everyNode(dom.document.body).find((n) => n.tagName === 'INPUT' && n.attributes?.min === String(min))!
const typeInto = (field: ShimNode, typed: string) =>
  settled(() => {
    field.type = 'number'
    field.value = typed
    dom.fire(field, 'input', {})
  })
/** The primers the Manual list shows: name, the sequence that is simulated (the first line of the row's tooltip) and the length it prints. */
const listed = () =>
  everyNode(dom.document.body)
    .filter((n) => n.tagName === 'DIV' && /^[ACGT]{10,}/.test(n.attributes?.title ?? ''))
    .map((n) => ({ name: n.childNodes[0].textContent, sequence: n.attributes!.title.split('\n')[0], length: n.childNodes[1].textContent }))

const mounted: Array<{ unmount: () => Promise<void> }> = []
afterEach(async () => {
  for (const m of mounted.splice(0)) await m.unmount()
})
const show = async (element: ReactElement) => void mounted.push(await mount(element))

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
const frame = (payload: Partial<PcrPayload> & Pick<PcrPayload, 'sequence'>) => (
  <PcrWorkbenchView payload={{ circular: false, docTitle: 'construct.gb', editorName: 'frame-test', ...payload }} api={{} as never} />
)

const T = dna(3000, 7)
// A forward oligo over 2900..2921 and a reverse oligo over 100..121: their 222 bp product runs over the origin, so it exists on a circle only.
const ACROSS = [
  { name: 'oAcrossF', sequence: T.slice(2900, 2922) },
  { name: 'oAcrossR', sequence: rc(T.slice(100, 122)) },
]
const ACROSS_REGION = { start: 2950, end: 49 } // 100 bp, over the origin

describe('the window starts circular whatever the file says, and the views follow the choice made in the window', () => {
  it('Suggested: a pair whose product runs over the origin is listed on a circle, not on a linear template, and again after Circular', async () => {
    tables.oligos = ACROSS
    await show(frame({ sequence: T, circular: false, region: ACROSS_REGION }))
    expect(text()).toContain('Primer pairs (1 of 1)')
    // forward, reverse, product 100 + 122 = 222 bp, bases beyond the region 2950 - 2900 = 50 before and 121 - 49 = 72 after, one product
    expect(rowsOf('Forward')).toEqual([['oAcrossF', 'oAcrossR', '222', '50 / 72', '1']])
    await click('Linear')
    expect(text()).toContain('No pair of oligos gives a product of up to 10,000 bp that contains the region.')
    expect(text()).not.toContain('Primer pairs (')
    await click('Circular')
    expect(rowsOf('Forward')).toEqual([['oAcrossF', 'oAcrossR', '222', '50 / 72', '1']])
  })

  it('Design: a selection over the origin is designed on a circle, and on a linear template the window says it has no origin', async () => {
    tables.oligos = []
    await show(frame({ sequence: T, circular: false, region: ACROSS_REGION }))
    await click('Design')
    expect(text()).toContain('Primers for the selection (100 bp)')
    expect(text()).not.toContain('has no origin')
    await click('Linear')
    expect(text()).toContain('A linear construct has no origin: the selection cannot span it.')
    expect(text()).not.toContain('Primers for the selection')
  })

  it('Manual: the products of a reaction round the origin exist on a circle only', async () => {
    tables.oligos = []
    await show(frame({ sequence: T, circular: false, initialPrimers: ACROSS }))
    expect(rowsOf('Size (bp)')).toEqual([['222', 'oAcrossF + oAcrossR']])
    await click('Linear')
    expect(rowsOf('Size (bp)')).toEqual([])
    expect(text()).toContain('No product: no convergent primer pair.')
    await click('Circular')
    expect(rowsOf('Size (bp)')).toEqual([['222', 'oAcrossF + oAcrossR']])
  })

  describe('Design with an oligo of the list that binds a second site', () => {
    // The oligo of the list that IS the first 24 bases of the selection is used as it is. Its last 12 bases occur a second time, downstream of the selection at 2000..2011, preceded
    // there by two other bases: the forward primer has two sites at 12 nt and one at 14 nt. The product of the second site runs round the origin to the reverse primer.
    const region = { start: 1000, end: 1199 }
    const oligo = T.slice(1000, 1024)
    const flipped = [...oligo.slice(-14, -12)].map((c) => 'CGTA'['ACGT'.indexOf(c)]).join('')
    const withDecoy = T.slice(0, 1998) + flipped + oligo.slice(-12) + T.slice(2012)
    // independent sizes: the 200 bp selection, and 24 + L - 1 + (3000 + (1201 - L) - 2012) = 2212 bp for any length L of the designed reverse primer
    const sizes = () => rowsOf('Size (bp)').map((r) => r[0])

    it('makes the product round the origin on a circle only', async () => {
      tables.oligos = [{ name: 'oEdge', sequence: oligo }]
      await show(frame({ sequence: withDecoy, circular: false, region }))
      await click('Design')
      expect(sizes()).toEqual(['2212', '200'])
      await click('Linear')
      expect(sizes()).toEqual(['200'])
    })

    it('finds the second site at an exact 3′ match of 12 nt and not at 14', async () => {
      tables.oligos = [{ name: 'oEdge', sequence: oligo }]
      await show(frame({ sequence: withDecoy, circular: false, region }))
      await click('Design')
      expect(sizes()).toEqual(['2212', '200'])
      await typeInto(numberField(10), '14')
      expect(sizes()).toEqual(['200'])
    })
  })
})

describe('the view the window opens on, and what it carries into Manual', () => {
  const ON_MAP = T.slice(1500, 1522) // what the map holds of the oligo: its 22 binding bases
  const FULL = 'GGATCCAAGG' + ON_MAP // the oligo as ordered and as the table has it: a 10 nt tail + the 22

  it('a region without primers opens Suggested; with primers handed over it opens Manual and holds them; with neither it opens Manual', async () => {
    tables.oligos = ACROSS
    await show(frame({ sequence: T, region: ACROSS_REGION }))
    expect(text()).toContain('Primer pairs (1 of 1)')
    expect(button('Suggested').attributes!['aria-checked']).toBe('true')
    await mounted.pop()!.unmount()

    await show(frame({ sequence: T, region: ACROSS_REGION, initialPrimers: [{ name: 'oSeed', sequence: ON_MAP }] }))
    expect(text()).not.toContain('Primer pairs (')
    expect(button('Manual').attributes!['aria-checked']).toBe('true')
    expect(listed().map((p) => p.name)).toEqual(['oSeed'])
    await mounted.pop()!.unmount()

    await show(frame({ sequence: T }))
    expect(button('Manual').attributes!['aria-checked']).toBe('true')
    expect(button('Suggested').attributes!.disabled).toBe('')
    expect(button('Design').attributes!.disabled).toBe('')
  })

  it('the primers a map handed over are completed from the oligo table by name', async () => {
    tables.oligos = [{ name: 'oSeed', sequence: FULL }]
    await show(frame({ sequence: T, initialPrimers: [{ name: 'oSeed', sequence: ON_MAP }] }))
    expect(listed()).toEqual([{ name: 'oSeed', sequence: FULL, length: '32 nt' }])
  })

  it('a pair opened under Manual keeps its own two primers, also when two lists give both one name (nothing is completed from the table by that name)', async () => {
    const fwd = T.slice(900, 924)
    const rev = rc(T.slice(1300, 1324))
    // the reverse oligo stands FIRST in the table: a primer completed by the name "oSame" would take its sequence
    tables.oligos = [
      { name: 'oSame', sequence: rev },
      { name: 'oSame', sequence: fwd },
    ]
    await show(frame({ sequence: T, region: { start: 1000, end: 1100 } }))
    expect(rowsOf('Forward')).toEqual([['oSame', 'oSame', '424', '100 / 223', '1']])
    await click('Open in Manual')
    expect(button('Manual').attributes!['aria-checked']).toBe('true')
    expect(text()).not.toContain('Primer pairs (')
    expect(listed()).toEqual([
      { name: 'oSame', sequence: fwd, length: '24 nt' },
      { name: 'oSame (reverse)', sequence: rev, length: '24 nt' },
    ])
    expect(rowsOf('Size (bp)')).toEqual([['424', 'oSame + oSame (reverse)']])
  })
})

describe('the settings of the header reach the view that is open', () => {
  const fwd = T.slice(900, 924)
  const revNear = rc(T.slice(1300, 1324)) // with the forward oligo: a product of 424 bp
  const revFar = rc(T.slice(2500, 2524)) // with the forward oligo: a product of 1,624 bp
  // a reverse oligo of 24 nt: a 12 nt tail that does not pair, then 12 bases that pair with the template at 1300..1311
  const tailed = 'ACGTACGTACGT' + rc(T.slice(1300, 1312))
  const region = { start: 1000, end: 1100 }

  it('starts at an exact 3′ match of 12 nt and a largest product of 10,000 bp', async () => {
    tables.oligos = [{ name: 'oF', sequence: fwd }, { name: 'oNear', sequence: revNear }, { name: 'oFar', sequence: revFar }]
    await show(frame({ sequence: T, region }))
    expect(numberField(10).value).toBe('12')
    expect(numberField(100).value).toBe('10000')
    expect(rowsOf('Forward').map((r) => r.slice(0, 3))).toEqual([['oF', 'oNear', '424'], ['oF', 'oFar', '1,624']])
  })

  it('a largest product typed into the field is the limit of the list', async () => {
    tables.oligos = [{ name: 'oF', sequence: fwd }, { name: 'oNear', sequence: revNear }, { name: 'oFar', sequence: revFar }]
    await show(frame({ sequence: T, region }))
    await typeInto(numberField(100), '1000')
    expect(rowsOf('Forward').map((r) => r.slice(0, 3))).toEqual([['oF', 'oNear', '424']])
    await typeInto(numberField(100), '300')
    expect(text()).toContain('No pair of oligos gives a product of up to 300 bp that contains the region.')
  })

  it('an exact 3′ match typed into the field decides which oligos bind: an oligo that anneals with 12 bases is listed at 12 and not at 14', async () => {
    tables.oligos = [{ name: 'oF', sequence: fwd }, { name: 'oTailed', sequence: tailed }, { name: 'oFar', sequence: revFar }]
    await show(frame({ sequence: T, region }))
    expect(rowsOf('Forward').map((r) => r.slice(0, 3))).toEqual([['oF', 'oTailed', '424'], ['oF', 'oFar', '1,624']]) // the tail is part of the product: 900..1323 = 424 bp
    await typeInto(numberField(10), '14')
    expect(rowsOf('Forward').map((r) => r.slice(0, 3))).toEqual([['oF', 'oFar', '1,624']])
  })

  it('the PCR of the reaction under Manual is run at the exact 3′ match of the header: a second site that holds 12 bases of the primer is found at 12 and not at 14', async () => {
    const primer = T.slice(1000, 1024)
    // the last 12 bases of the primer occur a second time at 2000..2011, preceded by two bases that are not the primer's (the last 14 bases occur once)
    const decoy = [...primer.slice(-14, -12)].map((c) => 'CGTA'['ACGT'.indexOf(c)]).join('') + primer.slice(-12)
    const sequence = T.slice(0, 1998) + decoy + T.slice(2012)
    await show(frame({ sequence, initialPrimers: [{ name: 'oPrimer', sequence: primer }] }))
    expect(rowsOf('Primer')).toEqual([['oPrimer', '2 ⚠', '1024 (fwd), 2012 (fwd)']])
    await typeInto(numberField(10), '14')
    expect(rowsOf('Primer')).toEqual([['oPrimer', '1', '1024 (fwd)']])
  })

  it('the "Match" field decides it too: a full-length match leaves the tailed oligo out', async () => {
    tables.oligos = [{ name: 'oF', sequence: fwd }, { name: 'oTailed', sequence: tailed }, { name: 'oFar', sequence: revFar }]
    await show(frame({ sequence: T, region }))
    const select = everyNode(dom.document.body).find((n) => n.tagName === 'SELECT')!
    await settled(() => {
      select.value = 'full'
      dom.fire(select, 'change', {})
    })
    expect(rowsOf('Forward').map((r) => r.slice(0, 3))).toEqual([['oF', 'oFar', '1,624']])
  })
})
