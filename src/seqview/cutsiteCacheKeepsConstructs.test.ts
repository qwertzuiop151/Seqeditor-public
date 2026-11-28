// The cut-site cache keeps the result of every construct a window needs (whole-app review 22.11.2026, findings digest-01, digest-02,
// enzymes-data-and-logic-07).
//
//  digest-02: two plasmids that differ by one small change near the start or the end of the file. The result of the second replaced the
//             entry of the first (it was taken for an edit of it), then the first was asked for again and replaced the second, without end.
//  digest-01: a window that needs more constructs at once than the cache has places (12) never saw them all present: each new result
//             pushed out one that was needed, which was then scanned again.
//
// Real code: cutsiteCacheBridge with the scan the app uses, over the enzyme set of sequence-utils.
import { beforeEach, describe, expect, it } from 'vitest'
import { cutSequenceByRestrictionEnzyme, defaultEnzymesByName } from '@teselagen/sequence-utils'
import { cutsitesFor, cutsitesIfCheap, forgetCutsitesOf, holdCutsites, resetCutsiteCache, seedCutsites } from './cutsiteCacheBridge'
import type { CutsitesByName, EnzymeDef } from './cutsiteTypes'
import { basesFrom } from '../tools/cloning/cloningTestSequences'

const full = (sequence: string, circular: boolean, enzymes: EnzymeDef[]): CutsitesByName => {
  const out: CutsitesByName = {}
  for (const e of enzymes) {
    const cuts = cutSequenceByRestrictionEnzyme(sequence, circular, e as never) as unknown as CutsitesByName[string]
    if (cuts.length) out[e.name] = cuts
  }
  return out
}
const universe = Object.values(defaultEnzymesByName as Record<string, EnzymeDef>).filter((e) => e.forwardRegex)

let seed = 11
const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff)
const randomSeq = (n: number) => basesFrom(n, rnd)
const mutate = (s: string, at: number) => s.slice(0, at) + (s[at] === 'A' ? 'C' : 'A') + s.slice(at + 1)
const shape = (r: CutsitesByName | null) =>
  Object.fromEntries(
    Object.entries(r ?? {})
      .map(([k, v]) => [k, v.map((c) => `${c.topSnipPosition}/${c.bottomSnipPosition}/${c.start}-${c.end}`).sort()] as const)
      .sort(([a], [b]) => a.localeCompare(b)),
  )
const scanned = (s: string, circular = true) => seedCutsites(s, circular, universe, full(s, circular, universe))
const cached = (s: string, circular = true) => cutsitesIfCheap(s, circular, universe, full)

beforeEach(() => resetCutsiteCache())

describe('a scanned construct keeps its entry when a similar construct is scanned too', () => {
  for (const at of [50, 4350]) {
    it(`two plasmids that differ at base ${at} of 4400 are both answered after one scan each`, () => {
      const a = randomSeq(4400)
      const b = mutate(a, at)
      scanned(a)
      expect(cached(b)).toBeNull() // near the origin of a ring the local pass declines: b needs its own scan
      scanned(b)
      // both in the same pass, as a window with both plasmids asks; and again, so the order of asking does not matter
      for (let round = 0; round < 3; round++) {
        expect(shape(cached(a))).toEqual(shape(full(a, true, universe)))
        expect(shape(cached(b))).toEqual(shape(full(b, true, universe)))
      }
    })
  }

  it('control: a change in the middle is derived from the other entry, no scan needed', () => {
    const a = randomSeq(4400)
    const b = mutate(a, 2000)
    scanned(a)
    expect(shape(cached(b))).toEqual(shape(full(b, true, universe)))
  })

  it('an exact entry is preferred over a similar one that was used more recently', () => {
    const a = randomSeq(4400)
    const b = mutate(a, 50)
    scanned(a)
    scanned(b) // b is now the most recent, and one small splice away from a
    const got = cached(a)
    expect(got).not.toBeNull()
    expect(shape(got)).toEqual(shape(full(a, true, universe)))
  })
})

describe('what a window holds is neither pushed out nor replaced', () => {
  const plasmids = (n: number) => Array.from({ length: n }, () => randomSeq(600))

  it('control: without a hold the cache keeps 12 constructs, the 13th pushes the oldest out', () => {
    const all = plasmids(13)
    for (const s of all) scanned(s)
    expect(cached(all[0])).toBeNull()
    for (const s of all.slice(1)) expect(cached(s)).not.toBeNull()
  })

  it('13 held constructs are all present after one scan each, and 30 are too', () => {
    for (const n of [13, 30]) {
      resetCutsiteCache()
      const all = plasmids(n)
      const release = holdCutsites(all.map((sequence) => ({ sequence, circular: true })))
      for (const s of all) scanned(s)
      for (const s of all) expect(cached(s)).not.toBeNull()
      release()
    }
  })

  it('held constructs do not take the places of the others: 12 more still fit beside them', () => {
    const held = plasmids(13)
    const others = plasmids(12)
    const release = holdCutsites(held.map((sequence) => ({ sequence, circular: true })))
    for (const s of [...held, ...others]) scanned(s)
    for (const s of [...held, ...others]) expect(cached(s)).not.toBeNull()
    release()
  })

  it('after the release the cache is back at its size, the most recently used stay', () => {
    const all = plasmids(20)
    const release = holdCutsites(all.map((sequence) => ({ sequence, circular: true })))
    for (const s of all) scanned(s)
    release()
    const left = all.filter((s) => cached(s) !== null)
    expect(left.length).toBe(12)
    expect(left).toEqual(all.slice(8))
  })

  it('a construct held by two windows stays until both have let go', () => {
    const all = plasmids(14)
    const one = holdCutsites([{ sequence: all[0], circular: true }])
    const two = holdCutsites([{ sequence: all[0], circular: true }])
    scanned(all[0])
    one()
    for (const s of all.slice(1)) scanned(s) // 13 others: without the second hold the first would be pushed out
    expect(cached(all[0])).not.toBeNull()
    two()
    two() // letting go twice is harmless
    for (const s of plasmids(12)) scanned(s) // asking above made it the most recently used: 12 newer ones push it out now
    expect(cached(all[0])).toBeNull()
  })

  it('a held construct keeps at most 12 entries of its own (one per enzyme set it was asked for)', () => {
    const a = randomSeq(600)
    let scans = 0
    const counting = (s: string, c: boolean, e: EnzymeDef[]) => { scans++; return full(s, c, e) }
    const sets = Array.from({ length: 13 }, (_, i) => universe.slice(i * 9, i * 9 + 9)) // 9 enzymes each: too many to be scanned inline
    const release = holdCutsites([{ sequence: a, circular: true }])
    for (const set of sets.slice(0, 12)) cutsitesFor(a, true, set, counting)
    scans = 0
    cutsitesFor(a, true, sets[0], counting) // 12 sets: the first is still there
    expect(scans).toBe(0)
    for (const set of sets) cutsitesFor(a, true, set, counting) // the 13th pushes the least recently used out
    scans = 0
    cutsitesFor(a, true, sets[0], counting)
    expect(scans).toBe(1)
    release()
  })

  it('closing the construct window does not take the cut sites from a window that still holds them', () => {
    const a = randomSeq(600)
    scanned(a)
    const release = holdCutsites([{ sequence: a, circular: true }])
    forgetCutsitesOf(a) // what the Workspace calls when the construct's own window closes
    expect(cached(a)).not.toBeNull()
    release()
    forgetCutsitesOf(a)
    expect(cached(a)).toBeNull()
  })

  it('a held entry is not replaced by a construct derived from it; an entry nobody holds still is (typing)', () => {
    const a = randomSeq(4400)
    const b = mutate(a, 2000)
    // not held: b is taken for an edit of a and takes its place, as while typing
    scanned(a)
    cutsitesFor(b, true, universe, full)
    forgetCutsitesOf(b)
    expect(cached(a)).toBeNull()
    // held: both stay
    resetCutsiteCache()
    const release = holdCutsites([{ sequence: a, circular: true }])
    scanned(a)
    cutsitesFor(b, true, universe, full)
    forgetCutsitesOf(b)
    expect(cached(a)).not.toBeNull()
    release()
  })
})
