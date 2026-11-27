// Tests for the 'top_cai' strategy (near-best shortlist + sampling) and the direct-repeat readout
// it exists for. The claim being pinned is the MECHANISM: max_cai spells one amino acid exactly one
// way, so a repeated dipeptide is an identical direct repeat by construction; top_cai must break
// that WITHOUT dropping to codons the table calls poor.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { makeUsageTable, weights, cai } from './usageTable'
import { builtinTable } from './codonTables'
import { runStrategy, shortlist, DEFAULT_TOP_CAI, maxCai } from './strategies'
import { splitCodons, CODON_TO_AA } from './geneticCode'
import { repeatStats } from './analysis'
import { optimizeSequence } from './pipeline'
import { defaultConstraintSet } from './constraints'

const LEU = { CTG: 100, CTT: 50, CTC: 40, CTA: 25, TTA: 10, TTG: 5 }

describe('shortlist', () => {
  const t = makeUsageTable(LEU, 11)
  const w = weights(t)
  const syns = Object.keys(LEU)

  it('keeps only synonyms at or above w_min, best first', () => {
    // w: CTG 1.0, CTT 0.5, CTC 0.4, CTA 0.25, TTA 0.1, TTG 0.05
    expect(shortlist(syns, w, 0.5, null)).toEqual(['CTG', 'CTT'])
    expect(shortlist(syns, w, 0.3, null)).toEqual(['CTG', 'CTT', 'CTC'])
  })

  it('never returns an empty shortlist — the best codon survives any threshold', () => {
    expect(shortlist(syns, w, 2.0, null)).toEqual(['CTG'])
  })

  it('top_n caps the shortlist after the threshold', () => {
    expect(shortlist(syns, w, 0.0, 2)).toEqual(['CTG', 'CTT'])
  })

  it('order does not depend on the order the synonyms arrive in', () => {
    const reversed = [...syns].reverse()
    expect(shortlist(reversed, w, 0.2, null)).toEqual(shortlist(syns, w, 0.2, null))
  })
})

describe('top_cai strategy', () => {
  const t = builtinTable('chloroplast')
  // Every residue repeated, so a one-codon-per-amino-acid strategy must produce direct repeats.
  const protein = 'MLLLLSSSSKKKKEEEEAAAALLLLGGGGVVVVRRRRTTTT'

  it('is reproducible from its seed, and a different seed gives a different sequence', () => {
    const a = runStrategy('top_cai', protein, t, 7, DEFAULT_TOP_CAI)
    const b = runStrategy('top_cai', protein, t, 7, DEFAULT_TOP_CAI)
    const c = runStrategy('top_cai', protein, t, 8, DEFAULT_TOP_CAI)
    expect(a.dna).toBe(b.dna)
    expect(a.usedSeed).toBe(7)
    expect(c.dna).not.toBe(a.dna)
  })

  it('never uses a codon below w_min unless it is the best one for that residue', () => {
    const w = weights(t)
    const wMin = 0.5
    const { dna } = runStrategy('top_cai', protein, t, 42, { ...DEFAULT_TOP_CAI, wMin })
    for (const codon of splitCodons(dna).codons) {
      const best = shortlist(
        Object.keys(CODON_TO_AA).filter((c) => CODON_TO_AA[c] === CODON_TO_AA[codon]),
        w, 0, 1,
      )[0]
      expect(w[codon] >= wMin || codon === best).toBe(true)
    }
  })

  it('breaks the one-codon-per-amino-acid monotony that max_cai has by construction', () => {
    const spellings = (dna: string) => {
      const byAa = new Map<string, Set<string>>()
      for (const codon of splitCodons(dna).codons) {
        const aa = CODON_TO_AA[codon]
        if (!byAa.has(aa)) byAa.set(aa, new Set())
        byAa.get(aa)!.add(codon)
      }
      return byAa
    }
    const mx = spellings(maxCai(protein, t).dna)
    mx.forEach((codons) => expect(codons.size).toBe(1)) // this is what makes repeats inevitable

    const tc = spellings(runStrategy('top_cai', protein, t, 3, DEFAULT_TOP_CAI).dna)
    const varied = [...tc.values()].filter((codons) => codons.size > 1).length
    expect(varied).toBeGreaterThan(0)
  })

  it('stays close to max_cai on CAI, and well above frequency-matched sampling', () => {
    const caiOf = (dna: string) => cai(t, dna) ?? 0
    const mx = caiOf(maxCai(protein, t).dna)
    const tc = caiOf(runStrategy('top_cai', protein, t, 5, DEFAULT_TOP_CAI).dna)
    const fm = caiOf(runStrategy('frequency_matched', protein, t, 5).dna)
    expect(tc).toBeLessThanOrEqual(mx)
    expect(tc).toBeGreaterThan(0.8 * mx)
    expect(tc).toBeGreaterThan(fm)
  })

  it('reports how much choice it actually had (1.0 means none was ever made)', () => {
    expect(maxCai(protein, t).meanChoices).toBe(1)
    expect(runStrategy('top_cai', protein, t, 1, DEFAULT_TOP_CAI).meanChoices).toBeGreaterThan(1)
  })

  it('through the pipeline, the output still re-encodes the same protein', () => {
    const res = optimizeSequence({
      sequence: protein, isProtein: true, table: t, strategy: 'top_cai', seed: 11,
      constraints: defaultConstraintSet('chloroplast'), context: 'chloroplast',
    })
    expect(res.outputProtein).toBe(protein)
    expect(res.usedSeed).toBe(11)
  })
})

describe('repeatStats', () => {
  it('finds the longest stretch that occurs twice', () => {
    expect(repeatStats('ACGTACGTTT', 4).longest).toBe(4) // ACGT twice
    expect(repeatStats('AAAA', 2).longest).toBe(3) // AAA at 0 and 1 — overlapping counts
    expect(repeatStats('ACGT', 4).longest).toBe(0)
  })
  it('counts the distinct repeated units, not their occurrences', () => {
    expect(repeatStats('ACGTGGCCACGT', 4).repeatedUnits).toBe(1) // ACGT twice = ONE repeated unit
    expect(repeatStats('ACGT', 4).repeatedUnits).toBe(0)
    // A TANDEM repeat is not one unit: the sliding windows across the junction repeat too, so
    // ACGT ×3 reports 4 (ACGT, CGTA, GTAC, TACG). The number counts repeated STRETCHES, and in a
    // tandem there genuinely are four of them.
    expect(repeatStats('ACGTACGTACGT', 4).repeatedUnits).toBe(4)
  })
  it('sees the identical direct repeats a one-codon-per-amino-acid output produces', () => {
    const t = builtinTable('chloroplast')
    // 'VK' repeated: max_cai spells it the same way every time, so the 6 bp string recurs.
    const dna = maxCai('VKVKVKVKVK', t).dna
    expect(repeatStats(dna, 6).repeatedUnits).toBeGreaterThan(0)
  })
})

// AND THE WINDOW OPENS ON IT (2026-08-28). The strategy existed since 2026-08-17 while the window
// still defaulted to max_cai — i.e. the repeat-manufacturing spelling was what anyone got who did
// not know to change it. Source guard: the choice lives in a component whose module graph reaches
// the OVE store and ove.css, which this environment cannot import.
describe('the codon window defaults to top_cai', () => {
  it('the default strategy is top_cai, not max_cai', () => {
    const view = readFileSync(resolve(__dirname, 'CodonView.tsx'), 'utf8')
    expect(view).toMatch(/useState<StrategyName>\('top_cai'\)/)
  })
})
