// Issue #150 — the shared cut-site cache serves any enzyme LIST from a cached superset (normally the
// whole universe, scanned once per construct in a background worker). That is only allowed if the
// answer equals scanning that list directly, so the oracle is the direct scan, over random
// sequences, random subsets, both topologies, and after edits. Plus the cache property the speed
// rests on: two open constructs with the same enzymes are two entries, not one evicting the other.
import { describe, it, expect, beforeEach } from 'vitest'
import { cutSequenceByRestrictionEnzyme, defaultEnzymesByName } from '@teselagen/sequence-utils'
import { cutsitesFor, cutsitesIfCheap, resetCutsiteCache, seedCutsites, sharedCutsites } from './cutsiteCacheBridge'
import type { CutsitesByName, EnzymeDef } from './cutsiteTypes'
import { basesFrom } from '../tools/cloning/cloningTestSequences'

let fullCalls = 0
const full = (sequence: string, circular: boolean, enzymes: EnzymeDef[]): CutsitesByName => {
  fullCalls++
  const out: CutsitesByName = {}
  for (const e of enzymes) {
    const cuts = cutSequenceByRestrictionEnzyme(sequence, circular, e as never) as unknown as CutsitesByName[string]
    if (cuts.length) out[e.name] = cuts
  }
  return out
}

const universe = Object.values(defaultEnzymesByName as Record<string, EnzymeDef>).filter((e) => e.forwardRegex)

let seed = 7
const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff)
const randomSeq = (n: number) => basesFrom(n, rnd)
const randomSubset = (k: number) => [...universe].sort(() => rnd() - 0.5).slice(0, k)

/** What a consumer reads off a result: per enzyme, the snip positions (ids are fresh per scan). */
const shape = (r: CutsitesByName | null) =>
  Object.fromEntries(
    Object.entries(r ?? {})
      .map(([k, v]) => [k, v.map((c) => `${c.topSnipPosition}/${c.bottomSnipPosition}/${c.start}-${c.end}`).sort()] as const)
      .sort(([a], [b]) => a.localeCompare(b)),
  )

beforeEach(() => {
  resetCutsiteCache()
  fullCalls = 0
})

describe('sharedCutsites serves a subset from the cached universe', () => {
  it('equals the direct scan of the subset, both topologies, many subsets', () => {
    for (const circular of [true, false]) {
      resetCutsiteCache()
      const seq = randomSeq(6000)
      seedCutsites(seq, circular, universe, full(seq, circular, universe))
      fullCalls = 0
      for (let t = 0; t < 25; t++) {
        const sub = randomSubset(1 + Math.floor(rnd() * 120))
        expect(shape(sharedCutsites(seq, circular, sub, full))).toEqual(shape(full(seq, circular, sub)))
      }
    }
  })

  it('answers a subset without scanning the construct again', () => {
    const seq = randomSeq(8000)
    seedCutsites(seq, true, universe, full(seq, true, universe))
    fullCalls = 0
    sharedCutsites(seq, true, randomSubset(102), full)
    expect(fullCalls).toBe(0)
  })

  it('stays equal to the direct scan after an edit (the universe entry is updated locally)', () => {
    let seq = randomSeq(8000)
    seedCutsites(seq, true, universe, full(seq, true, universe))
    for (let t = 0; t < 15; t++) {
      const at = 1500 + Math.floor(rnd() * 5000)
      seq = seq.slice(0, at) + randomSeq(1 + Math.floor(rnd() * 3)) + seq.slice(at + Math.floor(rnd() * 3))
      const sub = randomSubset(60)
      expect(shape(sharedCutsites(seq, true, sub, full))).toEqual(shape(full(seq, true, sub)))
    }
  })

  it('does not serve a definition that cuts differently under the same name', () => {
    const seq = randomSeq(5000)
    seedCutsites(seq, false, universe, full(seq, false, universe))
    const ecori = universe.find((e) => e.name === 'EcoRI')!
    const fake = { ...ecori, forwardRegex: 'GATC', reverseRegex: 'GATC' }
    expect(shape(sharedCutsites(seq, false, [fake], full))).toEqual(shape(full(seq, false, [fake])))
  })
})

describe('the local pass after an edit placed exactly at a site boundary', () => {
  // Random edits rarely land ON a boundary, and that is where the TscI bug lived (an insertion right
  // behind ACGT^ moved the snip and not the site). So aim the edits: at a site's first base, right
  // behind its last base, and at each of its snips, for every enzyme of the universe at once.
  it('equals the full scan, insertions and deletions, both topologies', () => {
    for (const circular of [true, false]) {
      resetCutsiteCache()
      let seq = randomSeq(3000)
      cutsitesFor(seq, circular, universe, full)
      for (let t = 0; t < 100; t++) {
        const now = full(seq, circular, universe)
        const sites = Object.values(now).flat().filter((c) => c.start > 300 && c.end < seq.length - 300 && c.start <= c.end)
        const c = sites[Math.floor(rnd() * sites.length)]
        const marks = [c.start, c.end + 1, c.topSnipPosition, c.bottomSnipPosition].filter((x): x is number => typeof x === 'number')
        const at = marks[Math.floor(rnd() * marks.length)]
        const del = rnd() < 0.5 ? 0 : 1 + Math.floor(rnd() * 3)
        seq = seq.slice(0, at) + (rnd() < 0.3 && del ? '' : randomSeq(1 + Math.floor(rnd() * 3))) + seq.slice(at + del)
        expect(shape(cutsitesFor(seq, circular, universe, full))).toEqual(shape(full(seq, circular, universe)))
      }
    }
  }, 60000)
})

describe('cutsitesIfCheap never scans a large set in full', () => {
  it('is null for a construct nothing was computed for', () => {
    expect(cutsitesIfCheap(randomSeq(3000), true, universe, full)).toBeNull()
    expect(fullCalls).toBe(0)
  })

  it('answers from the entry after a small edit', () => {
    const seq = randomSeq(9000)
    seedCutsites(seq, false, universe, full(seq, false, universe))
    fullCalls = 0
    const edited = seq.slice(0, 4000) + 'A' + seq.slice(4000)
    expect(shape(cutsitesIfCheap(edited, false, universe, full))).toEqual(shape(full(edited, false, universe)))
  })
})

describe('two constructs with the same enzymes are two cache entries', () => {
  it('alternating between them does not rescan either', () => {
    const a = randomSeq(5000)
    const b = randomSeq(5000)
    cutsitesFor(a, true, universe, full)
    cutsitesFor(b, true, universe, full)
    fullCalls = 0
    for (let i = 0; i < 5; i++) {
      cutsitesFor(a, true, universe, full)
      cutsitesFor(b, true, universe, full)
    }
    expect(fullCalls).toBe(0)
  })
})
