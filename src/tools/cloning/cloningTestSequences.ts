// Deterministic test sequences: random DNA for the cloning planners that avoids chosen recognition sites, a helper that plants one, the seeded streams of bases the PCR, codon and
// silent tests draw their templates from, a part made of such bases, and a reverse complement of its own for the expected values of a test. Not used by the app.
import { revComp } from '../../util/dna'
import { mulberry32 } from '../codon/rng'
import type { CloningPart } from './cloningTypes'

export function randomDna(len: number, seed: number, avoid: string[] = [], gcBias = 0.5): string {
  let x = (seed * 2654435761 + 12345) >>> 0
  const next = () => {
    x = (Math.imul(x, 1103515245) + 12345) & 0x7fffffff
    return (x >> 8) / 0x7fffff
  }
  let s = ''
  for (let i = 0; i < len; i++) {
    const r = next()
    const gc = r < gcBias
    const b = next() < 0.5
    s += gc ? (b ? 'G' : 'C') : b ? 'A' : 'T'
  }
  const bad = avoid.flatMap((a) => [a.toUpperCase(), revComp(a.toUpperCase())])
  // break any occurrence of an avoided site by changing one base
  for (let pass = 0; pass < 50; pass++) {
    let hit = false
    for (const b of bad) {
      const i = s.indexOf(b)
      if (i >= 0) {
        hit = true
        const mid = i + Math.floor(b.length / 2)
        s = s.slice(0, mid) + (s[mid] === 'A' ? 'C' : 'A') + s.slice(mid + 1)
      }
    }
    if (!hit) break
  }
  return s
}

/** Put `site` (forward strand) into `seq` at `at`. */
export function plant(seq: string, site: string, at: number): string {
  return seq.slice(0, at) + site.toUpperCase() + seq.slice(at + site.length)
}

const COMPLEMENT: Record<string, string> = { A: 'T', C: 'G', G: 'C', T: 'A' }

/**
 * The reverse complement of an ACGT string, from a map of its own: it does not use util/dna, so a test that takes an EXPECTED value from it does not take it from the code it tests
 * (a letter that is no base becomes N).
 */
export const rc = (s: string): string => [...s].reverse().map((c) => COMPLEMENT[c] ?? 'N').join('')

/** `n` bases, one draw of `rnd` for each ('ACGT'[floor(draw * 4)]): for a test that holds a generator of its own and takes other draws from it in between. */
export const basesFrom = (n: number, rnd: () => number): string => Array.from({ length: n }, () => 'ACGT'[Math.floor(rnd() * 4)]).join('')

/**
 * `len` random bases of the mulberry32 stream (tools/codon/rng.ts) that `seed` names; the HIGH bits of each draw pick the base. The same seed gives the same bases in every test that calls this.
 * mulberry32 has no short period, so a long construct has no repeats of its own (an LCG's low bits repeat after 2^18 bases or less).
 */
export const dna = (len: number, seed: number): string => basesFrom(len, mulberry32(seed))

/**
 * `len` bases of the same draws as `dna`, with the LOW two bits of each 32-bit draw picking the base: ANOTHER sequence for the same seed. The window tests of the PCR folder were written against this stream,
 * and a test keeps the one it was written against, because another stream is another construct (a primer that binds a second time, a site that appears by chance).
 */
export function dnaFromLowBits(len: number, seed: number): string {
  const draw = mulberry32(seed)
  let bases = ''
  for (let i = 0; i < len; i++) bases += 'ACGT'[(draw() * 4294967296) % 4] // a draw is k / 2^32 for a 32-bit integer k, so this is k exactly
  return bases
}

export const SITES = { BsaI: 'GGTCTC', BsmBI: 'CGTCTC', BbsI: 'GAAGAC', SapI: 'GCTCTTC', AarI: 'CACCTGC' }
export const ALL_SITES = Object.values(SITES)

/** A part named `name` (its id as well) of `len` random bases that hold no recognition site of ALL_SITES, from the stream `seed` names; `gc` is the share of G and C. */
export const part = (name: string, len: number, seed: number, gc = 0.5): CloningPart => ({ id: name, name, sequence: randomDna(len, seed, ALL_SITES, gc) })

/** `part` for a test whose parts all have one length: `partsOfLength(600)('A', 1)` is `part('A', 600, 1)`. */
export const partsOfLength = (len: number) => (name: string, seed: number): CloningPart => part(name, len, seed)
