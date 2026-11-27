// Drift guard for the two OVE patches of issues #150/#151 (large genomes).
//
// 1. seqEditorPerOwnerMemo — OVE's selectors memoize with ONE entry, so two mounted editors evicted
//    each other on every store update and a 364 kb genome's ORFs, translations and row layout were
//    recomputed per dispatch (double-click on a feature ~1 s, keystroke ~400 ms beside a second
//    window). The cache now keeps an entry per owner (first object argument).
// 2. seqEditorOrfsOnlyWhenShown — ORFs were searched on every edit with the ORF layer hidden.
//
// As for every OVE patch here, two halves: the bundle in node_modules carries it AND the checked-in
// patch does (a patch that node_modules never received is this project's standing footgun), plus
// the patched function behaves as intended when run on its own.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const root = resolve(__dirname, '../..')
const bundle = readFileSync(resolve(root, 'node_modules/@teselagen/ove/index.es.js'), 'utf8')
const patch = readFileSync(resolve(root, 'vendor/ove/index.es.js'), 'utf8')

type Cache = { get(k: unknown[]): unknown; put(k: unknown[], v: unknown): void; getEntries(): unknown[]; clear(): void }

function patchedCache(): Cache {
  const m = /function createSingletonCache\(equals\) \{[^]*?\r?\n\}\r?\n/.exec(bundle)
  if (!m) throw new Error('createSingletonCache not in the OVE bundle')
  const make = new Function('NOT_FOUND', '__name', `${m[0]}; return createSingletonCache;`)('NOT_FOUND', (f: unknown) => f)
  const eq = (a: unknown[], b: unknown[]) => a.length === b.length && a.every((x, i) => x === b[i])
  return make(eq) as Cache
}

describe('OVE selector cache keeps one entry per editor (issue #150)', () => {
  it('is in the bundle AND in the OVE fork source', () => {
    expect(bundle).toContain('seqEditorPerOwnerMemo')
    expect(patch).toContain('seqEditorPerOwnerMemo')
  })

  it('alternating two editors hits for both', () => {
    const c = patchedCache()
    const edA = { name: 'a' }
    const edB = { name: 'b' }
    c.put([edA, 1], 'A')
    c.put([edB, 1], 'B')
    for (let i = 0; i < 3; i++) {
      expect(c.get([edA, 1])).toBe('A')
      expect(c.get([edB, 1])).toBe('B')
    }
  })

  it('keeps the equality semantics: any differing argument is a miss', () => {
    const c = patchedCache()
    const ed = {}
    c.put([ed, 1], 'x')
    expect(c.get([ed, 2])).toBe('NOT_FOUND')
    expect(c.get([{}, 1])).toBe('NOT_FOUND')
  })

  it('holds a handful of all-primitive keys (a sequence string per editor)', () => {
    const c = patchedCache()
    for (let i = 0; i < 4; i++) c.put([`seq${i}`, true], i)
    for (let i = 0; i < 4; i++) expect(c.get([`seq${i}`, true])).toBe(i)
  })
})

describe('ORFs are not searched while hidden (issue #150)', () => {
  it('is in the bundle AND in the OVE fork source', () => {
    expect(bundle).toContain('seqEditorOrfsOnlyWhenShown')
    expect(patch).toContain('seqEditorOrfsOnlyWhenShown')
  })

  it('the main view and the translations take the visibility-gated selector', () => {
    expect(bundle).toMatch(/selectors\.filteredPartsSelector,\s*visibleOrfsSelector,\s*\(uppercaseSequenceMapFont2/)
    expect(bundle).toMatch(/sequenceSelector,\s*visibleOrfsSelector,\s*\(state2\) => state2\.annotationVisibility\.orfTranslations/)
  })

  it('returns the shared empty list unless ORFs or ORF translations are shown', () => {
    const m = /const visibleOrfsSelector = [^]*?"visibleOrfsSelector"\);/.exec(bundle)
    if (!m) throw new Error('visibleOrfsSelector not in the OVE bundle')
    let searched = 0
    const orfsSelector = () => { searched++; return ['orf'] }
    const sel = new Function('orfsSelector', 'NO_ORFS_SHOWN', '__name', `${m[0]}; return visibleOrfsSelector;`)(orfsSelector, [], (f: unknown) => f) as (s: unknown) => unknown[]
    expect(sel({ annotationVisibility: { orfs: false, orfTranslations: false } })).toEqual([])
    expect(searched).toBe(0)
    expect(sel({ annotationVisibility: { orfs: true } })).toEqual(['orf'])
    expect(sel({ annotationVisibility: { orfTranslations: true } })).toEqual(['orf'])
  })
})
