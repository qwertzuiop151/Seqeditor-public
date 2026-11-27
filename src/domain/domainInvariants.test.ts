// PROPERTY tests over the domain logic: each asserts something that must hold for ANY input, so a
// failure is a real defect regardless of what the "right" answer for a given case would be. Written
// during the 2026-07-25 whole-app review to check the angles a read-through cannot cover — origin
// wrap, empty/degenerate ranges, circular arithmetic — and kept because they are the safety net for
// the refactors in docs/audits/SeqEditor_Code-Review-Fix-Plan_2026-07-25.md (especially splitting
// Workspace and unifying the reverse-complement helpers).
//
// All ten passed on first run, which is the reason none of them is a bug report: the circular /
// origin-spanning arithmetic in this codebase is sound. They exist to keep it that way.
//
// Inputs are pseudo-random from a FIXED seed (no Date.now/Math.random), so a failure reproduces.
import { describe, it, expect } from 'vitest'
import { fragmentsFromCuts } from '../tools/digest/digestModel'
import { gcProfile, windowRangeAt } from '../tools/gc/gcProfile'
import { inSilicoPcr, findBindingSites } from '../tools/pcr/inSilicoPcr'
import { clipToRange, rangeLength, rangeSpans } from '../util/rangeGeometry'
import { reverseComplementRange } from '../io/revcompSelection'
import { assignRows } from '../map/stacking'
import { primerSequence } from '../io/incompletePrimers'

const rng = (seed: number) => () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff)
const dna = (n: number, r: () => number) => Array.from({ length: n }, () => 'ACGT'[Math.floor(r() * 4)]).join('')

describe('INVARIANT: circular digest fragments tile the plasmid exactly', () => {
  it('sum(fragments) === seqLen for any cut set', () => {
    const r = rng(7)
    const bad: string[] = []
    for (let t = 0; t < 300; t++) {
      const len = 100 + Math.floor(r() * 5000)
      const cuts = Array.from({ length: 1 + Math.floor(r() * 8) }, () => Math.floor(r() * len))
      const frags = fragmentsFromCuts(cuts, len, true)
      const sum = frags.reduce((a, b) => a + b, 0)
      if (frags.length && sum !== len) bad.push(`len=${len} cuts=${[...new Set(cuts)].sort((a, b) => a - b)} sum=${sum}`)
    }
    expect(bad.slice(0, 5)).toEqual([])
  })
  it('LINEAR: sum(fragments) === seqLen too', () => {
    const r = rng(11)
    const bad: string[] = []
    for (let t = 0; t < 300; t++) {
      const len = 100 + Math.floor(r() * 5000)
      const cuts = Array.from({ length: 1 + Math.floor(r() * 8) }, () => 1 + Math.floor(r() * (len - 1)))
      const frags = fragmentsFromCuts(cuts, len, false)
      const sum = frags.reduce((a, b) => a + b, 0)
      if (sum !== len) bad.push(`len=${len} cuts=${[...new Set(cuts)].sort((a, b) => a - b)} sum=${sum}`)
    }
    expect(bad.slice(0, 5)).toEqual([])
  })
})

describe('INVARIANT: rangeGeometry is self-consistent', () => {
  it('rangeSpans total length === rangeLength, wrapping or not', () => {
    const bad: string[] = []
    const L = 100
    for (let s = 0; s < L; s += 7) {
      for (let e = 0; e < L; e += 11) {
        const spans = rangeSpans(s, e, L)
        const total = spans.reduce((a, sp) => a + (sp.to - sp.from), 0)
        if (total !== rangeLength(s, e, L)) bad.push(`start=${s} end=${e} spans=${total} rangeLength=${rangeLength(s, e, L)}`)
      }
    }
    expect(bad.slice(0, 5)).toEqual([])
  })
  it('clipToRange never yields more bases than the annotation has', () => {
    const bad: string[] = []
    const L = 100
    for (let as = 0; as < L; as += 9) {
      for (let ae = 0; ae < L; ae += 13) {
        for (const [ss, se] of [[10, 40], [80, 20], [0, 99], [50, 50]]) {
          const clipped = clipToRange(as, ae, ss, se, L)
          const got = clipped.reduce((a, sp) => a + (sp.to - sp.from), 0)
          const annLen = rangeLength(as, ae, L)
          if (got > annLen) bad.push(`ann=${as}..${ae} sel=${ss}..${se} clipped=${got} > annLen=${annLen}`)
        }
      }
    }
    expect(bad.slice(0, 5)).toEqual([])
  })
})

describe('INVARIANT: reverse-complementing a range preserves length and never drops annotations', () => {
  it('length preserved and feature count never decreases', () => {
    const r = rng(3)
    const bad: string[] = []
    for (let t = 0; t < 120; t++) {
      const L = 60 + Math.floor(r() * 200)
      const seq = dna(L, r)
      const feats = Array.from({ length: 4 }, (_, i) => ({
        id: `f${i}`, name: `f${i}`, start: Math.floor(r() * L), end: Math.floor(r() * L), strand: 1,
      }))
      const s = Math.floor(r() * L)
      const e = Math.floor(r() * L)
      const out = reverseComplementRange({ sequence: seq, circular: true, features: feats, primers: [] }, s, e)
      if (out.sequence.length !== L) bad.push(`len ${L} -> ${out.sequence.length} (sel ${s}..${e})`)
      if ((out.features?.length ?? 0) < feats.length) bad.push(`dropped features: ${feats.length} -> ${out.features?.length} (sel ${s}..${e})`)
    }
    expect(bad.slice(0, 5)).toEqual([])
  })
})

describe('INVARIANT: stacking never overlaps two annotations in one row', () => {
  it('no two same-row intervals overlap (circular)', () => {
    const r = rng(5)
    const bad: string[] = []
    for (let t = 0; t < 200; t++) {
      const L = 200
      const ivs = Array.from({ length: 2 + Math.floor(r() * 10) }, () => ({ start: Math.floor(r() * L), end: Math.floor(r() * L) }))
      const { rows } = assignRows(ivs, L)
      const covers = (iv: { start: number; end: number }) => {
        const set = new Set<number>()
        if (iv.end >= iv.start) for (let p = iv.start; p <= iv.end; p++) set.add(p)
        else { for (let p = iv.start; p < L; p++) set.add(p); for (let p = 0; p <= iv.end; p++) set.add(p) }
        return set
      }
      for (let i = 0; i < ivs.length; i++) {
        for (let j = i + 1; j < ivs.length; j++) {
          if (rows[i] !== rows[j]) continue
          const a = covers(ivs[i]); const b = covers(ivs[j])
          if ([...a].some((p) => b.has(p))) bad.push(`row ${rows[i]}: ${JSON.stringify(ivs[i])} overlaps ${JSON.stringify(ivs[j])}`)
        }
      }
    }
    expect(bad.slice(0, 5)).toEqual([])
  })
})

describe('INVARIANT: GC profile stays inside the molecule', () => {
  it('every band position is a valid 1-based coordinate and gc is 0..1', () => {
    const r = rng(13)
    const bad: string[] = []
    for (const circular of [true, false]) {
      for (let t = 0; t < 40; t++) {
        const L = 50 + Math.floor(r() * 900)
        const p = gcProfile(dna(L, r), 25, { circular, columns: 200 })
        for (const b of p.bands) {
          if (b.position < 1 || b.position > L) bad.push(`circular=${circular} L=${L} band position ${b.position} outside 1..${L}`)
          // EPS: mean is sum/count, so it can differ from min/max in the last float bit when a
          // column holds one window (0.7200000000000001 vs 0.72). Not a defect.
          const EPS = 1e-9
          if (b.min < -EPS || b.max > 1 + EPS || b.mean < b.min - EPS || b.mean > b.max + EPS) {
            bad.push(`circular=${circular} band ${JSON.stringify(b)} not ordered/in range`)
          }
        }
        for (const pos of [1, Math.floor(L / 2), L]) {
          const w = windowRangeAt(pos, 25, L)
          if (w.start < 0 || w.end >= L || w.end < w.start) bad.push(`windowRangeAt(${pos},25,${L}) = ${JSON.stringify(w)} outside 0..${L - 1}`)
        }
      }
    }
    expect(bad.slice(0, 5)).toEqual([])
  })
})

describe('INVARIANT: in-silico PCR products fit the template', () => {
  it('a circular amplicon is never longer than the plasmid plus both primers', () => {
    const r = rng(17)
    const bad: string[] = []
    for (let t = 0; t < 60; t++) {
      const L = 300 + Math.floor(r() * 2000)
      const seq = dna(L, r)
      const a = seq.slice(50, 70)
      const b = seq.slice(200, 220)
      const rc = (s: string) => s.split('').reverse().map((c) => ({ A: 'T', T: 'A', G: 'C', C: 'G' })[c] ?? 'N').join('')
      const res = inSilicoPcr(seq, true, [{ name: 'f', sequence: a }, { name: 'r', sequence: rc(b) }], { k: 12 })
      for (const amp of res.amplicons) {
        if (amp.length > L + a.length + b.length) bad.push(`L=${L} amplicon ${amp.length} > L+primers`)
        if (amp.length <= 0) bad.push(`L=${L} amplicon length ${amp.length}`)
      }
    }
    expect(bad.slice(0, 5)).toEqual([])
  })
  it('every binding site position is a valid 1-based coordinate', () => {
    const r = rng(19)
    const bad: string[] = []
    for (let t = 0; t < 60; t++) {
      const L = 200 + Math.floor(r() * 800)
      const seq = dna(L, r)
      for (const circular of [true, false]) {
        const sites = findBindingSites(seq, circular, { name: 'p', sequence: seq.slice(10, 30) }, 12)
        for (const s of sites) if (s.pos3 < 1 || s.pos3 > L) bad.push(`circular=${circular} L=${L} pos3=${s.pos3}`)
      }
    }
    expect(bad.slice(0, 5)).toEqual([])
  })
  it('the first and the last base of the template are positions 1 and L: a primer at either end is placed on them', () => {
    // Review finding pcrt-10: a primer in the middle of the template (10..30) is at a valid position even when the position is one too large; at the ends it is not.
    const r = rng(29)
    const rc = (s: string) => s.split('').reverse().map((c) => ({ A: 'T', T: 'A', G: 'C', C: 'G' })[c as 'A']).join('')
    const bad: string[] = []
    let placed = 0
    for (let t = 0; t < 60; t++) {
      const L = 200 + Math.floor(r() * 800)
      const seq = dna(L, r)
      for (const circular of [true, false]) {
        const pos = (primer: string, strand: 1 | -1) => findBindingSites(seq, circular, { name: 'p', sequence: primer }, 12).filter((s) => s.strand === strand).map((s) => s.pos3)
        const expectAt = (what: string, got: number[], want: number) => {
          placed++
          if (!got.includes(want)) bad.push(`circular=${circular} L=${L} ${what}: wanted ${want}, got ${got}`)
        }
        expectAt('forward primer ending on the last base', pos(seq.slice(L - 20), 1), L) // its 3' base is the last base
        expectAt('reverse primer starting on the first base', pos(rc(seq.slice(0, 20)), -1), 1) // its 3' base is the first base
        if (circular) expectAt('reverse primer over the origin', pos(rc(seq.slice(L - 1) + seq.slice(0, 19)), -1), L) // it reads from the last base round to base 19: 3' base = the last base
      }
    }
    expect(placed).toBe(60 * (3 + 2)) // 60 templates: 3 placements on the circle, 2 on the linear template
    expect(bad.slice(0, 5)).toEqual([])
  })
})

describe('INVARIANT: an origin-spanning primer reads its full length', () => {
  it('primerSequence returns exactly the bases the annotation covers', () => {
    const r = rng(23)
    const bad: string[] = []
    const L = 120
    const seq = dna(L, r)
    for (const [s, e] of [[10, 30], [110, 10], [119, 0], [0, 0], [119, 119]]) {
      const got = primerSequence(seq, true, { id: 'p', start: s, end: e, forward: true })
      const want = rangeLength(s, e, L)
      if (got.length !== want) bad.push(`start=${s} end=${e}: got ${got.length} bases, range covers ${want}`)
    }
    expect(bad.slice(0, 5)).toEqual([])
  })
})
