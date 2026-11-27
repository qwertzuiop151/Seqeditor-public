// The Design view of the PCR window (RegionDesignPanel) designs the two primers whose product is exactly the selected region, names them, and hands the NEW ones to Number oligos, Copy and
// Add to oligo tables; an oligo of the lists that already is the primer at an edge is used as it is, under its own name, and is never handed out as new (issue #208; an oligo that exists
// is measured, not renamed or written a second time). Until now the view was mounted by no test: its chain functions were tested with hand-made arguments and the view by the text of its
// calls. Here the REAL view is mounted (react-dom on the DOM stand-in, workspace/headlessDomForComponentTests.ts) and what it prints and hands on is read. The chain itself
// (oligoListActions.ts, tested on its own) and the embedded OVE Sequence View (which node cannot load) are replaced by recorders; the names are the real store (a stubbed localStorage).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
// React decides at load whether the DOM supports the input event; the stand-in declares none, so it is declared before react-dom loads (typing into the name field is driven below)
await vi.hoisted(async () => {
  // @ts-expect-error -- a plain .mjs script without a declaration file
  const stand = (await import('../../../dev/whole-app-review/stage1/workspace-windows-and-documents/minimal-dom-shim-for-react-dom.mjs')) as { document: Record<string, unknown> }
  stand.document.oninput = null
})
import { mount, settled } from '../../workspace/headlessDomForComponentTests'
// @ts-expect-error -- a plain .mjs script without a declaration file
import * as shim from '../../../dev/whole-app-review/stage1/workspace-windows-and-documents/minimal-dom-shim-for-react-dom.mjs'
import type { ReactElement } from 'react'
import RegionDesignPanel from './RegionDesignView'
import { withPrimerName } from '../cloning/primerNames'
import type { RegionPair } from './primersForRegion'

const chain = vi.hoisted(() => ({ numbered: [] as unknown[], added: [] as unknown[] }))
vi.mock('../cloning/oligoListActions', () => ({
  numberNewOligos: async (args: unknown) => {
    chain.numbered.push(args)
    return { level: 'success', text: 'numbered' }
  },
  addNewOligosToList: async (args: unknown) => {
    chain.added.push(args)
    return { level: 'success', text: 'added' }
  },
}))
vi.mock('./PairSequenceView', () => ({ default: () => null }))

interface ShimNode {
  tagName?: string
  attributes?: Record<string, string>
  childNodes: ShimNode[]
  textContent: string
  value?: string
}
const dom = shim as { document: { body: ShimNode }; window: { toastr?: unknown }; fire(target: unknown, type: string, props?: Record<string, unknown>): unknown }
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
const click = (label: string) => settled(() => void dom.fire(button(label), 'click'))
const isDisabled = (label: string) => button(label).attributes?.disabled === ''
/** The rows of the design table: what the first cell says (a name field's value, or a name in bold, then the line under it), the sequence and the length. */
function designRows() {
  const table = everyNode(dom.document.body).find((n) => n.tagName === 'TABLE' && everyNode(n).find((c) => c.tagName === 'TH')?.textContent === 'Oligo')!
  return everyNode(table)
    .filter((n) => n.tagName === 'TR' && n.childNodes.some((c) => c.tagName === 'TD'))
    .map((tr) => {
      const [first, sequence, length] = tr.childNodes.filter((c) => c.tagName === 'TD')
      const field = everyNode(first).find((n) => n.tagName === 'INPUT')
      return {
        name: field ? field.value! : first.childNodes[0].textContent, // a new oligo has a name field, an oligo of the list its name in bold
        placeholder: field?.attributes?.placeholder,
        line: first.childNodes[1].textContent,
        sequence: sequence.textContent,
        nt: Number(length.textContent),
      }
    })
}

const mounted: Array<{ render: (el: ReactElement) => Promise<void>; unmount: () => Promise<void> }> = []
beforeEach(() => {
  const store = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
  })
  chain.numbered.length = 0
  chain.added.length = 0
})
afterEach(async () => {
  for (const m of mounted.splice(0)) await m.unmount()
  vi.unstubAllGlobals()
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

const T = dna(3000, 7)
const REGION = { start: 1000, end: 1199 } // 200 bp: the product of a pair designed for it is exactly these bases
const LISTS = { tables: [{ name: 'Lab list', folder: false }], merged: { oligos: [] }, refreshFiles: async () => undefined }

let opened: RegionPair[] = []
const view = (tableOligos: { name: string; sequence: string }[] = [], over: Partial<Parameters<typeof RegionDesignPanel>[0]> = {}) => (
  <RegionDesignPanel
    sequence={T}
    region={REGION}
    docTitle="construct.gb"
    editorName="design-test"
    features={{}}
    primers={{}}
    circular
    k={12}
    tables={LISTS as never}
    tableOligos={tableOligos}
    onOpenInManual={(p) => void opened.push(p)}
    {...over}
  />
)
/** The oligo of the list that is the first 24 bases of the region, and the one that is the reverse complement of its last 24: both are used as they are. */
const EDGE_FWD = { name: 'oEdgeFwd', sequence: T.slice(1000, 1024) }
const EDGE_REV = { name: 'oEdgeRev', sequence: rc(T.slice(1176, 1200)) }

describe('two new primers', () => {
  it('start at the first base of the selection and end on its last base, and are named by the construct, the stretch and the direction', async () => {
    await show(view())
    const [fwd, rev] = designRows()
    // independent: the forward primer IS the first bases of the selection, the reverse primer the reverse complement of its last bases
    expect(fwd.sequence).toBe(T.slice(1000, 1000 + fwd.nt))
    expect(rev.sequence).toBe(rc(T.slice(1200 - rev.nt, 1200)))
    expect(fwd.nt + rev.nt).toBeLessThanOrEqual(200)
    // the name is the document without its extension, the stretch counted from base 1, the direction written out
    expect(fwd.name).toBe('construct 1,001-1,200 fwd')
    expect(rev.name).toBe('construct 1,001-1,200 rev')
    expect(fwd.placeholder).toBe('construct 1,001-1,200 fwd')
    expect(fwd.line).toBe('Forward, 5′ end at 1,001')
    expect(rev.line).toBe('Reverse, 5′ end at 1,200')
    expect(text()).toContain('Primers for the selection (200 bp)')
  })

  it('are all handed out: Copy writes "name, tab, sequence" for each, and says how many', async () => {
    const written: string[] = []
    const toasts: string[] = []
    vi.stubGlobal('navigator', { clipboard: { writeText: async (t: string) => void written.push(t) } })
    dom.window.toastr = { success: (m: string) => void toasts.push(m), warning: (m: string) => void toasts.push(`warning: ${m}`) }
    await show(view())
    const [fwd, rev] = designRows()
    await click('Copy')
    expect(written).toEqual([`${fwd.name}\t${fwd.sequence}\n${rev.name}\t${rev.sequence}`])
    expect(toasts).toEqual(['2 oligos copied.'])
  })

  it('are handed to Number oligos and to Add to oligo tables, each as {name, sequence}, with both flagged as not in the list', async () => {
    await show(view())
    const [fwd, rev] = designRows()
    await click('Number oligos')
    await click('Add to oligo tables')
    const asNew = [{ name: fwd.name, sequence: fwd.sequence }, { name: rev.name, sequence: rev.sequence }]
    expect((chain.numbered[0] as { newOligos: unknown }).newOligos).toEqual(asNew)
    expect((chain.added[0] as { newOligos: unknown }).newOligos).toEqual(asNew)
    expect((chain.added[0] as { primers: unknown }).primers).toEqual(asNew.map((o) => ({ ...o, existing: false })))
  })

  it('are handed to the chosen list, which the chain refreshes after it wrote, and Number oligos gets the way to name an oligo in the store the view reads', async () => {
    await show(view())
    await click('Number oligos')
    const args = chain.numbered[0] as { chosen: { name: string }; refreshFiles: unknown; rename: (sequence: string, name: string) => unknown }
    expect(args.chosen.name).toBe('Lab list')
    expect(args.refreshFiles).toBe(LISTS.refreshFiles)
    const [, rev] = designRows()
    await settled(() => void args.rename(rev.sequence, 'oNumbered')) // what Number oligos does for each oligo it numbers
    expect(designRows()[1].name).toBe('oNumbered')
  })

  it('are named by typing into the name field: the name is taken when the field is left, and belongs to that oligo', async () => {
    await show(view())
    const [fwd, rev] = designRows()
    const field = everyNode(dom.document.body).filter((n) => n.tagName === 'INPUT' && n.attributes?.['aria-label'] === 'Oligo name')[1] // the reverse primer's
    await settled(() => {
      ;(field as unknown as { type: string }).type = 'text'
      field.value = 'oTyped'
      dom.fire(field, 'input', {})
    })
    expect(designRows()[1].name).toBe('oTyped') // the draft stays in the field
    await settled(() => void dom.fire(field, 'focusout', {}))
    expect(designRows().map((r) => r.name)).toEqual([fwd.name, 'oTyped'])
    await click('Number oligos')
    expect((chain.numbered[0] as { newOligos: unknown }).newOligos).toEqual([{ name: fwd.name, sequence: fwd.sequence }, { name: 'oTyped', sequence: rev.sequence }])
  })
})

describe('an oligo of the list that is the primer at an edge', () => {
  it('keeps its own name, is used as it is, and is said to be in the list; the other end is designed', async () => {
    await show(view([EDGE_FWD]))
    const [fwd, rev] = designRows()
    expect(fwd.name).toBe('oEdgeFwd')
    expect(fwd.sequence).toBe(EDGE_FWD.sequence)
    expect(fwd.line).toBe('Forward, 5′ end at 1,001, in the oligo list')
    expect(fwd.placeholder).toBeUndefined() // no name field: an oligo of the list is not renamed here
    expect(rev.name).toBe('construct 1,001-1,200 rev')
    expect(rev.line).toBe('Reverse, 5′ end at 1,200')
  })

  it('is not handed out as new: Copy writes the other primer only, Number oligos and Add to oligo tables get it flagged as existing', async () => {
    const written: string[] = []
    const toasts: string[] = []
    vi.stubGlobal('navigator', { clipboard: { writeText: async (t: string) => void written.push(t) } })
    dom.window.toastr = { success: (m: string) => void toasts.push(m), warning: (m: string) => void toasts.push(`warning: ${m}`) }
    await show(view([EDGE_FWD]))
    const [, rev] = designRows()
    await click('Copy')
    expect(written).toEqual([`${rev.name}\t${rev.sequence}`])
    expect(toasts).toEqual(['1 oligo copied.'])
    await click('Number oligos')
    await click('Add to oligo tables')
    const onlyNew = [{ name: rev.name, sequence: rev.sequence }]
    expect((chain.numbered[0] as { newOligos: unknown }).newOligos).toEqual(onlyNew)
    expect((chain.added[0] as { newOligos: unknown }).newOligos).toEqual(onlyNew)
    expect((chain.added[0] as { primers: unknown }).primers).toEqual([
      { name: 'oEdgeFwd', sequence: EDGE_FWD.sequence, existing: true },
      { name: rev.name, sequence: rev.sequence, existing: false },
    ])
  })

  it('leaves nothing to hand out when the list holds both ends: Copy, Number oligos and Add to oligo tables are disabled', async () => {
    await show(view([EDGE_FWD, EDGE_REV]))
    const rows = designRows()
    expect(rows.map((r) => r.name)).toEqual(['oEdgeFwd', 'oEdgeRev'])
    expect(rows.map((r) => r.line)).toEqual(['Forward, 5′ end at 1,001, in the oligo list', 'Reverse, 5′ end at 1,200, in the oligo list'])
    expect(['Copy', 'Number oligos', 'Add to oligo tables'].map(isDisabled)).toEqual([true, true, true])
  })

  it('and with a new primer the three buttons are enabled', async () => {
    await show(view([EDGE_FWD]))
    expect(['Copy', 'Number oligos', 'Add to oligo tables'].map(isDisabled)).toEqual([false, false, false])
  })
})

describe('a name the user gave', () => {
  it('is shown in the row of the oligo it was given to, by its sequence, also when it is given after the view is open', async () => {
    await show(view())
    const before = designRows()
    expect(before[1].name).toBe('construct 1,001-1,200 rev')
    await settled(() => void withPrimerName({}, before[1].sequence, 'oMine'))
    const after = designRows()
    expect(after.map((r) => r.name)).toEqual(['construct 1,001-1,200 fwd', 'oMine'])
    expect(after[1].placeholder).toBe('construct 1,001-1,200 rev') // the placeholder is still the name it would get
  })

  it('is what Copy writes and what the PCR check calls the primer', async () => {
    const written: string[] = []
    vi.stubGlobal('navigator', { clipboard: { writeText: async (t: string) => void written.push(t) } })
    dom.window.toastr = { success: () => undefined, warning: () => undefined }
    await show(view())
    const before = designRows()
    await settled(() => void withPrimerName({}, before[0].sequence, 'oMineFwd'))
    await click('Copy')
    expect(written[0].split('\n')[0]).toBe(`oMineFwd\t${before[0].sequence}`)
    expect(text()).toContain('PCR check: oMineFwd + construct 1,001-1,200 rev')
  })
})

describe('Open in Manual', () => {
  it('hands over the designed pair: the two primers under their names, their sequences and the product that is the selection', async () => {
    opened = []
    await show(view([EDGE_FWD]))
    const [fwd, rev] = designRows()
    await click('Open in Manual')
    expect(opened.map((p) => [p.fwd.names, p.fwd.sequence, p.rev.names, p.rev.sequence, p.length])).toEqual([[['oEdgeFwd'], fwd.sequence, [rev.name], rev.sequence, 200]])
  })
})
