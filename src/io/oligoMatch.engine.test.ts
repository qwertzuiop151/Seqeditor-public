// The indexed matcher (sweep 2026-09-27) must give EXACTLY the answer of the implementation it
// replaced. That implementation is kept below, verbatim, as the oracle — it was slow (12.3 s on
// 494 kb x 2000 oligos) but it is the behaviour every annotation in the real files was made with.
// Compared hit for hit, IN ORDER, over random constructs built to provoke the edge cases: short
// constructs, lowercase, N runs, tandem repeats, hits across the origin, oligos longer than the
// construct, 5' tails, both modes, anchors below and above the index's 10-mer. The real oligo
// tables against real constructs are the headless gate `dev/oligo-tables/oligo-match-engine-gate.mjs`.
import { describe, it, expect } from 'vitest'
import { cleanBases, isPureAcgt, revComp } from '../util/dna'
import { matchOligoIn, matchOligos, prepareHost, type MatchOptions, type Oligo, type OligoHit } from './oligoMatch'

// ---- the previous implementation (git 7fb5612, src/io/oligoMatch.ts), unchanged ----
function indicesOf(hay: string, needle: string): number[] {
  const res: number[] = []
  if (!needle) return res
  let i = hay.indexOf(needle)
  while (i !== -1) {
    res.push(i)
    i = hay.indexOf(needle, i + 1)
  }
  return res
}
function matchOligoReference(constructSeq: string, circular: boolean, oligo: Oligo, opts: MatchOptions = {}): OligoHit[] {
  const mode = opts.mode ?? 'full'
  const minAnchor = Math.max(1, opts.minAnchor ?? 15)
  const minOligoLen = Math.max(1, opts.minOligoLen ?? 10)
  const O = cleanBases(oligo.sequence)
  const hostUC = constructSeq.toUpperCase()
  if (O.length < minOligoLen || hostUC.length === 0) return []
  if (!isPureAcgt(O)) return []
  const lo = mode === 'full' ? O.length : Math.min(minAnchor, O.length)
  const hits: OligoHit[] = []
  for (const forward of [true, false] as const) {
    for (let L = O.length; L >= lo; L--) {
      const suffix = O.slice(O.length - L)
      const needle = forward ? suffix : revComp(suffix)
      const hay = circular ? hostUC + hostUC.slice(0, Math.max(0, needle.length - 1)) : hostUC
      const starts = indicesOf(hay, needle).filter((i) => i < hostUC.length)
      if (starts.length === 0) continue
      for (const i of starts) {
        const rawEnd = i + L - 1
        const end = rawEnd >= hostUC.length ? rawEnd - hostUC.length : rawEnd
        hits.push({ name: oligo.name, start: i, end, strand: forward ? 1 : -1, forward, matchLen: L, oligoLen: O.length })
      }
      break
    }
  }
  return hits
}
// -------------------------------------------------------------------------------------

function rng(seed: number) {
  let s = seed >>> 0
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32)
}

describe('indexed oligo matcher == the previous implementation', () => {
  // The index is built for EVERY construct here (minIndexedLength 0): the production threshold
  // would send these short constructs down the direct scan and leave the indexed path unexercised.
  it('agrees hit for hit on 400 random constructs x 60 oligos, both modes', { timeout: 120000 }, () => {
    const r = rng(20260927)
    const pick = (s: string) => s[(r() * s.length) | 0]
    const dna = (n: number, alphabet = 'ACGT') => Array.from({ length: n }, () => pick(alphabet)).join('')
    let compared = 0
    let withHits = 0
    for (let c = 0; c < 400; c++) {
      // Low-complexity alphabets and short lengths make repeats, wraps and ties common.
      const n = [8, 25, 60, 300, 2000][c % 5]
      let host = dna(n, c % 3 === 0 ? 'AC' : 'ACGT')
      if (c % 7 === 0) host = host.slice(0, n >> 1) + 'NNNN' + host.slice((n >> 1) + 4)
      if (c % 4 === 0) host = host.toLowerCase()
      const circular = c % 2 === 0
      const ix = prepareHost(host, circular, 60, { minIndexedLength: 0 })
      for (let k = 0; k < 60; k++) {
        const L = 8 + ((r() * 30) | 0)
        let seq: string
        if (k % 4 === 0) seq = dna(L)
        else {
          const hu = host.toUpperCase() + (circular ? host.toUpperCase() : '')
          const at = (r() * Math.max(1, hu.length - L)) | 0
          seq = hu.slice(at, at + L).replace(/N/g, 'A')
          if (k % 3 === 0) seq = dna(6) + seq // a 5' tail absent from the template
          if (k % 5 === 0) seq = revComp(seq)
          if (k % 6 === 0 && seq.length > 3) seq = seq.slice(0, 2) + (seq[2] === 'A' ? 'C' : 'A') + seq.slice(3)
        }
        const o = { name: `o${k}`, sequence: seq }
        for (const opts of [
          { mode: 'full' as const },
          { mode: 'anchored3' as const },
          { mode: 'anchored3' as const, minAnchor: 12 },
          { mode: 'anchored3' as const, minAnchor: 8, minOligoLen: 8 },
          { mode: 'full' as const, minOligoLen: 5 },
        ]) {
          const want = matchOligoReference(host, circular, o, opts)
          const got = matchOligoIn(ix, o, opts)
          expect(got, `host#${c} n=${n} circ=${circular} ${seq} ${JSON.stringify(opts)}`).toEqual(want)
          compared++
          if (want.length) withHits++
        }
      }
    }
    // The comparison must have exercised hits, not agreed on 120 000 empty lists.
    expect(compared).toBe(400 * 60 * 5)
    expect(withHits).toBeGreaterThan(compared / 3)
  })

  it('matchOligos over one prepared construct gives the per-oligo answers', { timeout: 60000 }, () => {
    const r = rng(7)
    const host = Array.from({ length: 30000 }, () => 'ACGT'[(r() * 4) | 0]).join('')
    const oligos = Array.from({ length: 200 }, (_, i) => ({ name: `p${i}`, sequence: host.slice(i * 20, i * 20 + 18 + (i % 9)) }))
    for (const mode of ['full', 'anchored3'] as const) {
      const got = matchOligos(host, true, oligos, { mode }).hits
      const want = oligos.flatMap((o) => matchOligoReference(host, true, o, { mode }))
      expect(got).toEqual(want)
    }
  })
})
