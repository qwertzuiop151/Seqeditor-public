// Deterministic test sequences for the cloning planners: random DNA that avoids chosen recognition sites, and a helper
// that plants one. Not used by the app.
import { revComp } from '../../util/dna'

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

export const SITES = { BsaI: 'GGTCTC', BsmBI: 'CGTCTC', BbsI: 'GAAGAC', SapI: 'GCTCTTC', AarI: 'CACCTGC' }
export const ALL_SITES = Object.values(SITES)
