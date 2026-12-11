// The Digest window (issue #206, 2026-11-19): one module for what Optimal digest, Manual digest and
// Compare digests were three modules for (removed the same day, after it was accepted). The pure rules are tested here; the wiring is pinned on the SOURCE, because the
// view imports EnzymePanel.css through the enzyme checklist and the node runner cannot parse it
// (the approach manualDigest.test.ts takes for the same reason). The mounted window is checked in
// the packaged build by dev/harness/ui-review-digest-one-module.mjs.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { manualNamesFor, plasmidSummary, suggestionKind } from './digestWorkbench'
import { manualDigest } from './manualDigest'
import { planDigest, DEFAULT_DIGEST_OPTIONS } from './digestModel'
import { fastDigestEnzymeDefs } from './fastDigestSet'
import { getAllEnzymeDefs } from '../../enzymes/enzymeData'
import { MODULE_INFO } from '../../workspace/moduleCatalog'

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8')
const LIBRARY = getAllEnzymeDefs()

describe('what the suggestions are ranked by', () => {
  it('follows the number of plasmids and nothing else', () => {
    expect(suggestionKind(0)).toBe('none')
    expect(suggestionKind(1)).toBe('resolution')
    expect(suggestionKind(2)).toBe('discrimination')
    expect(suggestionKind(7)).toBe('discrimination')
  })
})

describe('a suggested digest opened under Manual', () => {
  it('ticks each enzyme under the name the enzyme library lists it by', () => {
    // The checklist compares names exactly, so a name in another case would tick nothing.
    expect(manualNamesFor(['ecori', 'BAMHI'], LIBRARY)).toEqual(['EcoRI', 'BamHI'])
  })

  it('keeps the spelling of an enzyme the library lists under that very name, also where an isoschizomer exists', () => {
    // BpiI and BbsI are two entries of the library; the kit sheet says BpiI and that is what is ticked.
    expect(manualNamesFor(['BpiI'], LIBRARY)).toEqual(['BpiI'])
    expect(manualNamesFor(['BbsI'], LIBRARY)).toEqual(['BbsI'])
  })

  it('resolves a name that is only an alias to the entry that carries it, and ticks no enzyme twice', () => {
    const library = [{ name: 'AarI', aliases: ['PaqCI'] }, { name: 'EcoRI' }]
    expect(manualNamesFor(['PaqCI', 'AarI', 'EcoRI', 'EcoRI'], library)).toEqual(['AarI', 'EcoRI'])
  })

  it('keeps a name the library does not know instead of dropping it', () => {
    expect(manualNamesFor(['NotAnEnzyme'], [{ name: 'EcoRI' }])).toEqual(['NotAnEnzyme'])
  })

  it('every tube the suggestions can name is found in the library under that name', () => {
    // If one were not, "Open in Manual" would tick a row that does not exist and the digest would
    // report the enzyme as not cutting.
    const names = new Set(LIBRARY.map((e) => e.name))
    for (const def of fastDigestEnzymeDefs()) expect(names.has(manualNamesFor([def.name], LIBRARY)[0]), def.name).toBe(true)
  })

  it('gives the SAME fragments under Manual as the suggestion showed', () => {
    // The whole point of handing a suggestion over: what is ticked must be the digest that was shown.
    // Two routes (the planner over the kit set, the manual digest over the whole library) on one
    // construct; a pseudo-random sequence so that several enzymes cut it.
    let x = 20261119
    // the HIGH bits: the low two bits of this generator repeat with period four (that gave "ACGTACGT..." and no digest at all)
    const next = () => ((x = (x * 1103515245 + 12345) & 0x7fffffff), x >> 16)
    const seq = Array.from({ length: 6000 }, () => 'ACGT'[next() % 4]).join('')
    expect(new Set(seq.match(/.{8}/g)).size).toBeGreaterThan(500)
    const plan = planDigest(seq, true, fastDigestEnzymeDefs(), { ...DEFAULT_DIGEST_OPTIONS, topN: 25 })
    expect(plan.combos.length).toBeGreaterThan(5)
    for (const combo of plan.combos) {
      const manual = manualDigest(seq, true, LIBRARY, manualNamesFor(combo.enzymes, LIBRARY))
      expect(manual.fragments, combo.enzymes.join(' + ')).toEqual(combo.fragments)
      expect(manual.nonCutters, combo.enzymes.join(' + ')).toEqual([])
    }
  })
})

describe('the line that says which plasmids the digest is of', () => {
  it('names one plasmid with its length and several by their names', () => {
    expect(plasmidSummary([], '')).toBe('no plasmid selected')
    expect(plasmidSummary([{ title: 'pDC143' }], '8,729 bp')).toBe('pDC143 · 8,729 bp')
    expect(plasmidSummary([{ title: 'pDC143' }, { title: 'pDC144' }], '')).toBe('pDC143 · pDC144')
  })
})

/** The `keywords: [...]` of a ToolDef, read from its source: importing the registry would load the
 *  editor (and its stylesheet) into the node runner. */
function keywordsIn(rel: string): string[] {
  const block = /keywords:\s*\[([^\]]*)\]/.exec(read(rel))
  if (!block) throw new Error(`${rel}: no keywords`)
  return [...block[1].matchAll(/'([^']+)'/g)].map((m) => m[1])
}

describe('the Digest module', () => {
  it('is registered, catalogued in the gel group and found by what the three modules were found by', () => {
    const tool = read('./digestWorkbenchTool.tsx')
    expect(tool).toMatch(/id: 'digest',\s+label: 'Digest',\s+resultKind: 'digest-workbench'/)
    expect(read('../registry.ts')).toMatch(/^\s+digestWorkbenchTool,$/m)
    expect(MODULE_INFO['tool:digest'].group).toBe('digest')
    const mine = keywordsIn('./digestWorkbenchTool.tsx')
    // The words the three removed modules declared (their ToolDefs as of 2.16.78), written out now that the files are gone.
    const theirs = [
      'gel', 'bands', 'fragment sizes', 'restriction', 'cut', 'diagnostic', 'plan a digest',
      'cut with these enzymes', 'my own enzymes', 'simulate a digest', 'check a clone',
      'tell plasmids apart', 'distinguish', 'compare constructs', 'which enzyme',
    ]
    for (const k of theirs) expect(mine, k).toContain(k)
    // ...and by their names, for whoever looks for a module by the name it had.
    for (const name of ['optimal digest', 'manual digest', 'compare digests']) expect(mine).toContain(name)
  })

  it('is the ONLY digest module: the three it replaced are gone and must not come back beside it', () => {
    const registry = read('../registry.ts')
    expect(registry).not.toMatch(/digestTool\b|manualDigestTool|comparatorTool/)
    for (const id of ['tool:optimal-digest', 'tool:manual-digest', 'tool:compare-digests']) expect(MODULE_INFO[id], id).toBeUndefined()
    expect(MODULE_INFO['tool:digest'].prime).toBe(true)
    expect(MODULE_INFO['tool:digest'].wip).toBeFalsy()
  })

  it('is a frame round the three result parts and draws none of them itself', () => {
    const view = read('./DigestWorkbenchView.tsx')
    expect(view).toMatch(/<OptimalDigestBody /)
    expect(view).toMatch(/<ComparatorResults /)
    expect(view).toMatch(/<ManualDigestPanel /)
    // No second gel, table or enzyme list in the frame itself.
    expect(view).not.toMatch(/<VirtualGel|<table|enzyme-panel__list/)
  })

  it('holds its own topology and never the one of the file (issues #66/#74), for every plasmid', () => {
    const view = read('./DigestWorkbenchView.tsx')
    expect(view).toMatch(/const \[circular, setCircular\] = useState\(true\)/)
    // the plasmid with the sequence its window holds now (whole-app review packet 3, digest-12), the topology always the window's
    expect(view).toMatch(/applied\.map\(\(p\) => \(\{ \.\.\.withLiveSequence\(p, candidates\), circular \}\)\)/)
    expect(view).toContain('<TopologyToggle')
  })

  it('starts with no enzyme ticked (issue #105) and hands the ticks to the checklist', () => {
    const view = read('./DigestWorkbenchView.tsx')
    expect(view).toMatch(/const \[chosen, setChosen\] = useState<string\[\]>\(\[\]\)/)
    expect(view).toMatch(/<ManualDigestPanel plasmids=\{plasmids\} chosen=\{chosen\} onChosenChange=\{setChosen\}[\s\S]*?\/>/)
    expect(view).not.toMatch(/readFilter/)
  })

  it('takes a changed plasmid selection over with a button, not tick by tick', () => {
    const view = read('./DigestWorkbenchView.tsx')
    expect(view).toMatch(/setApplied\(sel\.selection\)/)
    expect(view).toMatch(/disabled=\{sel\.selection\.length === 0\}/)
  })
})
