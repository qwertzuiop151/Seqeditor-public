// Codon engine tests (parity-style, mirroring the codon-optimizer test suite).
import { describe, it, expect } from 'vitest'
import { translate, translateCodon, synonymousCodons } from './geneticCode'
import { makeUsageTable, weights, cai } from './usageTable'
import { maxCai } from './strategies'
import { builtinTable } from './codonTables'
import { optimizeSequence } from './pipeline'
import { defaultConstraintSet, invertedRepeatConstraint, localGcConstraint } from './constraints'

describe('geneticCode', () => {
  it('translates standard codons', () => {
    expect(translateCodon('ATG')).toBe('M')
    expect(translateCodon('TAA')).toBe('*')
    expect(translate('ATGGCTTAA')).toBe('MA*')
  })
  it('Leucine has 6 synonymous codons', () => {
    expect(synonymousCodons('L').length).toBe(6)
  })
  it('ATA is Isoleucine (standard table 1/11), NOT Met — regression for the IIMM->IIIM bug', () => {
    expect(translateCodon('ATA')).toBe('I')
    expect(synonymousCodons('M')).toEqual(['ATG']) // Met has exactly one codon
    expect(synonymousCodons('I')).toContain('ATA') // Ile must be able to use ATA
  })
})

describe('usageTable weights + CAI', () => {
  it('best synonym gets weight 1, others f/fmax, zero → floor', () => {
    const t = makeUsageTable({ CTG: 100, CTT: 50, CTC: 0, CTA: 25, TTA: 10, TTG: 5 }, 11)
    const w = weights(t)
    expect(w.CTG).toBe(1)
    expect(w.CTT).toBe(0.5)
    expect(w.CTC).toBe(0.01)
  })
  it('a Max-CAI sequence scores high CAI against its own table', () => {
    const t = builtinTable('chloroplast')
    const c = cai(t, maxCai('MAAAKLDE', t).dna)
    expect(c).not.toBeNull()
    expect(c!).toBeGreaterThan(0.9)
  })
})

describe('builtin tables', () => {
  it('tobacco chloroplast + mito load with 64 codon counts', () => {
    for (const ctx of ['chloroplast', 'plant_mitochondrion'] as const) {
      const t = builtinTable(ctx)
      expect(Object.keys(t.counts).length).toBe(64)
      expect(Object.values(t.counts).reduce((a, b) => a + b, 0)).toBeGreaterThan(1000)
    }
  })
})

describe('pipeline', () => {
  it('optimized DNA re-encodes the same protein and does not lower CAI', () => {
    const t = builtinTable('chloroplast')
    const cds = 'ATG' + 'CTC'.repeat(10) + 'TAA' // M + rare Leu ×10 + stop
    const res = optimizeSequence({
      sequence: cds, isProtein: false, table: t, strategy: 'max_cai', seed: null,
      constraints: defaultConstraintSet('chloroplast'), context: 'chloroplast',
    })
    expect(res.outputProtein).toBe(res.inputProtein)
    expect(res.caiAfter ?? 0).toBeGreaterThanOrEqual(res.caiBefore ?? 0)
  })
  it('protein input yields a CDS that translates back to it', () => {
    const t = builtinTable('chloroplast')
    const res = optimizeSequence({
      sequence: 'MSKGEELFTG', isProtein: true, table: t, strategy: 'max_cai', seed: null,
      constraints: defaultConstraintSet('chloroplast'), context: 'chloroplast',
    })
    expect(res.inputProtein).toBe('MSKGEELFTG')
    expect(res.outputProtein).toBe('MSKGEELFTG')
  })
  it('#17: preserves a non-ATG start codon (GTG) at position 0 for DNA input', () => {
    const t = builtinTable('chloroplast')
    // GTG start followed by internal Val codons; internal ones may be re-encoded, the start must not be.
    const dna = 'GTG' + 'GTGGTGGTGGTG'
    const res = optimizeSequence({
      sequence: dna, isProtein: false, table: t, strategy: 'max_cai', seed: null,
      constraints: defaultConstraintSet('chloroplast'), context: 'chloroplast',
    })
    expect(res.optimizedDna.slice(0, 3)).toBe('GTG') // start preserved verbatim
    expect(res.outputProtein[0]).toBe('V') // GTG still reads as Val
  })
  it('#17: an ATG start is likewise preserved (Met has only ATG anyway)', () => {
    const t = builtinTable('chloroplast')
    const res = optimizeSequence({
      sequence: 'ATGGTGGTGGTG', isProtein: false, table: t, strategy: 'max_cai', seed: null,
      constraints: defaultConstraintSet('chloroplast'), context: 'chloroplast',
    })
    expect(res.optimizedDna.slice(0, 3)).toBe('ATG')
  })
})

describe('synthesizability constraints (GeneArt-style screen)', () => {
  const rc = (s: string) => s.split('').reverse().map((b) => ({ A: 'T', T: 'A', G: 'C', C: 'G' }[b] ?? b)).join('')

  it('inverted-repeat: detects a stem-loop (stem + its reverse-complement within the loop window)', () => {
    const stem = 'GGGGATCCAA'
    const seq = 'ATG' + stem + 'ACGTACGT' + rc(stem) + 'ACGTACGT' // stem ... 8-nt loop ... revcomp(stem)
    const v = invertedRepeatConstraint(10, 50).violations(seq)
    expect(v.length).toBeGreaterThan(0)
    expect(v[0].kind).toBe('hairpin')
  })
  it('inverted-repeat: no false positive when there is no inverted repeat', () => {
    expect(invertedRepeatConstraint(10, 50).violations('ATGGCTAAACTTGATGAAATTAAAGCTAAAGGT').length).toBe(0)
  })
  it('local GC: flags a GC-extreme window, passes a balanced one', () => {
    expect(localGcConstraint(50, 0.1, 0.8).violations('GC'.repeat(40)).length).toBeGreaterThan(0) // 100% GC
    expect(localGcConstraint(50, 0.1, 0.8).violations('ATGCATGCAT'.repeat(8)).length).toBe(0) // 50% GC
  })
  it('local GC: permissive defaults do NOT flag normal AT-rich chloroplast sequence', () => {
    // ~31% GC, the tobacco-chloroplast-optimized regime — must not trip the 0.1..0.8 guard
    const atRich = 'ATGTCTAAAGGTGAAGAATTATTCACTGGTGTTGTTCCAATTTTAGTTGAATTAGATGGTGATGTT'
    expect(localGcConstraint(50, 0.1, 0.8).violations(atRich).length).toBe(0)
  })
  it('optimizeSequence with the full default set still re-encodes the same protein', () => {
    const t = builtinTable('chloroplast')
    const prot = 'MSKGEELFTGVVPILVELDGDVNGHKFSVSGEGEGDATYGKLTLKFICTTGKLPVPWPTLVTTFGYGLQCFARYPDHMKQHDFFKSAMPEGYVQ'
    const res = optimizeSequence({
      sequence: prot, isProtein: true, table: t, strategy: 'max_cai', seed: null,
      constraints: defaultConstraintSet('chloroplast'), context: 'chloroplast',
    })
    expect(res.outputProtein).toBe(res.inputProtein)
    expect(res.outputProtein).toBe(prot)
  })
})
