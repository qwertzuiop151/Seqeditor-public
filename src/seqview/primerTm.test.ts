// issue #62 — nearest-neighbor Tm. We verify structural invariants that pin the physics (a wrong
// parameter or formula breaks them) plus a plausibility range against a known-good tool region,
// rather than a single magic number: (1) Tm is strand-symmetric (equal for a sequence and its
// reverse complement); (2) more G+C ⇒ higher Tm; (3) longer ⇒ higher Tm; (4) a standard 20-mer
// lands in the biologically sensible 45–70 °C window; (5) salt raises Tm.
import { describe, it, expect } from 'vitest'
import { primerTm } from './primerTm'

const RC = (s: string) => s.split('').reverse().map((b) => ({ A: 'T', T: 'A', G: 'C', C: 'G' }[b])).join('')

describe('primerTm — nearest-neighbor', () => {
  it('is strand-symmetric (Tm of a sequence equals Tm of its reverse complement)', () => {
    const s = 'ACGTGGATCCATGCATTAGC'
    expect(primerTm(s)!).toBeCloseTo(primerTm(RC(s))!, 6)
  })

  it('rises with G+C content', () => {
    const lowGC = primerTm('ATATATATATATATATATAT')!
    const midGC = primerTm('ACGTACGTACGTACGTACGT')!
    const highGC = primerTm('GCGCGCGCGCGCGCGCGCGC')!
    expect(lowGC).toBeLessThan(midGC)
    expect(midGC).toBeLessThan(highGC)
  })

  it('rises with length', () => {
    expect(primerTm('ACGTACGTAC')!).toBeLessThan(primerTm('ACGTACGTACGTACGTACGT')!)
  })

  it('a standard 20-mer lands in a sensible primer range', () => {
    const tm = primerTm('GTAAAACGACGGCCAGTGCC')! // M13-ish primer
    expect(tm).toBeGreaterThan(45)
    expect(tm).toBeLessThan(70)
  })

  it('higher salt raises Tm', () => {
    const s = 'ACGTGGATCCATGCATTAGC'
    expect(primerTm(s, { sodium: 0.1 })!).toBeGreaterThan(primerTm(s, { sodium: 0.02 })!)
  })

  it('returns null for a too-short or empty sequence', () => {
    expect(primerTm('')).toBeNull()
    expect(primerTm('A')).toBeNull()
  })

  it('ignores non-ACGT noise / RNA', () => {
    expect(primerTm('acgu acgu acgu acgu')!).toBeCloseTo(primerTm('ACGTACGTACGTACGT')!, 6)
  })
})
