// Everything the RNA folding module shows for one sequence, in one calculation: the minimum free energy structure, the partition function
// with base-pair probabilities, and what is read off them (the output of RNAfold -p and of the RNAfold web server: MFE structure and energy,
// ensemble free energy, frequency of the MFE structure, ensemble diversity, centroid structure and its energy, MEA structure, probabilities
// and positional entropy per base, mountain plots). Pure function, no React; the window runs it in a worker (rnaFoldWorker.ts).
// options.temperature (degrees C, default 37, RNAfold -T) reaches every step: the MFE, the partition function, the energies of centroid and MEA
// structures and the frequency of the MFE structure (kT at that temperature); the result carries the temperature it was folded at.
import { foldMinimumFreeEnergy } from './foldMinimumFreeEnergy'
import { foldPartitionFunction, structureFrequency, DEFAULT_MIN_PAIR_PROBABILITY, type PairProbabilities } from './foldPartitionFunction'
import { evaluateStructure } from './foldEvaluateStructure'
import { centroidStructure, maximumExpectedAccuracy, mountainOfEnsemble, mountainOfStructure, stateProbabilitiesOfStructure } from './ensembleSummaries'
import { foldAlphabet, foldTemperature } from '../structure/viennaRnaLoopEnergies'
import type { FoldOptions } from './foldInput'

export interface RnaFoldingOptions extends FoldOptions {
  /** Weight of pairs against unpaired bases in the MEA structure; RNAfold --MEA default 1. */
  meaGamma?: number
  /** Smallest pair probability listed (default 1e-5). */
  minPairProbability?: number
}

export interface StructureWithEnergy {
  dotBracket: string
  /** Partner of every base (0-based) or -1. */
  partner: Int32Array
  /** Free energy of the structure in kcal/mol. */
  energy: number
  /** For each base the probability of the state this structure shows (see ensembleSummaries.stateProbabilitiesOfStructure). */
  stateProbability: Float64Array
  /** Base pairs enclosing each base (mountain plot height). */
  mountain: Int32Array
}

export interface RnaFoldingAnalysis {
  /** The folded sequence, upper case, in the letters of the parameter set (T for DNA, U for RNA). */
  sequence: string
  length: number
  molecule: 'rna' | 'dna'
  noLonelyPairs: boolean
  /** Folding temperature in degrees Celsius. */
  temperature: number
  mfe: StructureWithEnergy
  centroid: StructureWithEnergy & { distance: number }
  mea: StructureWithEnergy & { gamma: number; score: number }
  ensemble: {
    /** Free energy of the thermodynamic ensemble in kcal/mol. */
    energy: number
    /** Probability of the MFE structure in the ensemble (0..1). */
    mfeFrequency: number
    /** Mean base-pair distance between structures of the ensemble. */
    diversity: number
  }
  /** Pairs of at least `minPairProbability`, sorted by i then j. */
  pairs: PairProbabilities
  /** Probability of each base being unpaired. */
  unpaired: Float64Array
  /** Positional entropy of each base in bits. */
  entropy: Float64Array
  /** Largest positional entropy, rounded up to one decimal and at least 0.2 (the scale end of the web server's colour bar). */
  entropyScale: number
  /** Expected number of base pairs enclosing each base in the ensemble (mountain plot). */
  mountainEnsemble: Float64Array
}

/** Share of the progress bar of the two steps: the minimum free energy takes about 30 % of the whole time (measured 2026-12-07 at 2000 and 3000 bases, see foldLimits.ts), the partition function the rest. */
const SHARE_MFE = 0.3
const SHARE_PARTITION = 0.7

export function analyzeRnaFolding(sequence: string, options: RnaFoldingOptions = {}, onProgress?: (fraction: number) => void): RnaFoldingAnalysis {
  const molecule = options.molecule ?? 'rna'
  const noLonelyPairs = !!options.noLonelyPairs
  const gamma = options.meaGamma ?? 1
  const temperature = foldTemperature(options.temperature)
  const folded = foldAlphabet(sequence, molecule)
  const n = folded.length
  const mfe = foldMinimumFreeEnergy(folded, { molecule, noLonelyPairs, temperature }, onProgress ? (d, t) => onProgress((SHARE_MFE * d) / t) : undefined)
  const pf = foldPartitionFunction(
    folded,
    { molecule, noLonelyPairs, temperature, mfeEnergy: mfe.energy, minPairProbability: options.minPairProbability ?? DEFAULT_MIN_PAIR_PROBABILITY },
    onProgress ? (d, t) => onProgress(SHARE_MFE + (SHARE_PARTITION * d) / t) : undefined,
  )
  const centroid = centroidStructure(n, pf.pairs)
  const mea = maximumExpectedAccuracy(n, pf.pairs, gamma)
  const describe = (partner: Int32Array, dotBracket: string, energy: number): StructureWithEnergy => ({
    dotBracket,
    partner,
    energy,
    stateProbability: stateProbabilitiesOfStructure(partner, pf.pairs, pf.unpaired),
    mountain: mountainOfStructure(partner),
  })
  const energyOf = (partner: Int32Array) => evaluateStructure(folded, partner, { molecule, temperature }).energy
  let maxEntropy = 0
  for (const s of pf.entropy) if (s > maxEntropy) maxEntropy = s
  const result: RnaFoldingAnalysis = {
    sequence: folded,
    length: n,
    molecule,
    noLonelyPairs,
    temperature,
    mfe: describe(mfe.partner, mfe.dotBracket, mfe.energy),
    centroid: { ...describe(centroid.partner, centroid.dotBracket, energyOf(centroid.partner)), distance: centroid.distance },
    mea: { ...describe(mea.partner, mea.dotBracket, energyOf(mea.partner)), gamma, score: mea.score },
    ensemble: { energy: pf.ensembleEnergy, mfeFrequency: structureFrequency(pf.ensembleEnergy, mfe.energy, temperature), diversity: pf.diversity },
    pairs: pf.pairs,
    unpaired: pf.unpaired,
    entropy: pf.entropy,
    entropyScale: maxEntropy > 0.2 ? Math.ceil(maxEntropy * 10 - 1e-9) / 10 : 0.2,
    mountainEnsemble: mountainOfEnsemble(n, pf.pairs),
  }
  onProgress?.(1)
  return result
}
