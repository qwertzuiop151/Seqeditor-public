// Partition function and base-pair probabilities of ONE sequence: McCaskill's algorithm (1990) in the energy model of ViennaRNA's RNAfold -p
// (-d2: dangling ends and terminal mismatches on both sides of every helix, ../structure/viennaRnaLoopEnergies.ts), including its --noLP
// constraint. The Boltzmann weight of every loop is exp(-E/kT) of the integer loop energy of the minimum free energy calculation, with the two
// differences ViennaRNA's partition function has (see the header of viennaRnaLoopEnergies.ts: hairpins longer than 30 and smoothed stem ends).
//
// Inside (all weights multiplied by 1/pfScale per base, as ViennaRNA does, so that the numbers of a long sequence stay representable):
//   QB(i, j)   all structures on i..j that contain the pair (i, j)
//   QM(i, j)   multiloop segment i..j with at least one stem (unpaired bases weigh MLbase each)
//   QM1(i, j)  multiloop segment i..j that is ONE stem starting at i followed by unpaired bases
//   Zp(t)      exterior loop of the first t bases;  Zs(t) exterior loop of the bases t..n-1; Z = Zp(n) = Zs(0)
// Outside: the same recursion run backwards gives OQB(i, j), the weight of everything outside the pair (i, j), OQM and OQM1 for the
// multiloop segments; the probability of the pair is P(i, j) = QB(i, j) OQB(i, j) / Z. The outside pass pushes every finished value to the
// cells it feeds ("scatter"), row by row from the 5' end, so that every inner loop runs along contiguous memory.
//
// Temperature (`temperature`, degrees C, default 37; RNAfold -p -T): the energies are those of boltzmannParamsFor (ViennaRNA's partition function
// parameters, rescaled with their enthalpies and NOT truncated to integers), weighed with kT = (T + 273.15) * 1.98717 cal/mol; the scaling factor
// per base uses kT at T as well, and without a known MFE ViennaRNA's estimate -185 + 7.27 (T - 37) cal/mol per base. At 37 C the code path and the
// numbers are the ones of before (integer energies, Boltzmann factors from a table).
import * as energies from '../structure/viennaRnaLoopEnergies'
import { prepareSequence, type FoldOptions, type FoldProgress } from './foldInput'

// module-local bindings of the shared energy model (the same objects): an engine folds a constant of the own module, a binding imported from another module is read through a cell in the hot loops
const { MAXLOOP, TURN, RTYPE, KT_DCAL, GAS_CONSTANT, KELVIN_AT_ZERO_CELSIUS, MODEL_TEMPERATURE_CELSIUS, kTdcal, foldTemperature, eHairpin, eInterior, eStemEndSmoothed, boltzmannParamsFor, smoothedStemTablesFor } = energies

/** Default smallest pair probability kept in the sparse result (ViennaRNA's own plist threshold for dot plots is 1e-5). */
export const DEFAULT_MIN_PAIR_PROBABILITY = 1e-5

/** ViennaRNA's default factor for the scaling of the partition function (`sfact`). */
const SCALING_FACTOR = 1.07

export interface PartitionFunctionOptions extends FoldOptions {
  /** MFE of the sequence in kcal/mol; sets the scaling of the numbers as ViennaRNA does (the result does not depend on it). Without it a typical value for random sequences is assumed. */
  mfeEnergy?: number
  /** Pairs below this probability are not listed in `pairs` (the sums over all pairs are exact regardless). Default 1e-5. */
  minPairProbability?: number
}

export interface PairProbabilities {
  /** 5' base of every listed pair (0-based), in order of i, then j. */
  i: Int32Array
  /** 3' base (0-based). */
  j: Int32Array
  /** Probability of the pair in the Boltzmann ensemble. */
  p: Float64Array
}

export interface PartitionFunctionResult {
  length: number
  /** Free energy of the ensemble, -kT ln Z, in kcal/mol. */
  ensembleEnergy: number
  /** Pairs with a probability of at least `minPairProbability`. */
  pairs: PairProbabilities
  /** Probability of each base being unpaired. */
  unpaired: Float64Array
  /** Positional entropy of each base in bits: -(sum_j p_ij log2 p_ij + p_unpaired log2 p_unpaired). */
  entropy: Float64Array
  /** Ensemble diversity (mean base-pair distance between structures of the ensemble): 2 sum_{i<j} p_ij (1 - p_ij). */
  diversity: number
  /** The scaling factor per base that was used (for tests and diagnostics). */
  pfScale: number
}

const EXP_MIN = -3000
const EXP_MAX = 6000
const EXP_TABLE = (() => {
  const t = new Float64Array(EXP_MAX - EXP_MIN + 1)
  for (let e = EXP_MIN; e <= EXP_MAX; e++) t[e - EXP_MIN] = Math.exp(-e / KT_DCAL)
  return t
})()
/** exp(-e / kT) at 37 C for an integer energy in dcal/mol. */
const expInt = (e: number) => (e >= EXP_MIN && e <= EXP_MAX ? EXP_TABLE[e - EXP_MIN] : Math.exp(-e / KT_DCAL))

export function foldPartitionFunction(sequence: string, options: PartitionFunctionOptions = {}, onProgress?: FoldProgress): PartitionFunctionResult {
  const molecule = options.molecule ?? 'rna'
  const temperature = foldTemperature(options.temperature)
  const P = boltzmannParamsFor(molecule, temperature)
  const SM = smoothedStemTablesFor(molecule, temperature)
  const kT = kTdcal(temperature) // dcal/mol
  // Boltzmann factor of a loop energy (dcal/mol): at 37 C the energies are integers and the factor comes from the table; at another temperature they are not
  const expE = temperature === MODEL_TEMPERATURE_CELSIUS ? expInt : (e: number) => Math.exp(-e / kT)
  const seq = prepareSequence(sequence, options)
  const { n, S, text } = seq
  const minP = options.minPairProbability ?? DEFAULT_MIN_PAIR_PROBABILITY
  if (n === 0) {
    return { length: 0, ensembleEnergy: 0, pairs: { i: new Int32Array(0), j: new Int32Array(0), p: new Float64Array(0) }, unpaired: new Float64Array(0), entropy: new Float64Array(0), diversity: 0, pfScale: 1 }
  }

  // scaling: ViennaRNA rescales by exp(-(sfact * mfe per base)/kT), at least 1; without a known MFE it assumes -185 + 7.27 (T - 37) cal/mol per base
  const kTcal = (temperature + KELVIN_AT_ZERO_CELSIUS) * GAS_CONSTANT
  const mfePerBase = options.mfeEnergy !== undefined ? (options.mfeEnergy * 1000) / n : -185 + (temperature - MODEL_TEMPERATURE_CELSIUS) * 7.27
  const pfScale = Math.max(1, Math.exp(-(SCALING_FACTOR * mfePerBase) / kTcal))
  const sc = 1 / pfScale
  const scp = new Float64Array(n + 3)
  scp[0] = 1
  for (let k = 1; k < scp.length; k++) scp[k] = scp[k - 1] * sc
  // one unpaired multiloop base, and its powers
  const ub = Math.exp(-P.MLbase / kT) * sc
  const ubp = new Float64Array(n + 2)
  ubp[0] = 1
  for (let k = 1; k < ubp.length; k++) ubp[k] = ubp[k - 1] * ub

  // Boltzmann weights of helix ends, indexed [pair type][5' neighbour + 1][3' neighbour + 1] (neighbour -1 = none)
  const EXTW = new Float64Array(8 * 36)
  const MLSW = new Float64Array(8 * 36)
  for (let t = 1; t <= 7; t++) {
    for (let a = -1; a <= 4; a++) {
      for (let b = -1; b <= 4; b++) {
        const k = (t * 6 + a + 1) * 6 + b + 1
        EXTW[k] = Math.exp(-eStemEndSmoothed(P, SM.mismatchExt, SM.dangle5, SM.dangle3, t, a, b) / kT)
        MLSW[k] = Math.exp(-(eStemEndSmoothed(P, SM.mismatchM, SM.dangle5, SM.dangle3, t, a, b) + P.MLintern[t]) / kT)
      }
    }
  }
  const expMLclosing = Math.exp(-P.MLclosing / kT)
  const extW = (type: number, a: number, b: number) => EXTW[(type * 6 + a + 1) * 6 + b + 1]
  const mlsW = (type: number, a: number, b: number) => MLSW[(type * 6 + a + 1) * 6 + b + 1]
  // weight of closing a multiloop with (i, j) (excluding the two scaled bases)
  const mlClose = (type: number, i: number, j: number) => expMLclosing * mlsW(RTYPE[type], S[j - 1], S[i + 1])

  // triangular layouts: row-major cell(i, j) = R[i] + j (i <= j), column-major cell(i, j) = C[j] + i
  const R = new Int32Array(n + 1)
  for (let i = 0; i <= n; i++) R[i] = seq.rowStart[i] - i
  const C = new Int32Array(n + 1)
  for (let j = 0; j <= n; j++) C[j] = (j * (j + 1)) / 2
  const size = seq.triangularSize

  const QB = new Float64Array(size)
  const QM = new Float64Array(size)
  const QM1c = new Float64Array(size) // column-major
  const type0 = new Uint8Array(size) // allowed pair type per cell (row-major), 0 = cannot pair
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) type0[R[i] + j] = seq.allowedType(i, j)

  const totalSteps = 2 * n
  // ---- inside -------------------------------------------------------------------------------------------------------------------
  for (let i = n - 1; i >= 0; i--) {
    let q1prev = 0 // QM1(i, j - 1)
    const Ri = R[i]
    for (let j = i + 1; j < n; j++) {
      const type = type0[Ri + j]
      let qb = 0
      if (type) {
        const si1 = S[i + 1]
        const sj1 = S[j - 1]
        qb = Math.exp(-eHairpin(P, j - i - 1, type, si1, sj1, text, i, true) / kT) * scp[j - i + 1]
        const pMax = Math.min(i + MAXLOOP + 1, j - TURN - 2)
        for (let p = i + 1; p <= pMax; p++) {
          const u1 = p - i - 1
          const qMin = Math.max(j - (MAXLOOP - u1) - 1, p + TURN + 1)
          const Rp = R[p]
          for (let q = j - 1; q >= qMin; q--) {
            const inner = QB[Rp + q]
            if (inner === 0) continue
            const e = eInterior(P, u1, j - q - 1, type, RTYPE[type0[Rp + q]], si1, sj1, S[p - 1], S[q + 1])
            qb += expE(e) * scp[u1 + j - q - 1 + 2] * inner
          }
        }
        // multiloop closed by (i, j): QM(i + 1, k) QM1(k + 1, j - 1)
        let ml = 0
        const Ri1 = R[i + 1]
        const Cj1 = C[j - 1]
        for (let k = i + TURN + 2; k <= j - TURN - 3; k++) {
          const a = QM[Ri1 + k]
          if (a === 0) continue
          ml += a * QM1c[Cj1 + k + 1]
        }
        if (ml !== 0) qb += ml * mlClose(type, i, j) * scp[2]
      }
      QB[Ri + j] = qb
      // QM1(i, j) = QM1(i, j - 1) ub + QB(i, j) (the stem (i, j) followed by no unpaired base)
      let q1 = q1prev * ub
      if (qb !== 0) q1 += qb * mlsW(type, i > 0 ? S[i - 1] : -1, j + 1 < n ? S[j + 1] : -1)
      QM1c[C[j] + i] = q1
      q1prev = q1
      // QM(i, j) = sum_k (ub^(k - i) + QM(i, k - 1)) QM1(k, j)
      let qm = 0
      const Cj = C[j]
      for (let k = i; k <= j - TURN - 1; k++) {
        const stem = QM1c[Cj + k]
        if (stem === 0) continue
        qm += (ubp[k - i] + (k > i ? QM[Ri + k - 1] : 0)) * stem
      }
      QM[Ri + j] = qm
    }
    if (onProgress && (i & 15) === 0) onProgress(n - i, totalSteps)
  }

  // ---- exterior loop ------------------------------------------------------------------------------------------------------------
  const Zp = new Float64Array(n + 1)
  Zp[0] = 1
  for (let t = 0; t < n; t++) {
    let z = Zp[t] * sc
    const right = t < n - 1 ? S[t + 1] : -1
    for (let a = 0; a <= t - TURN - 1; a++) {
      const qb = QB[R[a] + t]
      if (qb === 0) continue
      z += Zp[a] * qb * extW(type0[R[a] + t], a > 0 ? S[a - 1] : -1, right)
    }
    Zp[t + 1] = z
  }
  const Zs = new Float64Array(n + 2)
  Zs[n] = 1
  for (let t = n - 1; t >= 0; t--) {
    let z = Zs[t + 1] * sc
    const left = t > 0 ? S[t - 1] : -1
    const Rt = R[t]
    for (let b = t + TURN + 1; b < n; b++) {
      const qb = QB[Rt + b]
      if (qb === 0) continue
      z += qb * extW(type0[Rt + b], left, b < n - 1 ? S[b + 1] : -1) * Zs[b + 1]
    }
    Zs[t] = z
  }
  const Z = Zp[n]
  if (!(Z > 0) || !Number.isFinite(Z)) throw new Error('The partition function over- or underflowed.')
  const ensembleEnergy = ((-Math.log(Z) - n * Math.log(pfScale)) * kTcal) / 1000

  // ---- outside ------------------------------------------------------------------------------------------------------------------
  const OQB = new Float64Array(size) // row-major
  const OQM = new Float64Array(size) // row-major
  const OQM1c = new Float64Array(size) // column-major
  const pairI: number[] = []
  const pairJ: number[] = []
  const pairP: number[] = []
  const pairedSum = new Float64Array(n)
  const entropyAcc = new Float64Array(n) // sum p ln p over the pairs of each base
  let diversitySum = 0
  const sc2 = scp[2]
  for (let i = 0; i < n; i++) {
    let Y = 0 // sum over m >= j of OQM1(i, m) ub^(m - j)
    const Ri = R[i]
    for (let j = n - 1; j > i; j--) {
      // OQM(i, j) is complete: scatter it
      const oqm = OQM[Ri + j]
      if (oqm !== 0 && QM[Ri + j] !== 0) {
        // OQM1(c, j) += OQM(i, j) (ub^(c - i) + QM(i, c - 1)), c = i .. j - TURN - 1
        const Cj = C[j]
        for (let c = i; c <= j - TURN - 1; c++) OQM1c[Cj + c] += oqm * (ubp[c - i] + (c > i ? QM[Ri + c - 1] : 0))
        // OQM(i, b) += OQM(i, j) QM1(b + 1, j), b < j
        for (let b = i + TURN + 1; b <= j - TURN - 2; b++) {
          const q1 = QM1c[Cj + b + 1]
          if (q1 !== 0) OQM[Ri + b] += oqm * q1
        }
      }
      const oqm1 = OQM1c[C[j] + i]
      Y = oqm1 + ub * Y
      const type = type0[Ri + j]
      const qb = QB[Ri + j]
      if (!type || qb === 0) continue
      let oqb = OQB[Ri + j]
      oqb += Zp[i] * Zs[j + 1] * extW(type, i > 0 ? S[i - 1] : -1, j < n - 1 ? S[j + 1] : -1)
      if (Y !== 0) oqb += Y * mlsW(type, i > 0 ? S[i - 1] : -1, j + 1 < n ? S[j + 1] : -1)
      OQB[Ri + j] = oqb
      if (oqb === 0) continue
      // enclosed pairs (interior loops): OQB(p, q) += OQB(i, j) weight
      const si1 = S[i + 1]
      const sj1 = S[j - 1]
      const pMax = Math.min(i + MAXLOOP + 1, j - TURN - 2)
      for (let p = i + 1; p <= pMax; p++) {
        const u1 = p - i - 1
        const qMin = Math.max(j - (MAXLOOP - u1) - 1, p + TURN + 1)
        const Rp = R[p]
        for (let q = j - 1; q >= qMin; q--) {
          if (QB[Rp + q] === 0) continue
          const e = eInterior(P, u1, j - q - 1, type, RTYPE[type0[Rp + q]], si1, sj1, S[p - 1], S[q + 1])
          OQB[Rp + q] += oqb * expE(e) * scp[u1 + j - q - 1 + 2]
        }
      }
      // multiloop closed by (i, j): OQM(i + 1, b) += OQB QM1(b + 1, j - 1) w;  OQM1(c, j - 1) += OQB QM(i + 1, c - 1) w
      const w = oqb * mlClose(type, i, j) * sc2
      const Ri1 = R[i + 1]
      const Cj1 = C[j - 1]
      for (let b = i + TURN + 2; b <= j - TURN - 3; b++) {
        const q1 = QM1c[Cj1 + b + 1]
        if (q1 !== 0) OQM[Ri1 + b] += w * q1
      }
      for (let c = i + TURN + 3; c <= j - 1 - TURN - 1; c++) {
        const q = QM[Ri1 + c - 1]
        if (q !== 0) OQM1c[Cj1 + c] += w * q
      }
      // the pair probability
      const prob = (qb * oqb) / Z
      pairedSum[i] += prob
      pairedSum[j] += prob
      if (prob > 0) {
        const lp = prob * Math.log(prob)
        entropyAcc[i] += lp
        entropyAcc[j] += lp
        diversitySum += prob * (1 - prob)
      }
      if (prob >= minP) {
        pairI.push(i)
        pairJ.push(j)
        pairP.push(prob)
      }
    }
    if (onProgress && (i & 15) === 0) onProgress(n + i, totalSteps)
  }

  // the pairs were collected row by row with j descending: put them in order of i, then j
  const order = Array.from(pairI.keys()).sort((x, y) => pairI[x] - pairI[y] || pairJ[x] - pairJ[y])
  const pairs: PairProbabilities = {
    i: Int32Array.from(order, (k) => pairI[k]),
    j: Int32Array.from(order, (k) => pairJ[k]),
    p: Float64Array.from(order, (k) => pairP[k]),
  }
  const unpaired = new Float64Array(n)
  const entropy = new Float64Array(n)
  for (let k = 0; k < n; k++) {
    const pu = Math.max(0, 1 - pairedSum[k])
    unpaired[k] = pu
    entropy[k] = -(entropyAcc[k] + (pu > 0 ? pu * Math.log(pu) : 0)) / Math.LN2
  }
  return { length: n, ensembleEnergy, pairs, unpaired, entropy, diversity: 2 * diversitySum, pfScale }
}

/** Frequency of a structure of known energy in the Boltzmann ensemble: exp((G_ensemble - E_structure) / kT), energies in kcal/mol, kT at `temperature` degrees C (default 37). */
export function structureFrequency(ensembleEnergy: number, structureEnergy: number, temperature: number = MODEL_TEMPERATURE_CELSIUS): number {
  return Math.exp((ensembleEnergy - structureEnergy) / ((kTdcal(temperature) * 10) / 1000))
}
