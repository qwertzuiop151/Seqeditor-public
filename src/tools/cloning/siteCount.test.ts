// siteCount answers from a k-mer table on long templates (performance review 04.11.2026) and by scanning on short ones.
// Both routes must give the same count: every occurrence on either strand, overlaps included, palindromes twice, capped.
import { describe, expect, it } from 'vitest'
import { siteCount, setKmerTableFrom, KMER_TABLE_FROM } from './pcrSim'

function rnd(seed: number) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32) }

describe('siteCount: k-mer table and scan agree', () => {
  it('on random templates with repeats, both topologies, several k and limits', () => {
    const r = rnd(7)
    const keep = KMER_TABLE_FROM
    try {
      for (let t = 0; t < 40; t++) {
        const len = 300 + Math.floor(r() * 3000)
        let seq = ''
        for (let i = 0; i < len; i++) seq += 'ACGT'[Math.floor(r() * (t % 3 === 0 ? 2 : 4))] // some low-complexity templates
        if (t % 4 === 0) seq = seq + seq.slice(0, 200) + seq.slice(50, 400) // repeats
        const template = t % 2 ? seq.toLowerCase() : seq
        for (let q = 0; q < 25; q++) {
          const at = Math.floor(r() * (seq.length - 30))
          const primer = q % 5 === 0 ? 'ACGTACGTACGT' : seq.slice(at, at + 18 + (q % 7))
          for (const circular of [true, false]) for (const k of [8, 12, 30]) for (const limit of [2, Infinity]) {
            setKmerTableFrom(Number.POSITIVE_INFINITY)
            const scan = siteCount(template, circular, primer, k, limit)
            setKmerTableFrom(0)
            const table = siteCount(template, circular, primer, k, limit)
            expect(table, `t${t} q${q} ${circular} k${k} lim${limit}`).toBe(scan)
          }
        }
      }
    } finally { setKmerTableFrom(keep) }
  })
})
