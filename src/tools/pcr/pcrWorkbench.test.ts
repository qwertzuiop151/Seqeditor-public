// The PCR window (2026-11-19): one module for what "PCR specificity check" and "Find PCR primers" were two modules for
// (it makes sense to integrate both into one module). The pure rules are tested here. The frame, the three views and the tool are MOUNTED or RUN by their own tests
// (review findings pcrt-01 to pcrt-07: theFrameOfThePcrWindow..., theSuggestedView..., theDesignView..., theManualView..., thePcrTool... in this folder; only the embedded OVE Sequence View,
// which the node runner cannot parse, and the store of the oligo tables are replaced there). What those tests do not read stays pinned on the SOURCE below, as an addition. The mounted
// window in the packaged build is checked by dev/harness/ui-review-pcr-one-module.mjs.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { initialPrimerSource, primersOfPair, validRegion } from './pcrWorkbench'
import { findRegionPrimerPairs, simulatePair } from './primersForRegion'
import { inSilicoPcr } from './inSilicoPcr'
import { MODULE_INFO } from '../../workspace/moduleCatalog'
import { rc } from '../cloning/cloningTestSequences'

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8')

/** A pseudo-random construct (the high bits of the generator: its low two bits repeat with period four). */
function randomBases(n: number, seed: number): string {
  let x = seed
  let s = ''
  for (let i = 0; i < n; i++) {
    x = (x * 1103515245 + 12345) & 0x7fffffff
    s += 'ACGT'[(x >> 16) % 4]
  }
  return s
}

describe('the view the window opens on', () => {
  it('primers handed over by the launching gesture are the reaction: Manual, whatever is selected', () => {
    expect(initialPrimerSource(true, true)).toBe('manual')
    expect(initialPrimerSource(false, true)).toBe('manual')
  })

  it('a selected region without primers is the question which primers amplify it: Suggested', () => {
    expect(initialPrimerSource(true, false)).toBe('suggested')
  })

  it('without a region only chosen primers can be simulated: Manual', () => {
    expect(initialPrimerSource(false, false)).toBe('manual')
  })
})

describe('the region the window is started with', () => {
  it('is a range of the template, also across the origin; anything else is no region', () => {
    expect(validRegion({ start: 10, end: 99 }, 1000)).toEqual({ start: 10, end: 99 })
    expect(validRegion({ start: 900, end: 50 }, 1000)).toEqual({ start: 900, end: 50 }) // across the origin
    expect(validRegion({ start: 0, end: 0 }, 1000)).toEqual({ start: 0, end: 0 })
    expect(validRegion(undefined, 1000)).toBeNull()
    expect(validRegion(null, 1000)).toBeNull()
    expect(validRegion({ start: 10 }, 1000)).toBeNull()
    expect(validRegion({ start: -1, end: 5 }, 1000)).toBeNull()
    expect(validRegion({ start: 5, end: 1000 }, 1000)).toBeNull()
    expect(validRegion({ start: 1.5, end: 5 }, 1000)).toBeNull()
  })
})

describe('a suggested pair opened under Manual', () => {
  it('is the two primers of the pair, with every name an oligo carries', () => {
    expect(primersOfPair({ fwd: { names: ['oA'], sequence: 'ACGTACGTACGTACGTACGT' }, rev: { names: ['oB_old', 'oB_reorder'], sequence: 'TTGCATTGCATTGCATTGCA' } })).toEqual([
      { name: 'oA', sequence: 'ACGTACGTACGTACGTACGT' },
      { name: 'oB_old / oB_reorder', sequence: 'TTGCATTGCATTGCATTGCA' },
    ])
  })

  it('gives under Manual the product the pair was listed with', () => {
    // The whole point of handing a pair over: the reaction that opens must be the PCR that was shown. Two routes on one
    // construct: the search for pairs with its own simulation, and the plain PCR of the two primers.
    const seq = randomBases(4000, 20261119)
    const oligos = [
      { name: 'oF1', sequence: seq.slice(100, 123) },
      { name: 'oF2', sequence: seq.slice(400, 422) },
      { name: 'oR1', sequence: rc(seq.slice(1500, 1523)) },
      { name: 'oR2', sequence: rc(seq.slice(2600, 2622)) },
    ]
    const region = { start: 800, end: 1200 }
    const found = findRegionPrimerPairs(seq, true, oligos, region, { mode: 'anchored3', maxProduct: 10000 })
    expect(found.pairs.length).toBe(4)
    for (const pair of found.pairs) {
      const listed = simulatePair(seq, true, pair, 12)
      const manual = inSilicoPcr(seq, true, primersOfPair(pair), { k: 12 })
      const sizes = (r: { amplicons: { length: number }[] }) => r.amplicons.map((a) => a.length).sort((a, b) => a - b)
      expect(sizes(manual), `${pair.fwd.names[0]} + ${pair.rev.names[0]}`).toEqual(sizes(listed.result))
      expect(sizes(manual)).toContain(pair.length)
    }
  })
})

describe('the PCR module', () => {
  const code = (rel: string) => read(rel).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')

  it('is the ONLY PCR module: the two it replaced are gone, and it is found by what they were found by', () => {
    const registry = read('../registry.ts')
    expect(registry).toMatch(/^\s+pcrTool,$/m)
    expect(registry).not.toMatch(/regionPrimersTool/)
    const tool = read('./pcrTool.tsx')
    expect(tool).toMatch(/id: 'pcr',\s+label: 'PCR',\s+resultKind: 'pcr'/)
    expect(MODULE_INFO['tool:pcr'].group).toBe('digest')
    for (const id of ['tool:pcr-specificity', 'tool:pcr-region-primers']) expect(MODULE_INFO[id], id).toBeUndefined()
    const keywords = [...(/keywords:\s*\[([^\]]*)\]/.exec(tool)?.[1] ?? '').matchAll(/'([^']+)'/g)].map((m) => m[1])
    // the words the two removed modules declared, written out now that one of the files is gone, and their names
    for (const k of ['mispriming', 'off-target', 'amplicon', 'product size', 'specificity', 'primers', 'amplify', 'flanking', 'oligo table', 'region', 'primer pair', 'pcr specificity check', 'find pcr primers'])
      expect(keywords, k).toContain(k)
  })

  it('both right-click routes start it: a primer goes into the reaction, a range becomes the region', () => {
    const ws = read('../../workspace/Workspace.tsx')
    expect(ws.match(/TOOL_REGISTRY\.find\(\(t\) => t\.id === 'pcr'\)/g)?.length).toBe(2)
    expect(ws).not.toMatch(/'pcr-specificity'|'pcr-region-primers'/)
    const tool = read('./pcrTool.tsx')
    expect(tool).toMatch(/validRegion\(seed\?\.region, ctx\.sequence\.length\) \?\? ctx\.selection \?\? null/)
  })

  it('is a frame round the three parts and draws no gel and no table itself', () => {
    const frame = code('./PcrWorkbenchView.tsx')
    expect(frame).toMatch(/<RegionPairsPanel/)
    expect(frame).toMatch(/<RegionDesignPanel/)
    expect(frame).toMatch(/<PcrManualPanel/)
    expect(frame).not.toMatch(/<VirtualGel|<table|<PcrResultPanel/)
    // one set of oligo tables, one 3' match and one topology for both views
    expect(frame.match(/useOligoTables\(/g)?.length).toBe(1)
    expect(frame.match(/<OligoListsButton /g)?.length).toBe(1) // the oligo lists behind one button (20.11.2026; it was the chip row OligoTablePicker)
    expect(frame).not.toMatch(/<OligoTablePicker/)
    expect(frame.match(/<PcrMatchControl /g)?.length).toBe(1)
    expect(frame.match(/<TopologyToggle/g)?.length).toBe(1)
    for (const part of ['./PcrView.tsx', './RegionPrimersView.tsx']) expect(code(part), part).not.toMatch(/useOligoTables\(|OligoTablePicker|OligoListsButton|PcrMatchControl|TopologyToggle/)
    // Design acts on the SAME set of tables (handed in by the frame, never a second hook) and has no table picker of its own: the frame's bar is the one
    const design = code('./RegionDesignView.tsx')
    expect(design).not.toMatch(/useOligoTables\(|<OligoTablePicker|<OligoListsButton|PcrMatchControl|TopologyToggle/)
    expect(frame).toMatch(/tables=\{oligos\}/)
  })

  // REVISED in the UI prototype P3 (28.11.2026, a project rule): Suggested and Design used to be offered only with a region (greyed, the reason in a tooltip). They are open to choose at any time now;
  // without a region the body says what to do and carries the button that takes the selection of the construct (the assertions are inverted, not dropped).
  it('Suggested and Design are always open to choose, and without a region the body takes the selection; Design is the third choice, after Manual', () => {
    const frame = read('./PcrWorkbenchView.tsx')
    expect(frame.match(/disabled=\{!region\}/g)).toBeNull()
    // \r?\n: a Windows checkout has CRLF line ends (core.autocrlf), the cloud one LF
    expect(frame).toMatch(/\n\s+Suggested\r?\n[\s\S]*\n\s+Manual\r?\n[\s\S]*\n\s+Design\r?\n/)
    expect(frame).toMatch(/\(source === 'design' \|\| source === 'suggested'\) && !region \?/)
    expect(frame).toMatch(/source === 'design' && region \?/)
    expect(frame).toMatch(/aria-checked=\{source === 'design'\}/)
    expect(frame).not.toMatch(/No region was selected when PCR was started/)
    expect(frame).toMatch(/source === 'suggested' && region \?/)
  })

  it('the three sources are the choices of the window, and a window with a region and no primers opens on Suggested', () => {
    expect(read('./pcrWorkbench.ts')).toMatch(/export type PrimerSource = 'suggested' \| 'design' \| 'manual'/)
    expect(initialPrimerSource(true, false)).toBe('suggested')
  })

  it('a suggested pair is handed to Manual through primersOfPair, and the reaction is held by the frame', () => {
    const frame = read('./PcrWorkbenchView.tsx')
    expect(frame).toMatch(/setSelected\(primersOfPair\(pair\)\)/)
    expect(frame).toMatch(/onOpenInManual=\{openInManual\}/)
    expect(read('./RegionPrimersView.tsx')).toMatch(/onClick=\{\(\) => onOpenInManual\(selected\.pair\)\}/)
  })
})
