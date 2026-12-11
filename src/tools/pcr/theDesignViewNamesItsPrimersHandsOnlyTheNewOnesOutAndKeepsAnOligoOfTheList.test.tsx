// The Design view of the PCR window (RegionDesignPanel) designs the two primers whose product is exactly the selected region, names them, and hands the NEW ones to Number oligos, Copy and
// Add to oligo tables; an oligo of the lists that already is the primer at an edge is used as it is, under its own name, and is never handed out as new (issue #208; an oligo that exists
// is measured, not renamed or written a second time). Until now the view was mounted by no test: its chain functions were tested with hand-made arguments and the view by the text of its
// calls. Here the REAL view is mounted (react-dom on the DOM stand-in, workspace/headlessDomForComponentTests.ts) and what it prints and hands on is read. The chain itself
// (oligoListActions.ts, tested on its own) and the embedded OVE Sequence View (which node cannot load) are replaced by recorders; the names are the real store (a stubbed localStorage).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import '../../workspace/headlessDomDeclaresTheInputEvent'
import { mount, settled } from '../../workspace/headlessDomForComponentTests'
import type { ReactElement } from 'react'
import RegionDesignPanel from './RegionDesignView'
import { withPrimerName } from '../cloning/primerNames'
import type { RegionPair } from './primersForRegion'
import { dnaFromLowBits, rc } from '../cloning/cloningTestSequences'
import { memoryStorage } from '../../enzymes/localStorageMock'
import { dom, everyNode, pageText, type ShimNode } from '../../workspace/headlessDomNodesForComponentTests'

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
  vi.stubGlobal('localStorage', memoryStorage())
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

const T = dnaFromLowBits(3000, 7)
const REGION = { start: 1000, end: 1199 } // 200 bp: the product of a pair designed for it is exactly these bases
const LISTS = { tables: [{ name: 'Lab list', folder: false, parse: { oligos: [], skipped: 0 } }], merged: { oligos: [] }, refreshFiles: async () => undefined }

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
    expect(pageText()).toContain('Primers for the selection (200 bp)')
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

  it('are handed to Number oligos and, once named, to Add to oligo tables, each as {name, sequence}, with both flagged as not in the list', async () => {
    await show(view())
    const [fwd, rev] = designRows()
    // issue #239: Add to oligo tables is disabled while default names remain
    expect(isDisabled('Add to oligo tables')).toBe(true)
    await click('Number oligos')
    const asNew = [{ name: fwd.name, sequence: fwd.sequence }, { name: rev.name, sequence: rev.sequence }]
    expect((chain.numbered[0] as { newOligos: unknown }).newOligos).toEqual(asNew)
    await settled(() => {
      void withPrimerName({}, fwd.sequence, 'oNew1')
      void withPrimerName({}, rev.sequence, 'oNew2')
    })
    await click('Add to oligo tables')
    const asNamed = [{ name: 'oNew1', sequence: fwd.sequence }, { name: 'oNew2', sequence: rev.sequence }]
    expect((chain.added[0] as { newOligos: unknown }).newOligos).toEqual(asNamed)
    expect((chain.added[0] as { primers: unknown }).primers).toEqual(asNamed.map((o) => ({ ...o, existing: false })))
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
    expect(fwd.line).toBe('Forward, 5′ end at 1,001, in the oligo table')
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
    expect((chain.numbered[0] as { newOligos: unknown }).newOligos).toEqual([{ name: rev.name, sequence: rev.sequence }])
    await settled(() => void withPrimerName({}, rev.sequence, 'oNewRev'))
    await click('Add to oligo tables')
    const onlyNew = [{ name: 'oNewRev', sequence: rev.sequence }]
    expect((chain.added[0] as { newOligos: unknown }).newOligos).toEqual(onlyNew)
    expect((chain.added[0] as { primers: unknown }).primers).toEqual([
      { name: 'oEdgeFwd', sequence: EDGE_FWD.sequence, existing: true },
      { name: 'oNewRev', sequence: rev.sequence, existing: false },
    ])
  })

  it('leaves nothing to hand out when the list holds both ends: Copy, Number oligos and Add to oligo tables are disabled', async () => {
    await show(view([EDGE_FWD, EDGE_REV]))
    const rows = designRows()
    expect(rows.map((r) => r.name)).toEqual(['oEdgeFwd', 'oEdgeRev'])
    expect(rows.map((r) => r.line)).toEqual(['Forward, 5′ end at 1,001, in the oligo table', 'Reverse, 5′ end at 1,200, in the oligo table'])
    expect(['Copy', 'Number oligos', 'Add to oligo tables'].map(isDisabled)).toEqual([true, true, true])
  })

  it('and with a new unnumbered primer Copy and Number oligos are enabled while Add waits until it is named', async () => {
    await show(view([EDGE_FWD]))
    expect(['Copy', 'Number oligos', 'Add to oligo tables'].map(isDisabled)).toEqual([false, false, true])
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
    expect(pageText()).toContain('PCR check: oMineFwd + construct 1,001-1,200 rev')
  })
})

// 29.11.2026: THE CHOSEN LIST DEFINES THE NAMES of the oligos it holds (cloning/primerNames.ts ownPrimerName, the one function Custom cloning asks as well). Here the list is chosen and switched OFF for
// the design (`tableOligos` empty), so that a primer it holds is not "existing" but new, and its name must still be the list's, whatever was remembered for it; a finished chain says why it is finished.
describe('the chosen list gives the names of the oligos it holds', () => {
  const listsHolding = (oligos: { name: string; sequence: string }[]) => ({ ...LISTS, tables: [{ name: 'Lab list', folder: false, parse: { oligos, skipped: 0 } }] })
  /** The two primers the view designs for the region, read from a first look at the view with no list. */
  async function designed() {
    const m = await show(view())
    const rows = designRows()
    await m.unmount()
    mounted.splice(mounted.indexOf(m), 1)
    return rows
  }
  const nameCells = (text: string) => everyNode(dom.document.body).filter((n) => n.attributes?.title === text)
  const unmountAll = async () => {
    for (const m of mounted.splice(0)) await m.unmount()
  }
  const FROM_LIST = 'Name from Lab list, which holds this oligo'

  it('a new primer the list holds is shown under the name the list gives it, although another name was remembered for it, and it has no field to change the name in', async () => {
    const [fwd] = await designed()
    await settled(() => void withPrimerName({}, fwd.sequence, 'oRemembered')) // given earlier, e.g. by numbering with another list
    await show(view([], { tables: listsHolding([{ name: 'oLab001', sequence: `5'-${fwd.sequence.toLowerCase()}-3'` }]) as never }))
    const [f, r] = designRows()
    expect(f.name).toBe('oLab001')
    expect(f.placeholder).toBeUndefined() // read-only: no name field
    expect(nameCells(FROM_LIST)).toHaveLength(1) // the tooltip says where the name comes from, on that one name only
    expect(f.line).toBe('Forward, 5′ end at 1,001') // it is still a new primer of this design, not "in the oligo table"
    expect(r.name).toBe('construct 1,001-1,200 rev') // the other primer is named in its field as before
    expect(r.placeholder).toBe('construct 1,001-1,200 rev')
  })

  it('the remembered name is not lost: with no list that holds the primer it is shown again, and what is remembered was never overwritten by a name of the list', async () => {
    const [fwd] = await designed()
    await settled(() => void withPrimerName({}, fwd.sequence, 'oRemembered'))
    const m = await show(view([], { tables: listsHolding([{ name: 'oLab001', sequence: fwd.sequence }]) as never }))
    expect(designRows()[0].name).toBe('oLab001')
    await m.unmount()
    mounted.splice(mounted.indexOf(m), 1)
    await show(view([], { tables: listsHolding([]) as never }))
    expect(designRows()[0].name).toBe('oRemembered')
  })

  it('hands Number oligos the name of the list for the primer it holds, and numbering stays possible while the list lacks the other one (Add waits until named)', async () => {
    const [fwd, rev] = await designed()
    await show(view([], { tables: listsHolding([{ name: 'oLab001', sequence: fwd.sequence }]) as never }))
    expect(['Number oligos', 'Add to oligo tables'].map(isDisabled)).toEqual([false, true])
    await click('Number oligos')
    expect((chain.numbered[0] as { newOligos: unknown }).newOligos).toEqual([{ name: 'oLab001', sequence: fwd.sequence }, { name: rev.name, sequence: rev.sequence }])
  })

  it('every new primer named and held by the chosen list: both buttons are disabled and say why, on the buttons and beside the tile', async () => {
    const [fwd, rev] = await designed()
    await show(view([], { tables: listsHolding([{ name: 'oLab001', sequence: fwd.sequence }, { name: 'oLab002', sequence: rev.sequence }]) as never }))
    expect(designRows().map((r) => r.name)).toEqual(['oLab001', 'oLab002'])
    const SAID = 'Every new oligo has its name and is in Lab list.'
    expect(['Number oligos', 'Add to oligo tables'].map(isDisabled)).toEqual([true, true])
    expect(['Number oligos', 'Add to oligo tables'].map((l) => button(l).attributes?.title)).toEqual([SAID, SAID])
    expect(pageText()).toContain(SAID)
  })

  it('a primer that is an oligo of the lab keeps its name in the tables, unless the chosen list holds the same bases under another name: then it is shown under that one', async () => {
    await show(view([EDGE_FWD]))
    expect(designRows()[0].name).toBe('oEdgeFwd')
    await unmountAll()
    await show(view([EDGE_FWD], { tables: listsHolding([{ name: 'oOther', sequence: EDGE_FWD.sequence }]) as never }))
    const [fwd, rev] = designRows()
    expect(fwd.name).toBe('oOther')
    expect(fwd.line).toBe('Forward, 5′ end at 1,001, in the oligo table') // still an oligo of the lab, not a new one
    expect(rev.name).toBe('construct 1,001-1,200 rev')
  })

  it('both primers are oligos of the lab already: nothing new, and the buttons say that', async () => {
    await show(view([EDGE_FWD, EDGE_REV]))
    const SAID = 'The design has no new oligo to number.'
    expect(['Number oligos', 'Add to oligo tables'].map((l) => button(l).attributes?.title)).toEqual([SAID, SAID])
    expect(pageText()).toContain(SAID)
  })

  it('a button that can act has no such sentence as its tooltip, and Add explains why it waits while unnumbered', async () => {
    await show(view())
    expect(['Number oligos', 'Add to oligo tables'].map((l) => button(l).attributes?.title)).toEqual([undefined, 'Number or name the new oligos before adding them to a table.'])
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
