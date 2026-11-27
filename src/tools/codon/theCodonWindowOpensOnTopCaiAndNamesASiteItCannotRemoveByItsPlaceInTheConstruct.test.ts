// Two things the Codon window does that were pinned by a text of its source or by a function it calls, not by the window (review findings cst-04 and cst-09):
//  - it opens on Top CAI and optimizes with it. The test read the line `useState<StrategyName>('top_cai')`; a window that showed Top CAI in its dropdown and ran Max. CAI (strategy: 'max_cai' passed to
//    the optimizer whatever the dropdown says) passed it, and so did every other test.
//  - a site that no synonymous swap can remove is named by its place in the CONSTRUCT ("at 2,151"), not by its index in the optimized stretch ("at 151", cs1-14). constructPositionOf is tested as a
//    function; the window passing v.start instead of its result was found by no test.
// The real CodonView is rendered with react-dom/server (as codonWindowStatesItsFrameAndTheBasesItLeavesOut.test.ts does), with the editor store and the enzyme picker stood in.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import CodonView, { type CodonPayload } from './CodonView'
import { codingReadOfSelection } from './codingWindow'
import { AVOID_MOTIFS_KEY } from './avoidMotifs'
import { revComp } from '../../util/dna'

// what the window imports from the editor (the store behind codonTool.tsx) and the enzyme picker of the avoid list pull in the editor's stylesheet, which the node run cannot load; neither has
// anything to do with what is tested here (the avoid list the window starts from is read from the storage, which a test sets)
vi.mock('../../ove/selectors', () => ({ getSeqData: () => ({}) }))
vi.mock('./AvoidSitesPicker', () => ({ default: () => null }))

afterEach(() => {
  vi.unstubAllGlobals()
})

const payloadOf = (sequence: string, selection: { start: number; end: number } | null, features?: Record<string, unknown>): CodonPayload => {
  const read = selection && features ? codingReadOfSelection(sequence, selection, features) : null
  return {
    inputSequence: read ? read.inputSequence : selection ? sequence.slice(selection.start, selection.end + 1) : sequence,
    docTitle: 'pX',
    editorName: 'doc-1',
    selection,
    seqLen: sequence.length,
    ...(read ? { coding: read.coding } : {}),
  }
}
const render = (payload: CodonPayload) => renderToStaticMarkup(createElement(CodonView, { payload, api: {} as never }))
const text = (html: string) => html.replace(/<!-- -->/g, '').replace(/<[^>]+>/g, '')

describe('the Codon window opens on Top CAI and optimizes with it', () => {
  // 11 amino acids with several synonymous codons each, every one of them more than once: a strategy that picks the best codon every time makes one spelling per amino acid
  const cds = 'ATG' + 'CTGCTGCTGTCTTCTTCTAAAAAAAAAGAAGAAGAAGCTGCTGCTGGGTGGTGGT'.repeat(3) + 'TAA'

  it('the strategy list shows Top CAI selected', () => {
    const html = render(payloadOf(cds, null))
    const strategySelect = html.split('Strategy</span>')[1].split('</select>')[0]
    expect(strategySelect).toContain('<option value="top_cai" selected="">Top CAI</option>')
    expect(strategySelect.match(/selected=""/g)).toHaveLength(1)
  })

  it('and the sequence is the optimizer\'s with it: more than one codon per amino acid is used on average (Max. CAI uses exactly one)', () => {
    const line = /([\d.]+) codons per amino acid on average/.exec(text(render(payloadOf(cds, null))))
    expect(line, 'the line is printed for Top CAI only').not.toBeNull()
    expect(Number(line![1])).toBeGreaterThan(1)
  })
})

describe('a site that no synonymous swap can remove is named by its place in the construct', () => {
  // ATG TGG (Met Trp) has no synonym in either codon, so a motif that lies over it cannot be removed; the CDS around it is 100 codons without Met and Trp
  const SITE = 'ATGTGG'
  const POOL = ['GCT', 'AAA', 'GAA', 'CTG', 'GGT', 'TCT', 'CCA', 'ACC', 'GTT', 'AAC', 'CAG', 'TAT']
  const codingSequence = () => {
    const codons: string[] = ['ATG']
    for (let i = 1; i < 100; i++) codons.push(POOL[(i * 7 + (i >> 2)) % POOL.length])
    codons.splice(50, 2, SITE.slice(0, 3), SITE.slice(3)) // codons 50 and 51: ATG TGG
    return codons.join('')
  }
  const CDS = codingSequence()
  const flank = (n: number) => 'ACGT'.repeat(n / 4)
  const listed = () => vi.stubGlobal('localStorage', { getItem: (k: string) => (k === AVOID_MOTIFS_KEY ? JSON.stringify([{ motif: SITE, label: SITE, fromEnzyme: false }]) : null), setItem: () => {} })

  const sentenceFor = (sequence: string, start: number, strand: 1 | -1) => {
    listed()
    const end = start + CDS.length - 1
    const features = { f1: { id: 'f1', name: 'x', type: 'CDS', start, end, strand } }
    return text(render(payloadOf(sequence, { start, end }, features)))
  }

  it('premise: the site stands once in the CDS, over a Met and a Trp codon, and nowhere else', () => {
    expect(CDS.split(SITE)).toHaveLength(2)
    expect(CDS.indexOf(SITE)).toBe(150)
    expect(CDS.length).toBe(300)
  })

  it('control: a selection that begins at base 1 names the site at 151, which is also its place in the construct', () => {
    const sequence = CDS + flank(100)
    expect(sentenceFor(sequence, 0, 1)).toContain(`1 site not removable: ${SITE} (${SITE}) at ${sequence.indexOf(SITE) + 1}`)
    expect(sequence.indexOf(SITE) + 1).toBe(151)
  })

  it('a CDS that begins at base 2,001 names it at 2,151: the place in the construct, not the 151st base of the optimized stretch', () => {
    const sequence = flank(2000) + CDS + flank(100)
    expect(sequence.indexOf(SITE) + 1).toBe(2151)
    expect(sentenceFor(sequence, 2000, 1)).toContain(`1 site not removable: ${SITE} (${SITE}) at 2,151`)
  })

  it('on the minus strand it is named by its first base on the plus strand, the lowest position of the site (the gene is read from its end)', () => {
    const sequence = flank(2000) + revComp(CDS) + flank(100)
    // the plus strand holds the reverse complement of the site (ATGTGG: complement TACACC, read backwards CCACAT); its first base is where the site is named
    const at = sequence.indexOf('CCACAT') + 1
    expect(sequence.split('CCACAT')).toHaveLength(2)
    expect(at).toBe(2145)
    expect(sentenceFor(sequence, 2000, -1)).toContain(`1 site not removable: ${SITE} (${SITE}) at 2,145`)
  })
})
