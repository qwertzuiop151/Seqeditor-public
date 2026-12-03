// Issue #227: the discrimination matrix of the Digest window (every cutting enzyme, every band of every plasmid in one cell) is folded when the comparison opens, and a button with the title unfolds it
// and folds it again. The real ComparatorResults is mounted with react-dom on the DOM stand-in (workspace/headlessDomForComponentTests.ts) on the result of a comparison of two plasmids.
import { mount } from '../../workspace/headlessDomForComponentTests'
import { afterEach, describe, expect, it } from 'vitest'
import { ComparatorResults } from './ComparatorResults'
import { compareDigestsFromPositions } from './comparator'
import { DEFAULT_DIGEST_OPTIONS } from './digestModel'
import { click, everyNode, pageText, rowsOf, dom, type ShimNode } from '../../workspace/headlessDomNodesForComponentTests'

const result = compareDigestsFromPositions(
  [
    { title: 'pA', length: 6000, circular: true },
    { title: 'pB', length: 6500, circular: true },
  ],
  [
    { EcoRI: [500, 3200], BamHI: [900], HindIII: [1000, 2500, 4400], NotI: [5000] },
    { EcoRI: [500, 3900], BamHI: [900], HindIII: [1000, 2500, 4400], XhoI: [200] },
  ],
  DEFAULT_DIGEST_OPTIONS,
)

const TITLE = 'Discrimination matrix (all cutting enzymes)'
const matrixButton = (): ShimNode =>
  everyNode(dom.document.body).find((n) => n.tagName === 'BUTTON' && n.textContent === TITLE && /discrimination matrix/.test(n.attributes?.['aria-label'] ?? ''))!

let open: Awaited<ReturnType<typeof mount>> | null = null
afterEach(async () => {
  await open?.unmount()
  open = null
})
const openWindow = async () => {
  open = await mount(<ComparatorResults result={result} opts={DEFAULT_DIGEST_OPTIONS} setOpts={() => {}} hideOptions />)
}

describe('the discrimination matrix', () => {
  it('has combinations to show in this comparison (the control that makes the folded state mean something)', () => {
    expect(result.combos.length).toBeGreaterThan(0)
    expect(result.matrix.filter((r) => r.perPlasmid.some((p) => p.cuts > 0)).length).toBe(5)
  })

  it('is folded when the comparison opens: its title is there, its rows are not', async () => {
    await openWindow()
    const button = matrixButton()
    expect(button).toBeDefined()
    expect(button.attributes?.['aria-expanded']).toBe('false')
    expect(button.attributes?.['aria-label']).toBe('Unfold the discrimination matrix')
    expect(rowsOf('Enzyme')).toEqual([])
    // the cell texts of the matrix are nowhere on the page, while the ranked table of the combinations still is
    expect(pageText()).not.toContain('different cut count')
    expect(rowsOf('').length).toBe(result.combos.length)
  })

  it('unfolds on its button: one row per cutting enzyme, with the count and every band of every plasmid', async () => {
    await openWindow()
    await click(matrixButton())
    expect(matrixButton().attributes?.['aria-expanded']).toBe('true')
    expect(matrixButton().attributes?.['aria-label']).toBe('Fold the discrimination matrix')
    const rows = rowsOf('Enzyme')
    expect(rows.map((r) => r[0])).toEqual(['BamHI', 'EcoRI', 'HindIII', 'NotI', 'XhoI'])
    expect(rows.find((r) => r[0] === 'EcoRI')).toEqual(['EcoRI', 'different sizes', '2× (3300, 2700)', '2× (3400, 3100)'])
    expect(rows.find((r) => r[0] === 'NotI')).toEqual(['NotI', 'absent in some', '1× (6000)', '-'])
  })

  it('folds again on the same button, and a fold of the matrix does not touch the ranked table of combinations', async () => {
    await openWindow()
    await click(matrixButton())
    expect(rowsOf('Enzyme').length).toBe(5)
    const combosBefore = rowsOf('')
    await click(matrixButton())
    expect(matrixButton().attributes?.['aria-expanded']).toBe('false')
    expect(rowsOf('Enzyme')).toEqual([])
    expect(rowsOf('')).toEqual(combosBefore)
  })

  it('the window source puts the matrix rows behind the fold and gives the button the fold of the oligo table (chevron, aria-expanded)', async () => {
    const { readFileSync } = await import('node:fs')
    const src = readFileSync(new URL('./ComparatorResults.tsx', import.meta.url), 'utf8')
    expect(src).toMatch(/useState\(false\)\s*\n/)
    expect(src).toMatch(/\{matrixOpen && \(\s*\n\s*<table style=\{table\}>/)
    expect(src).toMatch(/bp3-icon-chevron-\$\{matrixOpen \? 'down' : 'right'\}/)
  })
})
