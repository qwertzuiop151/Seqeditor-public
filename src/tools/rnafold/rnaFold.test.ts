// The RNA folding cores against ViennaRNA itself. The fixture rnaFoldOracle.fixture.json is written by dev/rnafold/viennarna-rnafold-oracle-fixture.py
// from the Python `RNA` module (no app code): minimum free energy and structure, ensemble free energy, base-pair probabilities, centroid,
// MEA, diversity, positional entropy and the probability of the MFE structure, for random sequences and designed constructs, both parameter
// sets, with and without --noLP. The big run of the same comparison (1000 sequences per set, lengths 10 to 400) is
// dev/rnafold/rnafold-against-viennarna-gate.mjs.
import { describe, expect, it } from 'vitest'
import oracle from './rnaFoldOracle.fixture.json'
import { analyzeRnaFolding } from './rnaFoldAnalysis'
import { foldMinimumFreeEnergy } from './foldMinimumFreeEnergy'
import { evaluateStructure } from './foldEvaluateStructure'
import { dotBracketToPairTable, pairsOf } from './foldInput'
import { windowMfe } from '../structure/windowFold'

interface Case {
  molecule: 'rna' | 'dna'
  noLP: boolean
  seq: string
  mfe: { dcal: number; structure: string }
  ensemble: number
  pairs: [number, number, number][]
  centroid: { structure: string; dcal: number; distance: number }
  mea: { structure: string; score: number }
  diversity: number
  entropy: number[]
  mfeProbability: number
}
const fixture = oracle as unknown as { pMin: number; cases: Case[] }

describe('against ViennaRNA (fixture written by the Python RNA module)', () => {
  it('has enough cases of every kind', () => {
    expect(fixture.cases.length).toBeGreaterThanOrEqual(100)
    for (const molecule of ['rna', 'dna'] as const) for (const noLP of [false, true]) expect(fixture.cases.filter((c) => c.molecule === molecule && c.noLP === noLP).length).toBeGreaterThanOrEqual(25)
  })

  it('every number of every case agrees', () => {
    const worst = { mfe: 0, structureEnergy: 0, ensemble: 0, pairProbability: 0, entropy: 0, diversity: 0, mfeProbability: 0, meaScore: 0 }
    const problems: string[] = []
    for (const c of fixture.cases) {
      const tag = `${c.molecule} ${c.noLP ? 'noLP' : 'LP'} ${c.seq.slice(0, 20)}(${c.seq.length})`
      const a = analyzeRnaFolding(c.seq, { molecule: c.molecule, noLonelyPairs: c.noLP })
      // minimum free energy: equal energy; the structure may differ between equally good ones, then its own energy must be the MFE
      if (Math.round(a.mfe.energy * 100) !== c.mfe.dcal) problems.push(`${tag}: MFE ${a.mfe.energy} vs ${c.mfe.dcal / 100}`)
      if (a.mfe.dotBracket !== c.mfe.structure) {
        const own = evaluateStructure(c.seq, a.mfe.dotBracket, { molecule: c.molecule }).energyDcal
        if (own !== c.mfe.dcal) problems.push(`${tag}: another MFE structure with its own energy ${own}`)
      }
      // ensemble
      worst.ensemble = Math.max(worst.ensemble, Math.abs(a.ensemble.energy - c.ensemble))
      const got = new Map<number, number>()
      for (let k = 0; k < a.pairs.p.length; k++) got.set(a.pairs.i[k] * 1e5 + a.pairs.j[k], a.pairs.p[k])
      const listed = new Set<number>()
      for (const [i, j, p] of c.pairs) {
        listed.add(i * 1e5 + j)
        worst.pairProbability = Math.max(worst.pairProbability, Math.abs((got.get(i * 1e5 + j) ?? 0) - p))
      }
      // pairs the app lists that the fixture does not carry (below its listing threshold) must be small
      for (const [key, p] of got) if (!listed.has(key)) worst.pairProbability = Math.max(worst.pairProbability, p - fixture.pMin > 0 ? p - fixture.pMin : 0)
      worst.diversity = Math.max(worst.diversity, Math.abs(a.ensemble.diversity - c.diversity))
      worst.mfeProbability = Math.max(worst.mfeProbability, Math.abs(a.ensemble.mfeFrequency - c.mfeProbability))
      for (let k = 0; k < c.entropy.length; k++) worst.entropy = Math.max(worst.entropy, Math.abs(a.entropy[k] - c.entropy[k]))
      // centroid and MEA
      if (a.centroid.dotBracket !== c.centroid.structure) problems.push(`${tag}: centroid differs`)
      if (Math.round(a.centroid.energy * 100) !== c.centroid.dcal) problems.push(`${tag}: centroid energy ${a.centroid.energy} vs ${c.centroid.dcal / 100}`)
      worst.meaScore = Math.max(worst.meaScore, Math.abs(a.mea.score - c.mea.score))
    }
    // tolerances: 0.01 kcal/mol for energies (they are integers of 0.01 here), 1e-3 for the ensemble energy, 1e-4 for probabilities
    expect(problems).toEqual([])
    expect(worst.ensemble).toBeLessThan(1e-3)
    expect(worst.pairProbability).toBeLessThan(1e-4)
    expect(worst.entropy).toBeLessThan(1e-3)
    expect(worst.diversity).toBeLessThan(1e-3)
    expect(worst.mfeProbability).toBeLessThan(1e-4)
    expect(worst.meaScore).toBeLessThan(1e-3)
  })
})

describe('consistency inside the cores', () => {
  it('the MFE of the whole sequence equals the window profile of windowFold.ts with one window of that length', () => {
    for (const c of fixture.cases.filter((x) => !x.noLP).slice(0, 30)) {
      const w = Math.round(windowMfe(c.seq, c.seq.length, { molecule: c.molecule }).energies[0] * 100)
      expect(foldMinimumFreeEnergy(c.seq, { molecule: c.molecule }).energyDcal).toBe(w)
    }
  })

  it('the energy of the traced structure is the MFE (evaluated with the loop energies, not the matrices)', () => {
    for (const c of fixture.cases.slice(0, 40)) {
      const r = foldMinimumFreeEnergy(c.seq, { molecule: c.molecule, noLonelyPairs: c.noLP })
      expect(evaluateStructure(c.seq, r.partner, { molecule: c.molecule }).energyDcal).toBe(r.energyDcal)
    }
  })

  it('--noLP: no helix of the MFE structure is a single pair', () => {
    for (const c of fixture.cases.filter((x) => x.noLP)) {
      const partner = foldMinimumFreeEnergy(c.seq, { molecule: c.molecule, noLonelyPairs: true }).partner
      for (const [i, j] of pairsOf(partner)) {
        const stacked = partner[i + 1] === j - 1 || (i > 0 && partner[i - 1] === j + 1)
        expect(stacked).toBe(true)
      }
    }
  })

  it('T and U are the same base in RNA, lower case is accepted, and N cannot pair', () => {
    const u = 'GGGGAAAACCCCUUUUGGGGAAAACCCC'
    const t = u.replace(/U/g, 'T').toLowerCase()
    expect(foldMinimumFreeEnergy(t, { molecule: 'rna' }).dotBracket).toBe(foldMinimumFreeEnergy(u, { molecule: 'rna' }).dotBracket)
    expect(foldMinimumFreeEnergy('N'.repeat(40)).energyDcal).toBe(0)
    expect(analyzeRnaFolding('N'.repeat(40)).ensemble.energy).toBeCloseTo(0, 6)
  })

  it('a sequence too short to pair has no structure, and the empty sequence is handled', () => {
    expect(foldMinimumFreeEnergy('GCGC').dotBracket).toBe('....')
    expect(analyzeRnaFolding('GCGC').pairs.p.length).toBe(0)
    expect(foldMinimumFreeEnergy('').dotBracket).toBe('')
  })

  it('a long hairpin loop (more than 30 bases) takes the logarithmic extension without truncation in the partition function', () => {
    const c = fixture.cases.find((x) => x.molecule === 'rna' && !x.noLP && x.seq.includes('A'.repeat(40)))
    expect(c).toBeDefined()
    expect(Math.abs(analyzeRnaFolding((c as Case).seq).ensemble.energy - (c as Case).ensemble)).toBeLessThan(1e-3)
  })

  it('pair probabilities of each base add up to at most one and unpaired + paired is one', () => {
    const c = fixture.cases[40]
    const a = analyzeRnaFolding(c.seq, { molecule: c.molecule, noLonelyPairs: c.noLP, minPairProbability: 0 })
    const paired = new Float64Array(a.length)
    for (let k = 0; k < a.pairs.p.length; k++) {
      paired[a.pairs.i[k]] += a.pairs.p[k]
      paired[a.pairs.j[k]] += a.pairs.p[k]
    }
    for (let i = 0; i < a.length; i++) {
      expect(paired[i]).toBeLessThanOrEqual(1 + 1e-9)
      expect(paired[i] + a.unpaired[i]).toBeCloseTo(1, 9)
    }
  })

  it('the structure parser round-trips and refuses unbalanced input', () => {
    expect(Array.from(dotBracketToPairTable('((..))'))).toEqual([5, 4, -1, -1, 1, 0])
    expect(() => dotBracketToPairTable('(()')).toThrow()
    expect(() => dotBracketToPairTable('())')).toThrow()
  })
})
