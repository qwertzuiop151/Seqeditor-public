// The Silent mutations window as the user operates it, on the REAL window (SilentMutationsView, its real enzyme picker and the real tool that opens it), mounted with react-dom on the DOM stand-in
// (workspace/headlessDomForComponentTests.ts). Only the OVE sequence view below the controls is a stand-in: it records what the window hands it (the sites to mark, the marks, the selection).
// What this pins is what the window DOES with what the pure functions of silentWindowDerivations.ts work out, which those tests cannot see (review findings cst-02 and cst-08; the window
// "cannot be imported in the node run" was the reason these were source guards, and it is not true any more):
//  - the protein check is made over the changes that are TICKED, and Apply is off while they would change it;
//  - Apply writes the one changed base at its place on the plus strand (mirrored and complemented for a gene on the minus strand), with the bases it was made from as what it expects;
//  - a change that went in turns Apply off and says so; a Cancel or a refusal does not;
//  - the sentences under the proposals say which site cannot be removed and where, and which does not occur, only where nothing else is offered;
//  - a goal switch clears the chosen sites in the window and in what is remembered; what is remembered is the list of sites to REMOVE, under its own key;
//  - the map keeps the overview of all removable sites after one is picked, and its caption counts what is picked and what else is marked.
import { vi } from 'vitest'
// the stand-in's document has no `oninput`, so react-dom would decide at load that the input event is unsupported; it is declared before react-dom loads
await vi.hoisted(async () => {
  // @ts-expect-error -- a plain .mjs script without a declaration file
  const s = await import('../../../dev/whole-app-review/stage1/workspace-windows-and-documents/minimal-dom-shim-for-react-dom.mjs')
  ;(s.document as { oninput?: null }).oninput = null
})
import { mount, settled } from '../../workspace/headlessDomForComponentTests'
// @ts-expect-error -- a plain .mjs script without a declaration file
import * as shim from '../../../dev/whole-app-review/stage1/workspace-windows-and-documents/minimal-dom-shim-for-react-dom.mjs'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import SilentMutationsView, { type SilentPayload } from './SilentMutationsView'
import { silentMutationsTool } from './silentTool'
import { SILENT_MOTIFS_KEY } from '../codon/avoidMotifs'
import { revComp } from '../../util/dna'
import type { ToolResultApi } from '../toolTypes'

// the editor's annotations come from the OVE store, which the node run cannot load: a stand-in answers with the feature object the test sets
const editor = vi.hoisted(() => ({ features: undefined as Record<string, unknown> | undefined }))
vi.mock('../../ove/selectors', () => ({ getSeqData: () => ({ features: editor.features }) }))

// the embedded sequence view is the real OVE Sequence View (lazy, the OVE store behind it): a stand-in that keeps the props the window gave it
interface MapProps {
  enzymeNames?: string[]
  marks?: { start: number; end: number; name: string; color: string }[]
  selection?: { start: number; end: number }
  onCutsiteClick?: (name: string) => void
}
const map = vi.hoisted(() => ({ props: null as MapProps | null }))
vi.mock('../../enzymes/SelectionSequenceView', () => ({
  default: (props: MapProps) => {
    map.props = props
    return null
  },
}))

// ---- the DOM of the window ------------------------------------------------------------------------------------------------------------------------------------------------------------
interface ShimNode {
  tagName?: string
  attributes?: Record<string, string>
  childNodes: ShimNode[]
  textContent: string
  checked?: boolean
  value?: string
  type?: string
}
const dom = shim as { document: { body: ShimNode }; fire(target: unknown, type: string, props?: Record<string, unknown>): unknown }
const everyNode = (n: ShimNode = dom.document.body, out: ShimNode[] = []): ShimNode[] => {
  out.push(n)
  for (const c of n.childNodes) everyNode(c, out)
  return out
}
const buttonStarting = (text: string): ShimNode => {
  const found = everyNode().find((n) => n.tagName === 'BUTTON' && n.textContent.startsWith(text))
  if (!found) throw new Error(`no button "${text}" in: ${dom.document.body.textContent}`)
  return found
}
const isOff = (n: ShimNode) => !!n.attributes && 'disabled' in n.attributes
const checkboxes = () => everyNode().filter((n) => n.tagName === 'INPUT' && n.attributes?.type === 'checkbox')
const pageText = () => dom.document.body.textContent
const click = (n: ShimNode) => settled(() => void dom.fire(n, 'click'))
/** Let the lazy sequence view load, the promises of Apply come back, and what follows render. */
const flush = async () => {
  for (let i = 0; i < 4; i++) await settled(() => new Promise<void>((r) => setTimeout(r, 2)))
}
/** The names on the chips the picker shows (the header and the frame line hold a <strong> too). */
const chipNames = () => everyNode().filter((n) => n.tagName === 'STRONG').map((n) => n.textContent)
/** Type into the picker's field and press its Add button, as the user does. */
const addSite = async (token: string) => {
  const field = everyNode().find((n) => n.tagName === 'INPUT' && n.attributes?.placeholder === 'Enzyme name or DNA motif')!
  field.type = 'text' // a browser's input has a type; the stand-in's has none until it is given one, and react-dom reads it
  field.value = token
  await settled(() => void dom.fire(field, 'input', {}))
  await click(buttonStarting('Add'))
  await flush()
}
const tick = async (box: ShimNode) => {
  box.type = 'checkbox'
  box.checked = !box.checked // the click of a browser flips the box before it reports it
  await settled(() => void dom.fire(box, 'click'))
  await flush()
}

// ---- the storage, the editor, the window --------------------------------------------------------------------------------------------------------------------------------------------
const stored = new Map<string, string>()
const mounted: Array<{ unmount: () => Promise<void> }> = []
beforeEach(() => {
  stored.clear()
  map.props = null
  editor.features = undefined
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => stored.get(k) ?? null,
    setItem: (k: string, v: string) => void stored.set(k, v),
    removeItem: (k: string) => void stored.delete(k),
  })
})
afterEach(async () => {
  for (const m of mounted.splice(0)) await m.unmount()
  vi.unstubAllGlobals()
})

const FLANK = 'TTTTTTTTTT'
/** What the tool hands the window for a CDS over [start, end] of `sequence` (the whole CDS selected), as the app's own tool does it. */
async function openOn(sequence: string, feature: { start: number; end: number; strand: 1 | -1 }, selection = { start: feature.start, end: feature.end }): Promise<SilentPayload> {
  editor.features = { f1: { id: 'f1', name: 'x', type: 'CDS', ...feature } }
  const result = await silentMutationsTool.run({ editorName: 'ed', sequence, circular: false, selection, docTitle: 'pX', openSequences: [] })
  return result!.payload as SilentPayload
}
const replaceRange = vi.fn<ToolResultApi['replaceRange']>()
const selectRange = vi.fn<ToolResultApi['selectRange']>()
async function show(payload: SilentPayload, remembered?: unknown[]): Promise<void> {
  if (remembered) stored.set(SILENT_MOTIFS_KEY, JSON.stringify(remembered))
  replaceRange.mockReset().mockResolvedValue(true)
  selectRange.mockReset()
  map.props = null
  mounted.push(await mount(<SilentMutationsView payload={payload} api={{ replaceRange, selectRange } as unknown as ToolResultApi} />))
  await flush()
  // the embedded sequence view is loaded lazily: wait until it has been given its props, however long the loader takes (a condition, not a time)
  for (let i = 0; i < 400 && map.props === null; i++) await settled(() => new Promise<void>((r) => setTimeout(r, 5)))
  expect(map.props, 'the sequence view under the controls was never rendered').not.toBeNull()
}
const motif = (m: string) => ({ motif: m, label: m, fromEnzyme: false })

// ---- two sites that rewrite one codon --------------------------------------------------------------------------------------------------------------------------------------------------
// ATG CGA GCT AAA GAA CTG GGT TAA (Met Arg Ala Lys Glu Leu Gly stop). ATGC lies over 0..3 and GCGA over 2..5, both over the Arg codon CGA. The cheapest silent way to remove ATGC is CGA to AGA (the
// first base of the codon), the cheapest for GCGA is CGA to CGT (the third base): each is Arg, and the two written together read AGT, Ser. Worked out by hand.
const CODING = 'ATGCGAGCTAAAGAACTGGGTTAA'
const TWO_SITES = [motif('ATGC'), motif('GCGA')]

describe('the protein check and Apply are over the changes that are ticked', () => {
  it('two sites that rewrite one codon: the first is ticked, the second is not; the window says the protein is unchanged and offers one change', async () => {
    await show(await openOn(FLANK + CODING + FLANK, { start: 10, end: 33, strand: 1 }), TWO_SITES)
    expect(pageText()).toContain('2 proposals, ordered by number of base changes. Protein unchanged.')
    expect(checkboxes().map((b) => b.checked)).toEqual([true, false])
    expect(pageText()).not.toContain('WARNING')
    const apply = buttonStarting('Apply')
    expect(apply.textContent).toBe('Apply 1 base change at 1 site')
    expect(isOff(apply)).toBe(false)
    // ONE Apply for what is ticked (removing an enzyme that cuts four times is one decision, not four), and it is the main action of the window: a blue button
    expect(everyNode().filter((n) => n.tagName === 'BUTTON' && n.textContent.startsWith('Apply'))).toHaveLength(1)
    expect(apply.attributes?.class).toContain('bp3-intent-primary')
  })

  it('ticking the second as well: written together the two rewrite the codon to another amino acid, the window says so and Apply is off; untick it and it is on again', async () => {
    await show(await openOn(FLANK + CODING + FLANK, { start: 10, end: 33, strand: 1 }), TWO_SITES)
    await tick(checkboxes()[1])
    expect(checkboxes().map((b) => b.checked)).toEqual([true, true])
    expect(pageText()).toContain('WARNING: the protein would change.')
    expect(pageText()).not.toContain('Protein unchanged.')
    expect(buttonStarting('Apply').textContent).toBe('Apply 2 base changes at 2 sites')
    expect(isOff(buttonStarting('Apply'))).toBe(true)
    await tick(checkboxes()[1])
    expect(pageText()).toContain('Protein unchanged.')
    expect(isOff(buttonStarting('Apply'))).toBe(false)
  })

  it('nothing ticked: no change to write, Apply is off, and the protein is unchanged', async () => {
    await show(await openOn(FLANK + CODING + FLANK, { start: 10, end: 33, strand: 1 }), TWO_SITES)
    await tick(checkboxes()[0])
    expect(checkboxes().map((b) => b.checked)).toEqual([false, false])
    expect(isOff(buttonStarting('Apply'))).toBe(true)
    expect(pageText()).toContain('Protein unchanged.')
    expect(pageText()).toContain('Select one change per site.')
  })
})

describe('Apply writes the changed base at its place, with the base it was made from as what it expects', () => {
  it('a gene on the plus strand: the C at coding base 4 (construct base 14) becomes A', async () => {
    await show(await openOn(FLANK + CODING + FLANK, { start: 10, end: 33, strand: 1 }), TWO_SITES)
    await click(buttonStarting('Apply'))
    await flush()
    // coding index 3 is plus position 10 + 3; the one edit of the ticked row is C to A (CGA to AGA)
    expect(replaceRange.mock.calls).toEqual([['ed', 13, 13, 'A', { label: 'Silent mutations', what: 'the site removal', expected: 'C' }]])
  })

  it('a gene on the minus strand: the plus strand holds the mirrored base and its complement (G at 30 becomes T)', async () => {
    await show(await openOn(FLANK + revComp(CODING) + FLANK, { start: 10, end: 33, strand: -1 }), TWO_SITES)
    await click(buttonStarting('Apply'))
    await flush()
    // the gene fills plus 10..33 and is read from 33 down: coding index 3 is plus position 33 - 3 = 30; the plus strand holds the complement of C, G, and the new coding base A is T there
    expect(replaceRange.mock.calls).toEqual([['ed', 30, 30, 'T', { label: 'Silent mutations', what: 'the site removal', expected: 'G' }]])
  })

  it('with both ticked Apply is off, and clicking it writes nothing', async () => {
    await show(await openOn(FLANK + CODING + FLANK, { start: 10, end: 33, strand: 1 }), TWO_SITES)
    await tick(checkboxes()[1])
    await click(buttonStarting('Apply'))
    await flush()
    expect(replaceRange).not.toHaveBeenCalled()
  })
})

describe('after a change went in', () => {
  it('Apply is off and says why, and the window says the proposals refer to the sequence before; a second click writes nothing', async () => {
    await show(await openOn(FLANK + CODING + FLANK, { start: 10, end: 33, strand: 1 }), TWO_SITES)
    expect(pageText()).not.toContain('Reopen the module to update.')
    await click(buttonStarting('Apply'))
    await flush()
    const apply = buttonStarting('Apply')
    expect(isOff(apply)).toBe(true)
    expect(apply.attributes?.title).toBe('Proposals refer to the sequence before the applied changes. Reopen the module to update.')
    expect(pageText()).toContain('Proposals refer to the sequence before the applied changes. Reopen the module to update.')
    await click(apply)
    await flush()
    expect(replaceRange).toHaveBeenCalledTimes(1)
  })

  it('a Cancel in the dialog (replaceRange gives false) leaves Apply on and says nothing of an applied change', async () => {
    await show(await openOn(FLANK + CODING + FLANK, { start: 10, end: 33, strand: 1 }), TWO_SITES)
    replaceRange.mockResolvedValue(false)
    await click(buttonStarting('Apply'))
    await flush()
    expect(isOff(buttonStarting('Apply'))).toBe(false)
    expect(pageText()).not.toContain('Reopen the module to update.')
    await click(buttonStarting('Apply'))
    await flush()
    expect(replaceRange).toHaveBeenCalledTimes(2) // the same change is offered again, and asked for again
  })
})

// ---- the sentences under the proposals ------------------------------------------------------------------------------------------------------------------------------------------------
// CAT GAC CAC GTT = His Asp His Val. ACGT lies at 7..10 across CAC and GTT; CATG, the other listed site, at 0..3. Of the synonymous rewrites only CAC to CAT breaks ACGT, and that makes CATG at 6..9.
const BLOCKED = 'CATGACCACGTT'
const warnBoxes = () => everyNode().filter((n) => n.tagName === 'DIV' && /cannot be removed|no occurrence/.test(n.textContent) && !n.childNodes.some((c) => c.tagName === 'DIV'))

describe('the sentences under the proposals of a removal', () => {
  it('a site that only a rewrite creating the other listed site would remove is named with its place on the plus strand, counted from 1, and the other site has its row', async () => {
    await show(await openOn(BLOCKED, { start: 0, end: 11, strand: 1 }), [motif('ACGT'), motif('CATG')])
    expect(warnBoxes().map((n) => n.textContent)).toEqual(['ACGT 8-11: cannot be removed without creating a site of another listed motif.'])
    expect(pageText()).toContain('1 proposal, ordered by number of base changes.')
  })

  it('on a gene on the minus strand the place is the mirrored one (the same site is plus 2 to 5 of the 12 bases)', async () => {
    await show(await openOn(revComp(BLOCKED), { start: 0, end: 11, strand: -1 }), [motif('ACGT'), motif('CATG')])
    expect(warnBoxes().map((n) => n.textContent)).toEqual(['ACGT 2-5: cannot be removed without creating a site of another listed motif.'])
  })

  it('a listed site that does not occur is said not to occur only where no row is offered', async () => {
    await show(await openOn(BLOCKED, { start: 0, end: 11, strand: 1 }), [motif('CATG'), motif('GGATCC')])
    expect(pageText()).toContain('1 proposal, ordered by number of base changes.')
    expect(warnBoxes()).toEqual([])
    expect(pageText()).not.toContain('no occurrence')
    await tick(checkboxes()[0]) // a row that is not ticked is still a row
    expect(warnBoxes()).toEqual([])
  })

  it('and where no row is offered, it is said, and the Met and Trp sentence is not said of it', async () => {
    await show(await openOn(BLOCKED, { start: 0, end: 11, strand: 1 }), [motif('GGATCC')])
    expect(warnBoxes().map((n) => n.textContent)).toEqual(['GGATCC: no occurrence in the selected coding region.'])
  })
})

// ---- where the sites are searched ---------------------------------------------------------------------------------------------------------------------------------------------------
// The selection is the SEARCH range, the frame comes from the annotation (#81): the window searches the stretch of the coding sequence the selection covers and nothing else.
describe('the sites are searched in the selection only', () => {
  const SEQ = 'ATGGAATTCAAAGGATCCTAA' // ATG GAA TTC AAA GGA TCC TAA: EcoRI GAATTC at 3..8 (1-based 4-9) and BamHI GGATCC at 12..17 (13-18)

  it('a selection that holds the BamHI site and not the EcoRI site offers the BamHI site only, and says nothing of the EcoRI site that is not there', async () => {
    await show(await openOn(SEQ, { start: 0, end: 20, strand: 1 }, { start: 12, end: 20 }), [motif('GAATTC'), motif('GGATCC')])
    expect(pageText()).toContain('selection 9 bp · coding region 21 bp')
    expect(pageText()).toContain('1 proposal, ordered by number of base changes.')
    expect(pageText()).toContain('GGATCC 13-18')
    expect(pageText()).not.toContain('GAATTC 4-9')
    expect(pageText()).not.toContain('no occurrence')
  })

  it('the whole gene selected offers both (control)', async () => {
    await show(await openOn(SEQ, { start: 0, end: 20, strand: 1 }), [motif('GAATTC'), motif('GGATCC')])
    expect(pageText()).toContain('2 proposals, ordered by number of base changes.')
    expect(pageText()).toContain('GAATTC 4-9')
    expect(pageText()).toContain('GGATCC 13-18')
  })

  it('a selection inside an intron of a joined CDS shares no coding base with it: nothing is searched, the site in the exon is not offered, and the window says it does not occur', async () => {
    // exon 1 at 0..11 (ATG GAA TTC AAA), an intron of 18 bases, exon 2 at 30..38 (GGT TCT TAA): the EcoRI site GAATTC lies in exon 1
    const sequence = 'ATGGAATTCAAA' + 'ACACACACACACACACAC' + 'GGTTCTTAA'
    const joined = { start: 0, end: 38, strand: 1 as const }
    editor.features = { f1: { id: 'f1', name: 'x', type: 'CDS', ...joined, locations: [{ start: 0, end: 11 }, { start: 30, end: 38 }] } }
    const open = async (selection: { start: number; end: number }) =>
      (await silentMutationsTool.run({ editorName: 'ed', sequence, circular: false, selection, docTitle: 'pX', openSequences: [] }))!.payload as SilentPayload
    await show(await open({ start: 15, end: 25 }), [motif('GAATTC')])
    expect(pageText()).toContain('selection 11 bp · coding region 21 bp')
    expect(pageText()).not.toContain('proposal')
    expect(warnBoxes().map((n) => n.textContent)).toEqual(['GAATTC: no occurrence in the selected coding region.'])
    // control: the selection over exon 1 finds it
    await mounted.pop()!.unmount()
    await show(await open({ start: 0, end: 20 }), [motif('GAATTC')])
    expect(pageText()).toContain('1 proposal, ordered by number of base changes.')
    expect(pageText()).toContain('GAATTC 4-9')
  })
})

// ---- the goals and what is remembered ------------------------------------------------------------------------------------------------------------------------------------------
describe('the list of sites', () => {
  it('is what was remembered, and is shown as chips', async () => {
    await show(await openOn(BLOCKED, { start: 0, end: 11, strand: 1 }), [motif('CATG')])
    expect(chipNames()).toContain('CATG')
    expect(pageText()).toContain('1 proposal, ordered by number of base changes.')
  })

  it('under "Remove a site" it is remembered when it changes, under the key of this window and no other', async () => {
    await show(await openOn(BLOCKED, { start: 0, end: 11, strand: 1 }))
    await addSite('CATG')
    expect(JSON.parse(stored.get(SILENT_MOTIFS_KEY)!)).toEqual([motif('CATG')])
    expect([...stored.keys()]).toEqual([SILENT_MOTIFS_KEY])
  })

  it('a goal switch clears the chosen sites in the window and in what is remembered, and the goal that is in force is not a switch', async () => {
    await show(await openOn(BLOCKED, { start: 0, end: 11, strand: 1 }), [motif('CATG')])
    await click(buttonStarting('Remove a site'))
    expect(JSON.parse(stored.get(SILENT_MOTIFS_KEY)!)).toEqual([motif('CATG')]) // the same goal: nothing is cleared
    expect(pageText()).toContain('1 proposal, ordered by number of base changes.')
    await click(buttonStarting('Introduce a site'))
    await flush()
    expect(JSON.parse(stored.get(SILENT_MOTIFS_KEY)!)).toEqual([])
    expect(pageText()).toContain('Select an enzyme or enter a motif.')
    expect(pageText()).not.toContain('proposal')
  })

  it('under "Introduce a site" a list is for this session only: it is not remembered, so the next window does not open on it as sites to remove', async () => {
    await show(await openOn(BLOCKED, { start: 0, end: 11, strand: 1 }))
    await click(buttonStarting('Introduce a site'))
    await addSite('GGATCC')
    expect(chipNames()).toContain('GGATCC')
    expect(JSON.parse(stored.get(SILENT_MOTIFS_KEY)!)).toEqual([]) // what the switch cleared, and nothing since
    await click(buttonStarting('Remove a site'))
    await flush()
    expect(JSON.parse(stored.get(SILENT_MOTIFS_KEY)!)).toEqual([])
    await addSite('CATG')
    expect(JSON.parse(stored.get(SILENT_MOTIFS_KEY)!)).toEqual([motif('CATG')]) // under "Remove a site" it is remembered again
  })
})

// ---- the sequence view below -----------------------------------------------------------------------------------------------------------------------------------------------------------
describe('the sequence view under the controls', () => {
  const SEQ = 'ATGGAATTCAAAGGATCCTAA' // ATG GAA TTC AAA GGA TCC TAA: EcoRI GAATTC at 3..8 and BamHI GGATCC at 12..17

  it('marks every enzyme with a site that can be removed, and picking one does not unmark the others: it comes first, the rest stay', async () => {
    await show(await openOn(SEQ, { start: 0, end: 20, strand: 1 }))
    const overview = [...map.props!.enzymeNames!]
    expect(overview).toContain('EcoRI')
    expect(overview).toContain('BamHI')
    expect(overview.length).toBeGreaterThan(2)
    await addSite('EcoRI')
    const after = map.props!.enzymeNames!
    expect(after[0]).toBe('EcoRI')
    expect([...after].sort()).toEqual([...overview].sort())
    // the caption counts what is picked and what else is marked; the range is the selection counted from 1, the proposals the rows of the one site picked
    expect(pageText()).toContain(`1-21 · 1 proposal · 1 selected, ${overview.length - 1} further enzymes with a removable site`)
    expect(map.props!.selection).toEqual({ start: 0, end: 20 })
  })

  it('a click on a cut site of the map picks that enzyme: the same chip as a typed name, the others still marked, and the list remembered', async () => {
    await show(await openOn(SEQ, { start: 0, end: 20, strand: 1 }))
    const overview = [...map.props!.enzymeNames!]
    await settled(() => map.props!.onCutsiteClick!('BamHI'))
    await flush()
    expect(map.props!.enzymeNames![0]).toBe('BamHI')
    expect([...map.props!.enzymeNames!].sort()).toEqual([...overview].sort())
    expect(JSON.parse(stored.get(SILENT_MOTIFS_KEY)!)).toEqual([{ motif: 'GGATCC', label: 'BamHI', fromEnzyme: true }])
    await settled(() => map.props!.onCutsiteClick!('BamHI')) // clicking a site that is picked already is harmless
    await flush()
    expect(JSON.parse(stored.get(SILENT_MOTIFS_KEY)!)).toHaveLength(1)
  })
})
