// Golden Gate assembly: the faults of the code review of 12.11.2026, each pinned by a case that failed on the code before the fix.
//   1. the ring offered is the best of ALL rings found (the search used to stop at 200 rings and rank only those)
//   2. a search that stopped early is not reported as "no closed ring"
//   3. the suggestions beside the assembly treat the slot of an empty vector as the container it is (as the list on the left does)
//   4. one chip per plasmid, unique row keys, the empty-vector count counts vectors
//   5. the window reads the enzymes again when they change
//   6. the placeholder-gene test stops as soon as the verdict is decided, and gives the same verdict
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { SearchRecord } from '../../search/librarySearch'
import { synonymousCodons, translate } from '../codon/geneticCode'
import { revComp } from '../../util/dna'
import { assemblyState, noRingMessage } from './assemblyState'
import { digestPart, solveRings, type PartDigest, type SourcePart } from './assemble'
import { COUNTER_SELECTION_MARKERS, counterSelectionIn, type CounterSelectionMarker } from './counterSelection'
import { fragmentKeys, indexFragments, onePerPlasmid, partOf, siteFree, withoutEmptyVectors, type IndexedFragment } from './fragmentIndex'
import { GREENGATE_SYSTEM } from './overhangSystems'
import { BSAI, OH, dest, entry, filler } from './syntheticParts'

const digests = (parts: SourcePart[]): PartDigest[] => parts.map((p) => digestPart(p, BSAI))

function record(part: SourcePart, i = 0): SearchRecord {
  return { folderIdx: 0, folderName: 'kit', rel: `${part.name}.gb`, displayName: `${part.name}.gb`, comments: [], circular: part.circular, length: part.sequence.length, sequence: part.sequence, features: part.features.map((f) => ({ ...f })), name: String(i) }
}

function permutations<T>(list: T[]): T[][] {
  if (list.length <= 1) return [list]
  return list.flatMap((x, i) => permutations([...list.slice(0, i), ...list.slice(i + 1)]).map((rest) => [x, ...rest]))
}

describe('the ring offered is the best of ALL rings found', () => {
  // a module whose two overhangs are reverse complements of each other fits either way round: two closed rings, one with a part reversed
  const parts = [entry('pre', OH.A, filler(80, 7), 'GGCT', 42), entry('mid', 'GGCT', filler(80, 6), 'AGCC', 41), entry('post', 'AGCC', filler(80, 8), OH.D, 43), dest('d', OH.A, OH.D, 6).part]

  it('a search that keeps one ring keeps the best one, whatever the order of the parts', () => {
    for (const order of permutations(parts)) {
      const all = solveRings(digests(order), BSAI)
      const one = solveRings(digests(order), BSAI, { maxRings: 1 })
      const names = order.map((p) => p.name).join(' ')
      expect(all.rings.length, names).toBeGreaterThanOrEqual(2)
      expect(one.rings, names).toHaveLength(1)
      expect([one.rings[0].sites, one.rings[0].reversed], names).toEqual([all.rings[0].sites, all.rings[0].reversed])
      // and the forward reading is the best one in every order
      expect(one.rings[0].reversed, names).toBe(0)
    }
  })

  it('says how many closed rings there are, also when fewer are kept', () => {
    const all = solveRings(digests(parts), BSAI)
    const one = solveRings(digests(parts), BSAI, { maxRings: 1 })
    expect(all.total).toBe(all.rings.length)
    expect(one.total).toBe(all.total)
    expect(one.truncated).toBe(false)
  })

  it('a search that ran out of steps says so and has no ring to offer', () => {
    const r = solveRings(digests(parts), BSAI, { maxSteps: 2 })
    expect(r.truncated).toBe(true)
    expect(r.rings).toHaveLength(0)
    expect(r.total).toBe(0)
  })
})

describe('a search that stopped early is not "no closed ring"', () => {
  it('the sentence says the search stopped when it did, and stays the plain statement when it did not', () => {
    expect(noRingMessage(false)).toBe('No closed ring')
    expect(noRingMessage(true)).toMatch(/stopped/)
    expect(noRingMessage(true)).not.toBe(noRingMessage(false))
  })

  it('the window asks that one function for the sentence', () => {
    const view = readFileSync(new URL('./GoldenGateView.tsx', import.meta.url), 'utf8')
    expect(view).toMatch(/noRingMessage\(state\.truncated\)/)
    expect(view).not.toMatch(/<span>No closed ring<\/span>/)
  })
})

describe('the suggestions beside the assembly treat an empty vector as a container', () => {
  const ccdb = [...COUNTER_SELECTION_MARKERS.find((m) => m.name === 'ccdB')!.protein].map((aa) => synonymousCodons(aa)[0]).join('')
  const vec = entry('pVec', OH.A, ccdb, OH.H, 71) // slot A to H holding ccdB
  // a module that reads A to CCTA: the other way round it begins at H, so it is what can follow the vector's slot, although it shares the vector's left overhang
  const rev = entry('pRev', OH.A, filler(90, 74), revComp(OH.H), 74)
  const all = siteFree(indexFragments([vec, rev].map((p) => record(p)), BSAI))
  const containers = new Set(all.filter((f) => f.marker).map((f) => f.partId))
  const listed = withoutEmptyVectors(all) // what the window passes in while empty vectors are hidden

  it('offers the module that can follow the vector slot, as the list on the left does', () => {
    const state = assemblyState([partOf(record(vec))], BSAI, GREENGATE_SYSTEM, listed, containers)
    const offered = state.ends.flatMap((e) => e.candidates.map((c) => c.partName))
    expect(offered).toContain('pRev')
  })

  it('still hides a module for a slot that a chosen ordinary part occupies', () => {
    const a = entry('pA', OH.A, filler(90, 75), OH.B, 75)
    const a2 = entry('pA2', OH.A, filler(90, 76), OH.B, 76)
    const b = entry('pB', OH.B, filler(90, 77), OH.C, 77)
    const idx = siteFree(indexFragments([a, a2, b].map((p) => record(p)), BSAI))
    const state = assemblyState([partOf(record(a))], BSAI, GREENGATE_SYSTEM, idx, new Set())
    const offered = state.ends.flatMap((e) => e.candidates.map((c) => c.partName))
    expect(offered).toContain('pB')
    expect(offered).not.toContain('pA2')
  })
})

describe('chips, row keys and the empty-vector count', () => {
  const frag = (partId: string, left: string, right: string, length = 50): IndexedFragment => ({ partId, partName: partId, left, right, length, siteCount: 0, contains: [], haystack: '', annotations: [] })

  it('one chip per plasmid, the first fragment of it', () => {
    const list = [frag('p1', 'A', 'B'), frag('p1', 'A', 'B', 70), frag('p2', 'A', 'B')]
    expect(onePerPlasmid(list).map((f) => [f.partId, f.length])).toEqual([['p1', 50], ['p2', 50]])
  })

  it('row keys are unique, and a row keeps its key when the list is filtered', () => {
    const list = [frag('p1', 'ACCT', 'AACA'), frag('p1', 'ACCT', 'AACA'), frag('p2', 'ACCT', 'GGCT')]
    const keys = fragmentKeys(list)
    expect(new Set(keys).size).toBe(3)
    expect(fragmentKeys([list[2]])[0]).toBe(keys[2])
  })

  it('the window counts the plasmids with an empty-vector slot, not the slots, and keys its rows through fragmentKeys', () => {
    const view = readFileSync(new URL('./GoldenGateView.tsx', import.meta.url), 'utf8')
    const derived = readFileSync(new URL('./useFragmentsAndAssembly.ts', import.meta.url), 'utf8') // the chain of memos the window takes its lists from
    expect(view).toMatch(/useFragmentsAndAssembly\(/)
    expect(derived).toMatch(/containerIds\.size/)
    expect(derived).not.toMatch(/everything\.filter\(\(f\) => f\.marker\)\.length/)
    expect(derived).toMatch(/fragmentKeys\(/)
    expect(view).not.toMatch(/key=\{`\$\{f\.partId\}#\$\{i\}`\}/)
    // the chips are keyed by plasmid, which is unique only because the candidates went through onePerPlasmid first
    expect(view).toMatch(/onePerPlasmid\(candidates\)/)
  })
})

describe('the window reads the enzymes again when they change', () => {
  it('subscribes through useEnzymeDefs and never reads the enzyme list once in a memo', () => {
    const view = readFileSync(new URL('./GoldenGateView.tsx', import.meta.url), 'utf8')
    const editor = readFileSync(new URL('./SystemEditor.tsx', import.meta.url), 'utf8') // the settings editor, a file of its own
    expect(view).toMatch(/useEnzymeDefs\(\)/)
    expect(editor).toMatch(/useEnzymeDefs\(\)/)
    expect(view + editor).not.toMatch(/useMemo\(systemEnzymeOptions,\s*\[\]\)/)
    // the system's enzyme and the one typed in the editor are resolved through memos that depend on the definitions
    expect(view).toMatch(/resolveEnzyme\(system\.enzyme\) : undefined\), \[system, enzymeDefs\]/)
    expect(editor).toMatch(/useMemo\(\(\) => resolveEnzyme\(enzymeName\), \[enzymeName, enzymeDefs\]\)/)
    expect(editor).toMatch(/useMemo\(systemEnzymeOptions, \[enzymeDefs\]\)/)
  })
})

describe('the placeholder-gene test stops when the verdict is decided and agrees with the full test', () => {
  // the test as it was: every window against every frame, no early exit
  const WINDOW = 20
  function sixFrames(dna: string): string[] {
    const out: string[] = []
    for (const strand of [dna, revComp(dna)]) for (let f = 0; f < 3; f++) out.push(translate(strand.slice(f)))
    return out
  }
  function reference(dna: string, markers: readonly CounterSelectionMarker[]): string[] {
    if (!markers.length || dna.length < WINDOW * 3 || dna.length > 20_000) return []
    const frames = sixFrames(dna.toUpperCase())
    const found: string[] = []
    for (const m of markers) {
      const windows: string[] = []
      for (let i = 0; i + WINDOW <= m.protein.length; i++) windows.push(m.protein.slice(i, i + WINDOW))
      const present = new Set<string>()
      for (const w of windows) if (frames.some((p) => p.includes(w))) present.add(w)
      if (present.size >= windows.length * 0.5) found.push(m.name)
    }
    return found
  }
  const back = (p: string, k: number): string => [...p].map((aa) => synonymousCodons(aa)[k % synonymousCodons(aa).length]).join('')
  const sacB = COUNTER_SELECTION_MARKERS.find((m) => m.name === 'sacB')!.protein
  const ccdB = COUNTER_SELECTION_MARKERS.find((m) => m.name === 'ccdB')!.protein

  it('gives the same answer as the full test on slots of every share of each gene, either strand', () => {
    let hits = 0
    let misses = 0
    for (const marker of [sacB, ccdB]) {
      for (let share = 0; share <= 10; share++) {
        const cut = Math.floor((marker.length * share) / 10)
        for (const strandFlip of [false, true]) {
          const dna0 = filler(60, share + 1) + back(marker.slice(0, cut), share) + filler(120, share + 50)
          const dna = strandFlip ? revComp(dna0) : dna0
          const got = counterSelectionIn(dna)
          expect(got, `${marker === sacB ? 'sacB' : 'ccdB'} ${share}/10 flip ${strandFlip}`).toEqual(reference(dna, COUNTER_SELECTION_MARKERS))
          if (got.length) hits++
          else misses++
        }
      }
    }
    // both verdicts occur, so the early exits of both kinds were taken
    expect(hits).toBeGreaterThan(0)
    expect(misses).toBeGreaterThan(0)
  })
})
