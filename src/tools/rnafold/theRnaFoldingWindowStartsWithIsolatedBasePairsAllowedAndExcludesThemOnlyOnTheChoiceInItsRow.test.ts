// 08.12.2026, his decision: the RNA folding window starts with isolated base pairs ALLOWED. Before, it started with them excluded (`--noLP`), as the form of the RNAfold web server has it; the choice in
// the row ("Lonely pairs: Excluded | Allowed") still gives that structure with one click. The window reaches the OVE store, whose css the node tests cannot load, so the window itself is guarded by its source
// (the numbers of both settings against ViennaRNA are the business of dev/harness/ui-review-rna-folding-window-against-viennarna-hidden-window.mjs).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { DEFAULT_LONELY_PAIRS, noLonelyPairsOf } from './rnaFoldSettings'

const view = readFileSync(join(__dirname, 'RnaFoldView.tsx'), 'utf8').replace(/\r\n/g, '\n')

describe('the isolated base pairs of the RNA folding window', () => {
  it('are allowed at the start of a new window, so the first fold is asked for noLonelyPairs: false', () => {
    expect(DEFAULT_LONELY_PAIRS).toBe('allowed')
    expect(noLonelyPairsOf(DEFAULT_LONELY_PAIRS)).toBe(false)
  })

  it('are excluded only where the choice in the row says so', () => {
    expect(noLonelyPairsOf('excluded')).toBe(true)
    expect(noLonelyPairsOf('allowed')).toBe(false)
  })

  it('start from the one default and reach the fold through the one mapping: no literal start value is left in the window', () => {
    expect(view).toContain('useState<LonelyPairs>(DEFAULT_LONELY_PAIRS)')
    expect(view).toContain('noLonelyPairs: noLonelyPairsOf(lonelyPairs)')
    expect(view).not.toMatch(/useState<LonelyPairs>\(\s*'/)
  })
})
