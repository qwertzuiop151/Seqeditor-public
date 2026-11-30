// The Silent mutations window as the user operates it, on the REAL window (SilentMutationsView, its real enzyme picker and the real tool that opens it), mounted with react-dom on the DOM stand-in
// (workspace/headlessDomForComponentTests.ts). Only the OVE sequence view below the controls is a stand-in: it records what the window hands it (the sites to mark, the marks, the selection).
// What this pins is what the window DOES with what the pure functions of silentWindowDerivations.ts work out, which those tests cannot see (review findings cst-02 and cst-08; the window
// "cannot be imported in the node run" was the reason these were source guards, and it is not true any more):
//  - the protein check is made over the changes that are TICKED, and Apply is off while they would change it;
//  - Apply writes the one changed base at its place on the plus strand (mirrored and complemented for a gene on the minus strand), with the bases it was made from as what it expects;
//  - a change that went in turns Apply off and says so; a Cancel or a refusal does not;
//  - the sentences under the proposals say which site cannot be removed and where, and which does not occur, only where nothing else is offered;
//  - a goal switch clears the chosen sites in the window and in what is remembered; what is remembered is the list of sites to REMOVE, under its own key;
//  - the map keeps the overview of all removable sites after one is picked, and its caption counts what is picked and what else is marked;
//  - the NEXT STEP carries the emphasis, one element at a time: the field of the sites (or the target GC) while nothing is offered to apply, the blue Apply once something is, the choice of a
//    change where nothing is ticked; and the sequence view is secondary: collapsed by default, below the proposals, opened and closed by its own button only (29.11.2026: before, its
//    75 enzymes were the first thing in the window and no element was emphasised).
import { vi } from 'vitest'
import { useEffect } from 'react'
import '../../workspace/headlessDomDeclaresTheInputEvent'
import { mount, settled } from '../../workspace/headlessDomForComponentTests'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import SilentMutationsView, { type SilentPayload } from './SilentMutationsView'
import { silentMutationsTool } from './silentTool'
import { SILENT_MOTIFS_KEY } from '../codon/avoidMotifs'
import { revComp } from '../../util/dna'
import type { ToolResultApi } from '../toolTypes'
import { memoryStorage } from '../../enzymes/localStorageMock'
import { dom, everyNode, pageText, click, typeIntoField, type ShimNode } from '../../workspace/headlessDomNodesForComponentTests'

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
const map = vi.hoisted(() => ({ props: null as MapProps | null, mounted: false }))
vi.mock('../../enzymes/SelectionSequenceView', () => ({
  default: (props: MapProps) => {
    map.props = props
    useEffect(() => {
      map.mounted = true
      return () => {
        map.mounted = false
      }
    }, [])
    return null
  },
}))

// ---- the DOM of the window ------------------------------------------------------------------------------------------------------------------------------------------------------------
const buttonStarting = (text: string): ShimNode => {
  const found = everyNode().find((n) => n.tagName === 'BUTTON' && n.textContent.startsWith(text))
  if (!found) throw new Error(`no button "${text}" in: ${dom.document.body.textContent}`)
  return found
}
const isOff = (n: ShimNode) => !!n.attributes && 'disabled' in n.attributes
const checkboxes = () => everyNode().filter((n) => n.tagName === 'INPUT' && n.attributes?.type === 'checkbox')
/** Let the lazy sequence view load, the promises of Apply come back, and what follows render. */
const flush = async () => {
  for (let i = 0; i < 4; i++) await settled(() => new Promise<void>((r) => setTimeout(r, 2)))
}
/** The names on the chips the picker shows (the header and the frame line hold a <strong> too). */
const chipNames = () => everyNode().filter((n) => n.tagName === 'STRONG').map((n) => n.textContent)
/** Type into the picker's field and press its Add button, as the user does. */
const addSite = async (token: string) => {
  const field = everyNode().find((n) => n.tagName === 'INPUT' && n.attributes?.placeholder === 'Enzyme name or DNA motif')!
  await typeIntoField(field, token)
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
  map.mounted = false
  editor.features = undefined
  vi.stubGlobal('localStorage', memoryStorage(stored))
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
/** Mounts the window. The sequence view is collapsed (`viewOpens` false); a test that needs it open clicks its button (`openView`). */
async function show(payload: SilentPayload, remembered?: unknown[], viewOpens = false): Promise<void> {
  if (remembered) stored.set(SILENT_MOTIFS_KEY, JSON.stringify(remembered))
  replaceRange.mockReset().mockResolvedValue(true)
  selectRange.mockReset()
  map.props = null
  mounted.push(await mount(<SilentMutationsView payload={payload} api={{ replaceRange, selectRange } as unknown as ToolResultApi} />))
  await flush()
  if (viewOpens) await viewLoaded()
  else expect(map.props, 'the sequence view opened by itself').toBeNull() // collapsed by default, opened only by its own button
}
/** The embedded sequence view is loaded lazily: wait until it has been given its props, however long the loader takes (a condition, not a time). */
async function viewLoaded(): Promise<void> {
  for (let i = 0; i < 400 && map.props === null; i++) await settled(() => new Promise<void>((r) => setTimeout(r, 5)))
  expect(map.props, 'the sequence view under the controls was never rendered').not.toBeNull()
}
/** The user opens the sequence view with its own button. */
async function openView(): Promise<void> {
  await click(buttonStarting('Sequence view'))
  await viewLoaded()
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

  // UI prototype R61: the blue is the ONE next required step. Apply is blue while it can act (a change is ticked and the protein stays); with nothing ticked the next step is the tick, which the
  // line beside the button says, and with a change that would alter the protein the next step is to untick: Apply keeps the ordinary look in both, so the window never shows a faded blue.
  it('Apply is blue only while it can act: ticked and silent = blue; nothing ticked, or the protein would change = ordinary, and blue again once it can act', async () => {
    const isBlue = () => (buttonStarting('Apply').attributes?.class ?? '').includes('bp3-intent-primary')
    await show(await openOn(FLANK + CODING + FLANK, { start: 10, end: 33, strand: 1 }), TWO_SITES)
    expect(isBlue()).toBe(true)
    await tick(checkboxes()[0])
    expect(isOff(buttonStarting('Apply'))).toBe(true)
    expect(isBlue()).toBe(false) // nothing ticked
    await tick(checkboxes()[0])
    await tick(checkboxes()[1])
    expect(pageText()).toContain('WARNING: the protein would change.')
    expect(isBlue()).toBe(false) // the protein would change
    await tick(checkboxes()[1])
    expect(isBlue()).toBe(true)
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
    await openView()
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
    await openView()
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

// ---- the start from the right-click menu of a cut site ---------------------------------------------------------------------------------------------------------------------------------------
// cutSiteQuickPath.ts: the window opens with the enzyme of that site as the one site to remove, the recognition site as the selection (the search range), and its proposals at once; the list that is remembered
// (a standing list of sites to remove) is neither used nor overwritten by it.
describe('a start with the enzyme of a cut site as its seed', () => {
  const SEQ = 'ATGGAATTCAAAGGATCCTAA' // ATG GAA TTC AAA GGA TCC TAA: EcoRI GAATTC at 3..8, BamHI GGATCC at 12..17
  const seeded = async (enzyme: string, selection: { start: number; end: number }): Promise<SilentPayload> => ({ ...(await openOn(SEQ, { start: 0, end: 20, strand: 1 }, selection)), siteSeed: { enzyme } })

  it('has the enzyme chosen as the one site to remove, its proposals on screen, Apply the one blue button, and the view collapsed', async () => {
    await show(await seeded('EcoRI', { start: 3, end: 8 }))
    expect(chipNames()).toContain('EcoRI')
    expect(pageText()).toContain('selection 6 bp')
    expect(pageText()).toMatch(/\d+ proposals?, ordered by number of base changes\. Protein unchanged\./)
    expect(pickerIsNext()).toBe(false)
    expect(blueButtons()).toHaveLength(1)
    expect(blueButtons()[0]).toMatch(/^Apply \d+ base changes? at 1 site$/)
    expect(map.mounted).toBe(false)
    await openView()
    expect(map.props!.selection).toEqual({ start: 3, end: 8 })
  })

  it('offers the sites of that selection and no other: the BamHI site of the same CDS is not in the search range', async () => {
    await show(await seeded('EcoRI', { start: 3, end: 8 }))
    expect(pageText()).toContain('EcoRI 4-9')
    expect(pageText()).not.toContain('BamHI')
  })

  it('takes the place of the remembered list of sites, and leaves that list as it was until the user changes the window', async () => {
    await show(await seeded('EcoRI', { start: 3, end: 8 }), [motif('GGATCC')])
    expect(chipNames()).toContain('EcoRI')
    expect(chipNames()).not.toContain('GGATCC')
    expect(JSON.parse(stored.get(SILENT_MOTIFS_KEY)!)).toEqual([motif('GGATCC')])
    await addSite('GGATCC') // a change the user makes is remembered, as in every other window
    expect(JSON.parse(stored.get(SILENT_MOTIFS_KEY)!)).toEqual([{ motif: 'GAATTC', label: 'EcoRI', fromEnzyme: true }, motif('GGATCC')])
  })

  it('an enzyme the window does not know gives the window it would have had without a seed', async () => {
    await show(await seeded('NoSuchEnzymeX', { start: 3, end: 8 }), [motif('GAATTC')])
    expect(chipNames()).toContain('GAATTC')
    expect(chipNames()).not.toContain('NoSuchEnzymeX')
  })
})

// ---- what carries the emphasis of the next step ------------------------------------------------------------------------------------------------------------------------------------------
// A project rule: blue is the ONE next step. Where the next step is a field it is that field that carries the emphasis (ui/nextStepField.tsx: the class `is-next` on the wrapper of the input), and the big view steps
// back until the step is done. Read from the real window, state by state.
const pickerInput = () => everyNode().find((n) => n.tagName === 'INPUT' && n.attributes?.placeholder === 'Enzyme name or DNA motif')!
const pickerIsNext = () => (pickerInput().parentNode?.attributes?.class ?? '').split(' ').includes('is-next')
const blueButtons = () => everyNode().filter((n) => n.tagName === 'BUTTON' && (n.attributes?.class ?? '').split(' ').includes('bp3-intent-primary')).map((n) => n.textContent)
const toggle = () => buttonStarting('Sequence view')
const labelOf = (start: string) => everyNode().find((n) => n.tagName === 'SPAN' && n.textContent.startsWith(start))!
const styleOf = (n: ShimNode) => (n as unknown as { style: Record<string, unknown> }).style

describe('removing a site: the next step is the field of the sites, then the change to apply', () => {
  it('with no site chosen the field is the next step: it carries the emphasis, its label is read at the size of the window\'s own text, no button is blue and the view is closed', async () => {
    await show(await openOn(BLOCKED, { start: 0, end: 11, strand: 1 }))
    expect(pickerIsNext()).toBe(true)
    expect(styleOf(labelOf('Sites to remove'))).toMatchObject({ fontSize: '13px', fontWeight: '600' })
    expect(blueButtons()).toEqual([])
    expect(toggle().attributes?.['aria-expanded']).toBe('false')
    expect(map.props).toBeNull()
    expect(pageText()).toContain('Select an enzyme or enter a motif.')
  })

  it('says what the view holds even while it is closed: the range and the number of enzymes with a removable site', async () => {
    await show(await openOn(BLOCKED, { start: 0, end: 11, strand: 1 }))
    expect(pageText()).toMatch(/1-12 · \d+ enzymes? with a removable site/)
  })

  it('once a site is chosen that has proposals the field steps back, Apply is the one blue button, and the view stays collapsed', async () => {
    await show(await openOn(BLOCKED, { start: 0, end: 11, strand: 1 }), [motif('CATG')])
    expect(pickerIsNext()).toBe(false)
    expect(styleOf(labelOf('Sites to remove'))).not.toMatchObject({ fontSize: '13px' })
    expect(blueButtons()).toEqual(['Apply 1 base change at 1 site'])
    expect(toggle().attributes?.['aria-expanded']).toBe('false')
    expect(map.mounted).toBe(false)
  })

  it('a chosen site that gives no proposal leaves the field the next step: there is nothing to apply, and the view stays collapsed', async () => {
    await show(await openOn(BLOCKED, { start: 0, end: 11, strand: 1 }), [motif('GGATCC')])
    expect(pickerIsNext()).toBe(true)
    expect(blueButtons()).toEqual([])
    expect(map.mounted).toBe(false)
  })

  it('choosing the first site in the window moves the emphasis from the field to Apply and leaves the view collapsed', async () => {
    await show(await openOn(BLOCKED, { start: 0, end: 11, strand: 1 }))
    expect(pickerIsNext()).toBe(true)
    await addSite('CATG')
    expect(pickerIsNext()).toBe(false)
    expect(blueButtons()).toEqual(['Apply 1 base change at 1 site'])
    expect(map.mounted).toBe(false)
  })

  it('the view stands after the proposals and after Apply, not before: the steps are in the order of the work', async () => {
    await show(await openOn(BLOCKED, { start: 0, end: 11, strand: 1 }), [motif('CATG')])
    const order = everyNode()
    const at = (pred: (n: ShimNode) => boolean) => order.findIndex(pred)
    const table = at((n) => n.tagName === 'TABLE')
    const apply = at((n) => n.tagName === 'BUTTON' && n.textContent.startsWith('Apply'))
    const view = at((n) => n === toggle())
    expect(table).toBeGreaterThan(-1)
    expect(table).toBeLessThan(apply)
    expect(apply).toBeLessThan(view)
  })

  it('where nothing is ticked the choice of a change is the next step: its sentence stands above the table at the size of the window\'s own text, Apply is off and not blue', async () => {
    await show(await openOn(BLOCKED, { start: 0, end: 11, strand: 1 }), [motif('CATG')])
    await tick(checkboxes()[0]) // the one row is un-ticked
    expect(checkboxes().map((b) => b.checked)).toEqual([false])
    const sentence = everyNode().find((n) => n.tagName === 'DIV' && n.textContent === 'Select one change per site.')!
    expect(sentence).toBeDefined()
    expect(styleOf(sentence)).toMatchObject({ fontSize: '13px' })
    const order = everyNode()
    expect(order.indexOf(sentence)).toBeLessThan(order.findIndex((n) => n.tagName === 'TABLE'))
    expect(blueButtons()).toEqual([])
    expect(isOff(buttonStarting('Apply'))).toBe(true)
  })
})

describe('the sequence view is opened and closed by its own button', () => {
  it('opens on the press, shows the sites as before, and goes again on the next press', async () => {
    await show(await openOn(BLOCKED, { start: 0, end: 11, strand: 1 }))
    expect(map.mounted).toBe(false)
    await openView()
    expect(map.mounted).toBe(true)
    expect(toggle().attributes?.['aria-expanded']).toBe('true')
    await click(toggle())
    expect(toggle().attributes?.['aria-expanded']).toBe('false')
    expect(map.mounted).toBe(false)
  })

  it('stays as the user left it: opened by its button it stays open while sites change, and a goal switch hands the decision back to the window (collapsed)', async () => {
    await show(await openOn(BLOCKED, { start: 0, end: 11, strand: 1 }), [motif('CATG')])
    expect(map.mounted).toBe(false)
    await openView()
    await addSite('ACGT')
    expect(map.mounted).toBe(true)
    await click(buttonStarting('Introduce a site'))
    await flush()
    expect(toggle().attributes?.['aria-expanded']).toBe('false') // nothing chosen under the new goal: the window's own decision
  })
})

describe('introducing a site: the same steps, and the choice of a change is a step of its own', () => {
  // GAG TTT = Glu Phe; GAA TTC is the same protein and IS an EcoRI site
  const INTRODUCE = FLANK + 'ATGGAGTTTAAA' + FLANK

  it('opens on the field of the sites as the next step, and once a site that can be created is chosen the choice of a change is, with nothing ticked and Apply not blue', async () => {
    await show(await openOn(INTRODUCE, { start: 10, end: 21, strand: 1 }))
    await click(buttonStarting('Introduce a site'))
    await flush()
    expect(pickerIsNext()).toBe(true)
    expect(styleOf(labelOf('Sites to introduce'))).toMatchObject({ fontSize: '13px' })
    await addSite('GAATTC')
    expect(pickerIsNext()).toBe(false)
    expect(checkboxes().some((b) => b.checked)).toBe(false) // nothing is preselected under this goal
    expect(everyNode().some((n) => n.tagName === 'DIV' && n.textContent === 'Select a change.')).toBe(true)
    expect(blueButtons()).toEqual([])
    await tick(checkboxes()[0])
    expect(blueButtons()).toHaveLength(1)
    expect(blueButtons()[0]).toMatch(/^Apply \d+ base changes? at 1 site$/)
    expect(everyNode().some((n) => n.tagName === 'DIV' && n.textContent === 'Select a change.')).toBe(false)
  })
})

describe('adjusting GC: the target is the next step until one is chosen', () => {
  const GC_PAYLOAD = FLANK + 'ATGGAGTTTAAAGGTTCACCGTAA' + FLANK
  const targetField = () => everyNode().find((n) => n.tagName === 'INPUT' && n.attributes?.type === 'number')!
  const targetIsNext = () => (targetField().parentNode?.attributes?.class ?? '').split(' ').includes('is-next')

  it('carries the emphasis before a target is typed (the starting value is no choice of his), and Apply is not blue even where that value already gives a plan', async () => {
    await show(await openOn(GC_PAYLOAD, { start: 10, end: 33, strand: 1 }))
    await click(buttonStarting('Adjust GC'))
    await flush()
    expect(targetIsNext()).toBe(true)
    expect(blueButtons()).toEqual([])
  })

  it('hands the emphasis to Apply once a target is typed that gives a plan, and takes it back where the target is the content the region has already (no change to propose)', async () => {
    await show(await openOn(GC_PAYLOAD, { start: 10, end: 33, strand: 1 }))
    await click(buttonStarting('Adjust GC'))
    await flush()
    await typeIntoField(targetField(), '70', 'number')
    await flush()
    expect(targetIsNext()).toBe(false)
    expect(blueButtons()).toHaveLength(1)
    expect(blueButtons()[0]).toMatch(/^Apply all \d+ change/)
    // 9 of the 24 bases are G or C: 37.5 % is what the region has, and no change is proposed for it
    await typeIntoField(targetField(), '37.5', 'number')
    await flush()
    expect(checkboxes()).toEqual([])
    expect(blueButtons()).toEqual([])
    expect(targetIsNext()).toBe(true)
  })
})
