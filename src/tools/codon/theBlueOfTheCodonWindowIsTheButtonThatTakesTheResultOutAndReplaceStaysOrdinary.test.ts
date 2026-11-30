// UI prototype R61, Codon optimization: the result is on screen the moment the window opens (host, strategy and the rest are settings with defaults), so the one next required step is to take it
// out, and the blue is on the way that changes nothing in the construct: Open as new construct. Replace selection, the other way out, is the ordinary look. The real window is drawn (server rendering) for a
// selected CDS; the editor store and the enzyme picker, which pull the editor's stylesheet, are replaced as in the other tests of this window.
import { describe, expect, it, vi } from 'vitest'
import { payloadOf, render } from './codonWindowForTests'

vi.mock('../../ove/selectors', () => ({ getSeqData: () => ({}) }))
vi.mock('./AvoidSitesPicker', () => ({ default: () => null }))

const cds = 'ATGGCTAAACCCGGGTTTAAGGATGAACTGTAA'
const flank = 'CCGGTTAACC'
const START = flank.length
const END = START + cds.length - 1
const html = render(payloadOf(flank + cds + flank, { start: START, end: END }))
/** The buttons of the window with their class list. */
const buttons = () => [...html.matchAll(/<button([^>]*)>(.*?)<\/button>/g)].map((m) => ({ class: /class="([^"]*)"/.exec(m[1])?.[1] ?? '', label: m[2].replace(/<[^>]*>/g, '') }))

describe('the blue of the Codon window', () => {
  it('Open as new construct is the one button with the blue of the main action', () => {
    const blue = buttons().filter((b) => b.class.includes('bp3-intent-primary')).map((b) => b.label)
    expect(blue).toEqual(['Open as new construct'])
  })

  it('Replace selection is there, and is the ordinary button', () => {
    const replace = buttons().find((b) => b.label === 'Replace selection')
    expect(replace).toBeTruthy()
    expect(replace!.class).not.toContain('bp3-intent-')
  })
})
