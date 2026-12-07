// What is read off the base-pair probabilities of the Boltzmann ensemble (RNAfold -p output and the web server's plots): the centroid
// structure, the maximum expected accuracy (MEA) structure, mountain plot heights, and the probability each base of a given structure
// has of being in the state that structure shows (paired with its partner, or unpaired). Pure functions of the sparse pair list.
import type { PairProbabilities } from './foldPartitionFunction'
import { pairTableToDotBracket } from './foldInput'

export interface StructureSummary {
  partner: Int32Array
  dotBracket: string
}

/**
 * Centroid structure: all pairs with a probability above 0.5, which is the structure with the smallest mean base-pair distance to the
 * ensemble (ViennaRNA vrna_centroid). `distance` is that mean distance: sum over pairs in the structure of (1 - p) plus over the others of p.
 */
export function centroidStructure(n: number, pairs: PairProbabilities): StructureSummary & { distance: number } {
  const partner = new Int32Array(n).fill(-1)
  let distance = 0
  for (let k = 0; k < pairs.p.length; k++) {
    if (pairs.p[k] > 0.5) {
      partner[pairs.i[k]] = pairs.j[k]
      partner[pairs.j[k]] = pairs.i[k]
      distance += 1 - pairs.p[k]
    } else distance += pairs.p[k]
  }
  return { partner, dotBracket: pairTableToDotBracket(partner), distance }
}

/**
 * Maximum expected accuracy structure (Do, Woods and Batzoglou 2006, ViennaRNA vrna_MEA): the structure that maximises
 * sum over pairs 2 gamma p_ij + sum over unpaired bases of (1 - sum_j p_ij). `gamma` weighs pairs against unpaired bases (default 1, as RNAfold
 * --MEA). Like ViennaRNA the calculation reads only pairs of at least 1e-4 / (1 + gamma) and, of those, the ones with 2 gamma p above the
 * summed unpaired probabilities of their two bases.
 */
export function maximumExpectedAccuracy(n: number, pairs: PairProbabilities, gamma = 1): StructureSummary & { score: number } {
  const partner = new Int32Array(n).fill(-1)
  if (n === 0) return { partner, dotBracket: '', score: 0 }
  const cutoff = 1e-4 / (1 + gamma)
  const pu = new Float64Array(n).fill(1)
  const kept: number[] = []
  for (let k = 0; k < pairs.p.length; k++) {
    if (pairs.p[k] < cutoff) continue
    kept.push(k)
    pu[pairs.i[k]] -= pairs.p[k]
    pu[pairs.j[k]] -= pairs.p[k]
  }
  // pairs by their 3' base, only those that can contribute
  const byJ: { i: number; gain: number }[][] = Array.from({ length: n }, () => [])
  for (const k of kept) {
    const i = pairs.i[k]
    const j = pairs.j[k]
    if (2 * gamma * pairs.p[k] > pu[i] + pu[j]) byJ[j].push({ i, gain: 2 * gamma * pairs.p[k] })
  }
  const rowStart = new Int32Array(n + 1)
  for (let i = 0; i <= n; i++) rowStart[i] = i * n - (i * (i - 1)) / 2
  const M = new Float64Array(rowStart[n]) // M(i, j) = rowStart[i] + j - i for i <= j; the empty range counts 0
  const m = (i: number, j: number) => (i > j ? 0 : M[rowStart[i] + j - i])
  for (let j = 0; j < n; j++) {
    for (let i = j; i >= 0; i--) {
      let best = m(i, j - 1) + pu[j]
      for (const pr of byJ[j]) {
        if (pr.i < i) continue
        const e = m(i, pr.i - 1) + (m(pr.i + 1, j - 1) + pr.gain)
        if (e > best) best = e
      }
      M[rowStart[i] + j - i] = best
    }
  }
  // traceback
  const stack: number[] = [0, n - 1]
  while (stack.length) {
    const j = stack.pop() as number
    const i = stack.pop() as number
    if (i > j) continue
    const here = m(i, j)
    if (here === m(i, j - 1) + pu[j]) {
      stack.push(i, j - 1)
      continue
    }
    let found = false
    for (const pr of byJ[j]) {
      if (pr.i < i) continue
      if (here === m(i, pr.i - 1) + (m(pr.i + 1, j - 1) + pr.gain)) {
        partner[pr.i] = j
        partner[j] = pr.i
        stack.push(i, pr.i - 1)
        stack.push(pr.i + 1, j - 1)
        found = true
        break
      }
    }
    if (!found) throw new Error('MEA traceback found no decomposition.')
  }
  return { partner, dotBracket: pairTableToDotBracket(partner), score: m(0, n - 1) }
}

/** Mountain plot of a structure: for every base the number of base pairs that enclose it (i < k < j), after Hogeweg's representation. */
export function mountainOfStructure(partner: ArrayLike<number>): Int32Array {
  const n = partner.length
  const delta = new Int32Array(n + 1)
  for (let i = 0; i < n; i++) {
    const j = partner[i]
    if (j > i) {
      delta[i + 1]++
      delta[j]--
    }
  }
  const m = new Int32Array(n)
  let run = 0
  for (let k = 0; k < n; k++) {
    run += delta[k]
    m[k] = run
  }
  return m
}

/** Mountain plot of the ensemble: the expected number of base pairs enclosing each base, sum over i < k < j of p_ij. */
export function mountainOfEnsemble(n: number, pairs: PairProbabilities): Float64Array {
  const delta = new Float64Array(n + 1)
  for (let k = 0; k < pairs.p.length; k++) {
    delta[pairs.i[k] + 1] += pairs.p[k]
    delta[pairs.j[k]] -= pairs.p[k]
  }
  const m = new Float64Array(n)
  let run = 0
  for (let k = 0; k < n; k++) {
    run += delta[k]
    m[k] = run
  }
  return m
}

/** Probability of one pair (i < j) from the sparse list, 0 when it is not listed (below the listing threshold). */
export function pairProbabilityLookup(pairs: PairProbabilities): (i: number, j: number) => number {
  const byKey = new Map<number, number>()
  const stride = 1 << 20
  for (let k = 0; k < pairs.p.length; k++) byKey.set(pairs.i[k] * stride + pairs.j[k], pairs.p[k])
  return (i, j) => (i < j ? byKey.get(i * stride + j) ?? 0 : byKey.get(j * stride + i) ?? 0)
}

/**
 * For every base of a structure the probability of the state the structure shows: the probability of its pair if it is paired, the
 * probability of being unpaired if it is not (the colouring of the web server's structure drawings: "for unpaired regions the colour
 * denotes the probability of being unpaired").
 */
export function stateProbabilitiesOfStructure(partner: ArrayLike<number>, pairs: PairProbabilities, unpaired: ArrayLike<number>): Float64Array {
  const lookup = pairProbabilityLookup(pairs)
  const out = new Float64Array(partner.length)
  for (let i = 0; i < partner.length; i++) out[i] = partner[i] < 0 ? unpaired[i] : lookup(i, partner[i])
  return out
}
