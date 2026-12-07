// The folding temperature (RNAfold -T) of the RNA folding cores against ViennaRNA itself. The fixture rnaFoldTemperatureOracle.fixture.json is written
// by dev/rnafold/viennarna-rnafold-oracle-fixture.py (Python `RNA` with md.temperature = T, no app code) for 0, 10, 25, 37, 42, 60 and 100 C, both
// parameter sets, with and without --noLP: random sequences and hairpins closed by every special tetra-, tri- and hexaloop, with ViennaRNA's MFE,
// ensemble, pair probabilities of at least 1e-2, centroid, MEA and its energy, and eval_structure of the MFE structure and of sampled structures.
// The big run (15 temperatures from -10 to 110 C, lengths 10 to 400, every pair down to 1e-5) is dev/rnafold/rnafold-temperature-against-viennarna-gate.mjs.
import { describe, expect, it } from 'vitest'
import oracle from './rnaFoldTemperatureOracle.fixture.json'
import { analyzeRnaFolding } from './rnaFoldAnalysis'
import { evaluateStructure } from './foldEvaluateStructure'
import { runRnaFoldJob, type RnaFoldWorkerReply } from './rnaFoldJob'
import { MAX_FOLD_TEMPERATURE, MIN_FOLD_TEMPERATURE, boltzmannParamsFor, paramsFor } from '../structure/viennaRnaLoopEnergies'

interface Case {
  molecule: 'rna' | 'dna'
  noLP: boolean
  temperature: number
  seq: string
  mfe: { dcal: number; structure: string }
  ensemble: number
  pairs: [number, number, number][]
  centroid: { structure: string; dcal: number }
  mea: { structure: string; score: number; dcal: number }
  diversity: number
  entropy: number[]
  mfeProbability: number
  evals: [string, number][]
}
const fixture = oracle as unknown as { pMin: number; cases: Case[] }

describe('folding at a temperature against ViennaRNA (fixture written by the Python RNA module)', () => {
  it('covers every temperature, both parameter sets, with and without --noLP, and the special loops', () => {
    for (const T of [0, 10, 25, 37, 42, 60, 100]) {
      for (const molecule of ['rna', 'dna'] as const) {
        for (const noLP of [false, true]) expect(fixture.cases.filter((c) => c.temperature === T && c.molecule === molecule && c.noLP === noLP).length).toBeGreaterThanOrEqual(4)
      }
    }
    // every special tetraloop of the RNA set occurs (CUUCGG = UUCG closed by C-G)
    expect(fixture.cases.some((c) => c.molecule === 'rna' && c.seq.includes('CUUCGG'))).toBe(true)
  })

  it('every number of every case agrees', () => {
    const worst = { ensemble: 0, pairProbability: 0, entropy: 0, diversity: 0, mfeProbability: 0, meaScore: 0 }
    const problems: string[] = []
    for (const c of fixture.cases) {
      const tag = `${c.molecule} ${c.noLP ? 'noLP' : 'LP'} ${c.temperature} C ${c.seq.slice(0, 16)}(${c.seq.length})`
      const options = { molecule: c.molecule, temperature: c.temperature }
      const a = analyzeRnaFolding(c.seq, { ...options, noLonelyPairs: c.noLP })
      if (a.temperature !== c.temperature) problems.push(`${tag}: reported temperature ${a.temperature}`)
      if (Math.round(a.mfe.energy * 100) !== c.mfe.dcal) problems.push(`${tag}: MFE ${a.mfe.energy} vs ${c.mfe.dcal / 100}`)
      if (a.mfe.dotBracket !== c.mfe.structure && evaluateStructure(c.seq, a.mfe.dotBracket, options).energyDcal !== c.mfe.dcal) problems.push(`${tag}: another MFE structure with another energy`)
      worst.ensemble = Math.max(worst.ensemble, Math.abs(a.ensemble.energy - c.ensemble))
      const got = new Map<number, number>()
      for (let k = 0; k < a.pairs.p.length; k++) got.set(a.pairs.i[k] * 1e5 + a.pairs.j[k], a.pairs.p[k])
      const listed = new Set<number>()
      for (const [i, j, p] of c.pairs) {
        listed.add(i * 1e5 + j)
        worst.pairProbability = Math.max(worst.pairProbability, Math.abs((got.get(i * 1e5 + j) ?? 0) - p))
      }
      for (const [key, p] of got) if (!listed.has(key)) worst.pairProbability = Math.max(worst.pairProbability, p - fixture.pMin > 0 ? p - fixture.pMin : 0)
      worst.diversity = Math.max(worst.diversity, Math.abs(a.ensemble.diversity - c.diversity))
      worst.mfeProbability = Math.max(worst.mfeProbability, Math.abs(a.ensemble.mfeFrequency - c.mfeProbability))
      for (let k = 0; k < c.entropy.length; k++) worst.entropy = Math.max(worst.entropy, Math.abs(a.entropy[k] - c.entropy[k]))
      if (a.centroid.dotBracket !== c.centroid.structure) problems.push(`${tag}: centroid differs`)
      else if (Math.round(a.centroid.energy * 100) !== c.centroid.dcal) problems.push(`${tag}: centroid energy ${a.centroid.energy} vs ${c.centroid.dcal / 100}`)
      worst.meaScore = Math.max(worst.meaScore, Math.abs(a.mea.score - c.mea.score))
      if (a.mea.dotBracket === c.mea.structure && Math.round(a.mea.energy * 100) !== c.mea.dcal) problems.push(`${tag}: MEA energy ${a.mea.energy} vs ${c.mea.dcal / 100}`)
      for (const [structure, dcal] of c.evals) {
        const own = evaluateStructure(c.seq, structure, options).energyDcal
        if (own !== dcal) problems.push(`${tag}: ${structure} evaluates to ${own}, ViennaRNA ${dcal}`)
      }
    }
    expect(problems.slice(0, 10)).toEqual([])
    // the fixture rounds to 1e-6 (pairs 1e-7); ViennaRNA reports the ensemble energy and the MEA score in single precision
    expect(worst.ensemble).toBeLessThan(1e-4)
    expect(worst.pairProbability).toBeLessThan(1e-6)
    expect(worst.entropy).toBeLessThan(1e-5)
    expect(worst.diversity).toBeLessThan(1e-5)
    expect(worst.mfeProbability).toBeLessThan(1e-5)
    expect(worst.meaScore).toBeLessThan(1e-4)
  })
})

describe('the temperature option', () => {
  it('at 37 C uses the very tables of before (the window profile reads them), with or without the option', () => {
    for (const molecule of ['rna', 'dna'] as const) {
      expect(paramsFor(molecule, 37)).toBe(paramsFor(molecule))
      expect(boltzmannParamsFor(molecule, 37)).toBe(paramsFor(molecule))
      expect(boltzmannParamsFor(molecule)).toBe(paramsFor(molecule))
    }
    const seq = fixture.cases.find((c) => c.molecule === 'rna' && c.seq.length > 60)?.seq as string
    const plain = analyzeRnaFolding(seq, { noLonelyPairs: true })
    const at37 = analyzeRnaFolding(seq, { noLonelyPairs: true, temperature: 37 })
    expect(at37).toEqual(plain)
    expect(plain.temperature).toBe(37)
  })

  it('truncates the rescaled energies to integers for the MFE and keeps them exact for the partition function, as ViennaRNA', () => {
    const mfe = paramsFor('rna', 50)
    const pf = boltzmannParamsFor('rna', 50)
    expect(mfe.stack).toBeInstanceOf(Int32Array)
    expect(pf.stack).toBeInstanceOf(Float64Array)
    // CG on CG: G37 = -240, H = -1060 dcal/mol; G(50 C) = -1060 + 820 * 323.15 / 310.15 = -205.63..., ViennaRNA's MFE parameter -205
    const k = 1 * 8 + 1
    expect(pf.stack[k]).toBeCloseTo(-1060 + 820 * (323.15 / 310.15), 9)
    expect(mfe.stack[k]).toBe(-205)
    expect(mfe.lxc).toBeCloseTo(107.856 * (323.15 / 310.15), 9)
    // the same parameter set object for the same temperature
    expect(paramsFor('rna', 50)).toBe(mfe)
  })

  it('accepts the checked range and refuses anything else with the reason', () => {
    expect(() => analyzeRnaFolding('GGGGAAAACCCC', { temperature: MIN_FOLD_TEMPERATURE })).not.toThrow()
    expect(() => analyzeRnaFolding('GGGGAAAACCCC', { temperature: MAX_FOLD_TEMPERATURE })).not.toThrow()
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, MIN_FOLD_TEMPERATURE - 0.5, MAX_FOLD_TEMPERATURE + 0.5, '37' as unknown as number]) {
      expect(() => analyzeRnaFolding('GGGGAAAACCCC', { temperature: bad })).toThrow(/folding temperature must be a number from -10 to 110 °C/)
    }
  })

  it('the job the window starts carries the temperature to the calculation and reports a refused one as its error', () => {
    const replies: RnaFoldWorkerReply[] = []
    runRnaFoldJob({ sequence: 'GGGGAAAACCCCAUAUGGGGAAAACCCC', options: { molecule: 'rna', noLonelyPairs: true, temperature: 60 } }, (r) => replies.push(r))
    const done = replies.find((r) => 'result' in r)
    expect(done && 'result' in done ? done.result.temperature : null).toBe(60)
    expect(done && 'result' in done ? done.result.ensemble.energy : 0).toBeCloseTo(analyzeRnaFolding('GGGGAAAACCCCAUAUGGGGAAAACCCC', { noLonelyPairs: true, temperature: 60 }).ensemble.energy, 12)
    const refused: RnaFoldWorkerReply[] = []
    runRnaFoldJob({ sequence: 'GGGGAAAACCCC', options: { temperature: 200 } }, (r) => refused.push(r))
    expect(refused).toEqual([{ error: expect.stringMatching(/folding temperature/) }])
  })
})
