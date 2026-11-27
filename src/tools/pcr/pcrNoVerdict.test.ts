// INVERTED ASSERTION. Until 2026-10-11 the PCR table marked the shortest product of
// a primer pair with several products as "off-target; shortest product, dominates". The objection: the window decided
// on its own what is off-target; that decision is left to the user, and the window only states
// which possible products of which length arise. The window lists products; it does
// not judge them. (A source guard: the view's module graph reaches ove.css, which node cannot load.)
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// The products table moved out of PcrView into PcrResultPanel (shared with Find PCR primers); the guard reads every file that shows a PCR, or it would pass on an empty file.
const files = ['PcrView.tsx', 'PcrResultPanel.tsx', 'RegionPrimersView.tsx', 'RegionDesignView.tsx', 'PairSequenceView.tsx', 'PcrWorkbenchView.tsx']
const codeOf = (f: string) => readFileSync(join(__dirname, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '') // Code only: comments may tell the history.

describe('the PCR window states products, not verdicts', () => {
  it('names no product off-target and singles none out, in any window that shows a PCR', () => {
    for (const f of files) {
      const code = codeOf(f)
      expect(code.length, f).toBeGreaterThan(500)
      expect(code, f).not.toMatch(/off-target/i)
      expect(code, f).not.toMatch(/dominat/i)
      expect(code, f).not.toMatch(/OffTarget/)
      expect(code, f).not.toMatch(/intended/i) // the third word a project rule names; the sentences the panel PRINTS are read in thePcrResultDrawsTheGelAndTheTablesFromTheSameProductsAndPassesNoJudgement.test.ts
    }
    expect(codeOf('PcrResultPanel.tsx')).toMatch(/Binding sites/) // the table this guard exists for is in the panel now
  })
})
