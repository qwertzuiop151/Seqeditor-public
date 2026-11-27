// Issue #78 — the random generator's guarantees are the product, so each one is pinned here:
// reproducibility, exact GC, motif absence on BOTH strands, and an honest report when a request
// cannot be met.
import { describe, it, expect } from 'vitest'
import {
  repeatLimitCanBeMet,
  REPAIR_MAX_SCANNED_BASES,
  REPAIR_STALL_SWAPS,
  DEFAULT_RANDOM_OPTIONS,
  generateRandomSequence,
  gcPercentOf,
  toFasta,
  type RandomSequenceOptions,
} from './randomSequence'
import { revComp } from '../../util/dna'
import type { AvoidMotif } from '../codon/avoidMotifs'

const site = (motif: string, label = motif): AvoidMotif => ({ motif, label, fromEnzyme: true })
const opts = (over: Partial<RandomSequenceOptions> = {}): RandomSequenceOptions => ({
  ...DEFAULT_RANDOM_OPTIONS,
  seed: 12345,
  ...over,
})

describe('generateRandomSequence', () => {
  it('is reproducible: the same seed gives the identical sequence', () => {
    const a = generateRandomSequence(opts({ length: 400 }))
    const b = generateRandomSequence(opts({ length: 400 }))
    expect(a.sequence).toBe(b.sequence)
    expect(a.sequence).toHaveLength(400)
  })

  it('a different seed gives a different sequence', () => {
    const a = generateRandomSequence(opts({ length: 400, seed: 1 }))
    const b = generateRandomSequence(opts({ length: 400, seed: 2 }))
    expect(a.sequence).not.toBe(b.sequence)
  })

  it('realises the requested GC content exactly (to within one base of rounding)', () => {
    for (const gc of [20, 35, 50, 65, 80]) {
      const r = generateRandomSequence(opts({ length: 1000, gcPercent: gc }))
      expect(Math.abs(r.gcPercent - gc)).toBeLessThanOrEqual(0.1)
    }
  })

  it('keeps the requested GC EXACTLY even when repairs were needed', () => {
    // BsaI + EcoRI + a homopolymer cap force many swaps; a swap cannot change the composition.
    const r = generateRandomSequence(
      opts({ length: 2000, gcPercent: 62, avoid: [site('GGTCTC', 'BsaI'), site('GAATTC', 'EcoRI')], maxHomopolymer: 5 }),
    )
    expect(r.swaps).toBeGreaterThan(0)
    expect(Math.abs(r.gcPercent - 62)).toBeLessThanOrEqual(0.05)
  })

  it('contains no avoided site, on EITHER strand', () => {
    const motifs = ['GGTCTC', 'GAATTC', 'GGATCC']
    const r = generateRandomSequence(opts({ length: 3000, avoid: motifs.map((m) => site(m)) }))
    expect(r.unresolved).toEqual([])
    for (const m of motifs) {
      expect(r.sequence).not.toContain(m)
      expect(r.sequence).not.toContain(revComp(m)) // the non-palindromic one matters here
    }
  })

  it('honours a degenerate (IUPAC) motif', () => {
    // CCWGG (dcm) — W = A or T, so both CCAGG and CCTGG must be gone, and their complements.
    const r = generateRandomSequence(opts({ length: 2000, avoid: [site('CCWGG', 'dcm')] }))
    expect(r.unresolved).toEqual([])
    for (const m of ['CCAGG', 'CCTGG', 'CCTGG', 'CCAGG']) expect(r.sequence).not.toContain(m)
  })

  it('respects the homopolymer cap', () => {
    const r = generateRandomSequence(opts({ length: 4000, maxHomopolymer: 4 }))
    expect(r.unresolved).toEqual([])
    expect(/A{5,}|C{5,}|G{5,}|T{5,}/.test(r.sequence)).toBe(false)
  })

  it('removes direct repeats when asked', () => {
    const r = generateRandomSequence(opts({ length: 3000, minRepeat: 12 }))
    expect(r.unresolved.filter((v) => v.kind === 'repeat')).toEqual([])
  })

  it('REPORTS what it could not remove instead of returning a quiet lie', () => {
    // Impossible by construction: a 10-mer cannot avoid every 2-mer of an A/T-only composition.
    const r = generateRandomSequence(
      opts({ length: 10, gcPercent: 0, avoid: [site('AT'), site('TA'), site('AA'), site('TT')], maxHomopolymer: 0 }),
    )
    expect(r.unresolved.length).toBeGreaterThan(0)
    expect(r.gaveUp).toBe(true)
  })

  it('does not spin forever when no swap can help', () => {
    // 100% GC with a cap of 1 is unsatisfiable for a long run of only G and C.
    const r = generateRandomSequence(opts({ length: 200, gcPercent: 100, maxHomopolymer: 1 }))
    expect(r.sequence).toHaveLength(200)
    expect(/[AT]/.test(r.sequence)).toBe(false)
  })

  it('handles the degenerate edges', () => {
    expect(generateRandomSequence(opts({ length: 0 })).sequence).toBe('')
    expect(generateRandomSequence(opts({ length: 1 })).sequence).toHaveLength(1)
  })

  it('gcPercentOf agrees with the produced sequence', () => {
    const r = generateRandomSequence(opts({ length: 777, gcPercent: 41 }))
    expect(gcPercentOf(r.sequence)).toBeCloseTo(r.gcPercent, 10)
  })
})

describe('toFasta', () => {
  it('wraps at 60 and keeps every base', () => {
    const seq = generateRandomSequence(opts({ length: 130 })).sequence
    const fasta = toFasta('random_500bp', seq)
    const lines = fasta.trim().split('\n')
    expect(lines[0]).toBe('>random_500bp')
    expect(lines[1]).toHaveLength(60)
    expect(lines.slice(1).join('')).toBe(seq)
  })
})

describe('a repeat limit that cannot be met, or cannot be reached by swapping (whole-app review 22.11.2026)', () => {
  // Work is counted in scans of the sequence (each one reads every base), not in seconds.
  const scansOf = (opts: Parameters<typeof generateRandomSequence>[0]) => {
    const res = generateRandomSequence(opts)
    return { res, scans: res.swaps + 1 }
  }
  const base = { ...DEFAULT_RANDOM_OPTIONS, seed: 7, maxHomopolymer: 0 }

  it('more stretches than there are different ones: the limit cannot be met', () => {
    expect(repeatLimitCanBeMet(5000, 1)).toBe(false) // 5,000 single bases, 4 different ones
    expect(repeatLimitCanBeMet(5000, 6)).toBe(false) // 4,995 six-mers, 4,096 different ones
    expect(repeatLimitCanBeMet(4000, 6)).toBe(true)
    expect(repeatLimitCanBeMet(5000, 12)).toBe(true)
    expect(repeatLimitCanBeMet(5000, 0)).toBe(true) // no limit
    expect(repeatLimitCanBeMet(4, 1)).toBe(true)
  })

  it('the first digit of "12" (min. repeat 1) at 5,000 bases makes no repair attempt, and says the limit is not met', () => {
    const { res } = scansOf({ ...base, length: 5000, minRepeat: 1 })
    expect(res.swaps).toBe(0) // was 20,000 swaps, each with a scan of the whole sequence
    expect(res.gaveUp).toBe(true)
    expect(res.unresolved.length).toBeGreaterThan(0)
    expect(res.sequence).toHaveLength(5000)
    expect(res.gcPercent).toBe(50)
  })

  it('a limit that cannot be met does not stop the repair of what can be: sites are still kept out', () => {
    const avoid = [{ id: 'EcoRI', label: 'EcoRI', motif: 'GAATTC' }] as unknown as AvoidMotif[]
    const res = generateRandomSequence({ ...base, length: 5000, minRepeat: 1, avoid })
    expect(res.sequence.includes('GAATTC')).toBe(false)
    expect(res.swaps).toBeLessThan(200)
  })

  it('a limit that could be met in principle but not by swapping ends when the repair stops getting anywhere', () => {
    // no repeated 6-mer in 4,000 bases: 3,995 of the 4,096 six-mers, each at most once
    const { res, scans } = scansOf({ ...base, length: 4000, minRepeat: 6 })
    expect(res.gaveUp).toBe(true)
    expect(scans * 4000).toBeLessThanOrEqual(REPAIR_MAX_SCANNED_BASES)
    expect(scans).toBeLessThan(4000) // was 16,000 scans
  })

  it('the repair stops at the bound on scanned bases at the largest length too', () => {
    const { scans } = scansOf({ ...base, length: 50_000, minRepeat: 8 }) // 49,993 eight-mers of 65,536: possible, hopeless
    expect(scans * 50_000).toBeLessThanOrEqual(REPAIR_MAX_SCANNED_BASES + 50_000)
  }, 60_000)

  it('limits that can be met are met as before (control)', () => {
    const res = generateRandomSequence({ ...base, length: 5000, minRepeat: 12, maxHomopolymer: 9 })
    expect(res.unresolved).toEqual([])
    expect(res.gaveUp).toBe(false)
    expect(REPAIR_STALL_SWAPS).toBe(200)
  })
})
