// What the Codon window says of what it reads and what it leaves as it is: the reading frame (a wrong one changes the wrong bases without a word) and the bases at the end that do not
// form a whole codon (the optimizer carries them through unchanged). Positions below are worked out from where the test puts the CDS, not read from the code under test.
import { describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import CodonView, { type CodonPayload } from './CodonView'
import { codingReadOfSelection, readingFrameLine } from './codingWindow'

// what the window imports from the editor (the store behind codonTool.tsx) and the enzyme picker of the avoid list pull in the editor's stylesheet, which the node run cannot load; neither has
// anything to do with the lines tested here
vi.mock('../../ove/selectors', () => ({ getSeqData: () => ({}) }))
vi.mock('./AvoidSitesPicker', () => ({ default: () => null }))

const cds = 'ATGGCTAAACCCGGGTTTAAGGATGAACTGTAA' // 11 codons: M A K P G F K D E L *
const flank = 'CCGGTTAACC' // 10 bases
const START = flank.length
const END = START + cds.length - 1
const feature = (start: number, end: number, name = 'x') => ({ f1: { id: 'f1', name, type: 'CDS', start, end, strand: 1 } })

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

describe('the reading frame the window states', () => {
  it('is the CDS the selection lies in: feature, range counted from 1, strand and length', () => {
    const sequence = flank + cds + flank
    const html = render(payloadOf(sequence, { start: START, end: END }, feature(START, END)))
    // the CDS begins at base 11 (0-based 10) and ends at base 43, 33 bases long
    expect(text(html)).toContain('Reading frame: CDS x · 11-43 · forward strand · 33 bp')
  })

  it('writes thousands as the rest of the app does: a CDS of 1,497 bp from base 2,001', () => {
    const sequence = 'A'.repeat(2000) + 'ATG' + 'GCT'.repeat(497) + 'TAA' + 'A'.repeat(200)
    const start = 2000
    const end = start + 1497 - 1
    const read = codingReadOfSelection(sequence, { start, end }, feature(start, end, 'atpB'))!
    expect(readingFrameLine({ selection: { start, end }, coding: read.coding })).toBe('CDS atpB · 2,001-3,497 · forward strand · 1,497 bp')
  })

  it('is the selection, read on the plus strand from its first base, where no CDS annotation overlaps it', () => {
    const sequence = flank + cds + flank
    const html = render(payloadOf(sequence, { start: START, end: END }))
    expect(text(html)).toContain('Reading frame: the selection, forward strand, frame +0')
    expect(readingFrameLine({ selection: { start: 0, end: 5 } })).toBe('the selection, forward strand, frame +0')
  })

  it('is the whole sequence where nothing is selected', () => {
    expect(text(render(payloadOf(cds, null)))).toContain('Reading frame: the whole sequence, forward strand, frame +0')
  })

  it('stands under the header and above the controls', () => {
    const html = text(render(payloadOf(cds, null)))
    expect(html.indexOf('Codon optimization')).toBeLessThan(html.indexOf('Reading frame:'))
    expect(html.indexOf('Reading frame:')).toBeLessThan(html.indexOf('Host'))
  })
})

describe('the bases at the end that do not form a whole codon', () => {
  it('are named after the line of changed codons: the optimizer says it carries them through unchanged', () => {
    const html = text(render(payloadOf(cds + 'G', null)))
    expect(html).toContain('Trailing 1 nt do not form a complete codon; carried through unchanged.')
    expect(html.indexOf('codons changed')).toBeLessThan(html.indexOf('Trailing 1 nt'))
    expect(text(render(payloadOf(cds + 'GC', null)))).toContain('Trailing 2 nt do not form a complete codon; carried through unchanged.')
  })

  it('are not mentioned where the input is whole codons only (control)', () => {
    const html = text(render(payloadOf(cds, null)))
    expect(html).toContain('codons changed')
    expect(html).not.toContain('Trailing')
  })
})
