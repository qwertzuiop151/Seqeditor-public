// The setting "Mismatches (max)" of the PCR window: one field in the header for the three views, opening on 2, 0 to 5, and what it decides in the view that is open: the products and the sites with
// mismatches appear under the exact ones where the setting allows them, and at 0 the window shows what it showed before the search existed. The REAL frame is mounted (as in
// theFrameOfThePcrWindowPassesItsOwnTopologyAndSettingsToTheViewThatIsOpen.test.tsx) and the views are read by what they print; only the oligo tables (a store) and the embedded
// OVE Sequence View (which node cannot load) are replaced. The sizes are worked out from where the primers are cut from the template.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import '../../workspace/headlessDomDeclaresTheInputEvent'
import { mount } from '../../workspace/headlessDomForComponentTests'
import type { ReactElement } from 'react'
import PcrWorkbenchView, { type PcrPayload } from './PcrWorkbenchView'
import { MISMATCH_DEFAULT, MISMATCH_MAX, MISMATCH_MIN } from './pcrWorkbench'
import { dna, rc } from '../cloning/cloningTestSequences'
import { dom, everyNode, pageText, typeIntoField, type ShimNode } from '../../workspace/headlessDomNodesForComponentTests'

const tables = vi.hoisted(() => ({ oligos: [] as { name: string; sequence: string }[] }))
vi.mock('../../io/useOligoTables', () => {
  const api = { merged: { get oligos() { return tables.oligos } }, tables: [], reading: false, files: [], refreshFiles: async () => undefined }
  return { useOligoTables: () => api }
})
vi.mock('./PairSequenceView', () => ({ default: () => null }))
Object.defineProperty(dom.Element.prototype, 'options', { get(this: ShimNode) { return this.childNodes.filter((c) => c.tagName === 'OPTION') }, configurable: true })

const mounted: Array<{ unmount: () => Promise<void> }> = []
afterEach(async () => {
  for (const m of mounted.splice(0)) await m.unmount()
})
const show = async (element: ReactElement) => void mounted.push(await mount(element))
const frame = (payload: Partial<PcrPayload> & Pick<PcrPayload, 'sequence'>) => (
  <PcrWorkbenchView payload={{ circular: false, docTitle: 'construct.gb', editorName: 'frame-test', ...payload }} api={{} as never} />
)
/** The field whose lower bound is `min` (the mismatches: 0; the exact 3' match: 10; the largest product: 100). */
const numberField = (min: number): ShimNode => everyNode(dom.document.body).find((n) => n.tagName === 'INPUT' && n.attributes?.min === String(min))!
const typeInto = (field: ShimNode, typed: string) => typeIntoField(field, typed, 'number')
/** The body rows of every table whose first column is headed `first`, as the text of their cells, one list per table in the order of the page. */
function tablesOf(first: string): string[][][] {
  return everyNode(dom.document.body)
    .filter((n) => n.tagName === 'TABLE' && everyNode(n).find((c) => c.tagName === 'TH')?.textContent === first)
    .map((table) => everyNode(table).filter((n) => n.tagName === 'TR' && n.childNodes.some((c) => c.tagName === 'TD')).map((tr) => tr.childNodes.filter((c) => c.tagName === 'TD').map((c) => c.textContent)))
}

const otherThan = (b: string, pick = 0): string => 'ACGT'.replace(b, '')[pick % 3]
const changeFromEnd = (s: string, fromEnd: number, pick = 0): string => {
  const i = s.length - fromEnd
  return s.slice(0, i) + otherThan(s[i], pick) + s.slice(i + 1)
}

// A forward oligo (24 nt, 3' base at 124) and a reverse oligo over 1500..1523 (3' base at 1501): an exact product of 1424 bp. The forward oligo's last 14 bases occur a second time at 2000..2013
// with the bases 5 and 9 from the 3' end changed (two mismatches): a forward site there, whose product with the reverse oligo runs round the origin: 24 + 24 - 1 + (3000 - (2014 - 1501)) = 2534 bp.
const T = dna(3000, 7)
const oF = { name: 'oF', sequence: T.slice(100, 124) }
const oR = { name: 'oR', sequence: rc(T.slice(1500, 1524)) }
const twoMismatches = changeFromEnd(changeFromEnd(oF.sequence.slice(-14), 5), 9)
const withDecoy = T.slice(0, 2000) + twoMismatches + T.slice(2014)

describe('the setting of the header', () => {
  it('is one field, opens on 2, and takes 0 to 5', async () => {
    expect([MISMATCH_MIN, MISMATCH_DEFAULT, MISMATCH_MAX]).toEqual([0, 2, 5])
    tables.oligos = []
    await show(frame({ sequence: T, initialPrimers: [oF, oR] }))
    expect(pageText()).toContain('Mismatches (max)')
    const field = numberField(0)
    expect([field.value, field.attributes!.max]).toEqual(['2', '5'])
    expect(everyNode(dom.document.body).filter((n) => n.tagName === 'INPUT' && n.attributes?.min === '0')).toHaveLength(1)
  })

  it('decides under Manual whether the products and sites with mismatches are listed: two mismatches at 2 and at 5, not at 1 or 0, and the exact products stay in every case', async () => {
    tables.oligos = []
    await show(frame({ sequence: withDecoy, initialPrimers: [oF, oR] }))
    // at 2 (the opening setting): the exact product, and under it the product with the site of two mismatches, named with both
    expect(tablesOf('Size (bp)')[0]).toEqual([['1424', 'oF + oR']])
    expect(pageText()).toContain('Products with mismatches (1)')
    expect(tablesOf('Size (bp)')[1]).toEqual([['2534', 'oF + oR', 'oF: 2 mismatches at bases 5 and 9 from the 3′ end']])
    expect(pageText()).toContain('Binding sites with mismatches (1)')
    expect(tablesOf('Primer')[1]).toEqual([['oF', '2014 (fwd)', '2 mismatches at bases 5 and 9 from the 3′ end']])
    // at 1 the site of two mismatches is no site
    await typeInto(numberField(0), '1')
    expect(pageText()).not.toContain('with mismatches')
    expect(tablesOf('Size (bp)')).toEqual([[['1424', 'oF + oR']]])
    // at 5 it is a site again, and at 0 nothing of the search is on the page
    await typeInto(numberField(0), '5')
    expect(tablesOf('Size (bp)')[1].map((r) => r[0])).toContain('2534')
    await typeInto(numberField(0), '0')
    expect(pageText()).not.toContain('with mismatches')
    expect(tablesOf('Size (bp)')).toEqual([[['1424', 'oF + oR']]])
    expect(tablesOf('Primer')).toEqual([[['oF', '1', '124 (fwd)'], ['oR', '1', '1501 (rev)']]])
  })

  it('reaches the PCR check of the chosen pair under Suggested: the pair is listed as before, with the products it makes at its exact sites, and its PCR check lists the product with mismatches', async () => {
    tables.oligos = [oF, oR]
    await show(frame({ sequence: withDecoy, region: { start: 500, end: 600 } }))
    expect(pageText()).toContain('Primer pairs (1 of 1)')
    expect(tablesOf('Forward')[0].map((r) => [r[0], r[1], r[4]])).toEqual([['oF', 'oR', '1']]) // the column of products counts the exact products, as before
    expect(pageText()).toContain('Products with mismatches (1)')
    expect(tablesOf('Size (bp)')[1]).toEqual([['2534', 'oF + oR', 'oF: 2 mismatches at bases 5 and 9 from the 3′ end']])
    await typeInto(numberField(0), '0')
    expect(pageText()).not.toContain('with mismatches')
    expect(tablesOf('Forward')[0].map((r) => [r[0], r[1], r[4]])).toEqual([['oF', 'oR', '1']])
  })
})

describe('the frame hands the setting to every view', () => {
  const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8')

  it('each of the three views is handed the window\'s own setting within its own tag, and each passes it to the PCR it runs', () => {
    const frameSource = read('./PcrWorkbenchView.tsx')
    for (const view of ['RegionPairsPanel', 'RegionDesignPanel', 'PcrManualPanel']) expect(frameSource, view).toMatch(new RegExp(`<${view}[^>]*\\bmaxMismatches=\\{maxMismatches\\}`))
    expect(frameSource).toContain('<PcrMismatchControl')
    expect(read('./PcrView.tsx')).toMatch(/inSilicoPcr\(sequence, circular, primers, \{ k, maxMismatches \}\)/)
    expect(read('./RegionPrimersView.tsx')).toMatch(/simulatePair\(sequence, circular, p, k, maxMismatches\)/)
    expect(read('./RegionDesignView.tsx')).toMatch(/simulatePair\(sequence, circular, pair, k, maxMismatches\)/)
  })

  it('and the exact search of Custom cloning and of the primer design is not given the setting: they read findBindingSites, which has no such option', () => {
    expect(read('../cloning/pcrSim.ts')).toMatch(/findBindingSites\(/)
    expect(read('../cloning/pcrSim.ts')).not.toMatch(/maxMismatches|mismatchedBindingSites|inSilicoPcr\(/)
    expect(read('./inSilicoPcr.ts')).not.toMatch(/export function findBindingSites\([^)]*maxMismatches/s)
  })
})

