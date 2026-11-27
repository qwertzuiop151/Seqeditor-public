// issue #148 — the Enzymes panel is mounted even while closed, and its cut counts scan every enzyme
// over the whole construct. Keyed on the sequence, that ran on every keystroke for a closed panel
// (~130 ms per key on the 155 943 bp tobacco plastid genome). The count must be gated on `open`.
// A source guard: the panel's module graph reaches the OVE store, which the node test environment
// cannot load.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

describe('Enzymes panel cut counts', () => {
  it('are computed only while the panel is open', () => {
    const src = readFileSync(resolve(__dirname, 'EnzymePanel.tsx'), 'utf8')
    const memo = /const cutCounts = useMemo\(\s*\(\) => \(open \? \(cutsReady \? cutCountsFor\([^]*?\[open, cutsReady,/.exec(src)
    expect(memo, 'cutCounts must be gated on open AND on the shared scan being ready, and keyed on both').not.toBeNull()
  })

  // issue #150 — opening the panel must not run the scan on the main thread: readiness comes from
  // the background worker, and the closed panel must not even ask for it.
  it('asks for the background scan only while open', () => {
    const src = readFileSync(resolve(__dirname, 'EnzymePanel.tsx'), 'utf8')
    expect(src).toMatch(/useUniverseCutsitesReady\(open \? seqData\?\.sequence : undefined/)
  })
})
