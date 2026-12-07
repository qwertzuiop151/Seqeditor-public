// Shared setup of every single-sequence folding calculation of the RNA folding module (minimum free energy, partition function, structure
// evaluation): the sequence in the alphabet of the parameter set, its base codes, the triangular matrix layout, and the one rule that
// decides whether a base pair may form (pair type, minimum hairpin, and ViennaRNA's "no lonely pairs" constraint). The options carry the folding
// temperature as well (RNAfold -T); which pairs may form does not depend on it, the energies do (../structure/viennaRnaLoopEnergies.ts).
import { PAIR, TURN, encode, foldAlphabet, type FoldMolecule } from '../structure/viennaRnaLoopEnergies'

export type { FoldMolecule }

export interface FoldOptions {
  /** Parameter set: RNA (Turner 2004, U) or DNA (Mathews 2004, T). Default RNA. */
  molecule?: FoldMolecule
  /**
   * ViennaRNA's `--noLP`: a base pair may form only if it can stack on a neighbouring pair (inside (i+1, j-1) or outside (i-1, j+1) must be
   * able to pair). In the minimum free energy calculation this additionally means that every helix of the structure has at least two
   * pairs; in the partition function it only removes pairs that could never stack ("this only disallows pairs that can only occur
   * isolated", RNAfold manual), so single pairs between pairs that could stack still occur in the ensemble. Default false.
   */
  noLonelyPairs?: boolean
  /**
   * Temperature in degrees Celsius (RNAfold -T), default 37: every energy is rescaled from its value at 37 C with its enthalpy, as ViennaRNA does
   * (viennaRnaLoopEnergies.ts). Accepted from MIN_FOLD_TEMPERATURE to MAX_FOLD_TEMPERATURE (the range checked against ViennaRNA); anything else throws.
   */
  temperature?: number
}

/** Progress report of a long calculation: `done` of `total` steps (monotone, not necessarily every step). */
export type FoldProgress = (done: number, total: number) => void

export interface PreparedSequence {
  /** Sequence length. */
  n: number
  /** Upper-case sequence in the letters of the parameter set. */
  text: string
  /** Base codes: A 1, C 2, G 3, U/T 4, anything else 0 (cannot pair). */
  S: Int8Array
  /** Pair type of (i, j) (CG 1, GC 2, GU 3, UG 4, AU 5, UA 6, 0 = cannot pair); the minimum hairpin and no-lonely-pairs rules are NOT applied. */
  pairType(i: number, j: number): number
  /** The pair type if (i, j) may form a base pair under the model constraints, otherwise 0. */
  allowedType(i: number, j: number): number
  /** Index of cell (i, j), i <= j, in a triangular matrix of `triangularSize` cells. */
  cell(i: number, j: number): number
  triangularSize: number
  /** First index of row i of the triangular matrix (cell(i, j) = rowStart[i] + j - i). */
  rowStart: Int32Array
}

export function prepareSequence(sequence: string, options: FoldOptions = {}): PreparedSequence {
  const molecule = options.molecule ?? 'rna'
  const noLonelyPairs = !!options.noLonelyPairs
  const text = foldAlphabet(sequence, molecule)
  const n = text.length
  const S = new Int8Array(n)
  for (let k = 0; k < n; k++) S[k] = encode(text.charCodeAt(k))
  const pairType = (i: number, j: number) => PAIR[S[i]][S[j]]
  const rowStart = new Int32Array(n + 1)
  for (let i = 0; i <= n; i++) rowStart[i] = i * n - (i * (i - 1)) / 2
  const allowedType = (i: number, j: number): number => {
    const type = PAIR[S[i]][S[j]]
    if (!type || j - i - 1 < TURN) return 0
    if (noLonelyPairs) {
      // ViennaRNA hard.c default_pair_constraint: stackable on the outside, or on the inside (the inner pair must itself be allowed to close a hairpin)
      const outside = i > 0 && j < n - 1 && PAIR[S[i - 1]][S[j + 1]] !== 0
      const inside = i + 2 < j && j - i - 2 > TURN && PAIR[S[i + 1]][S[j - 1]] !== 0
      if (!outside && !inside) return 0
    }
    return type
  }
  return { n, text, S, pairType, allowedType, cell: (i, j) => rowStart[i] + (j - i), triangularSize: rowStart[n], rowStart }
}

/** Pair table (partner index or -1) to dot-bracket notation; the structure must be free of crossing pairs. */
export function pairTableToDotBracket(partner: ArrayLike<number>): string {
  const out: string[] = []
  for (let i = 0; i < partner.length; i++) out.push(partner[i] < 0 ? '.' : partner[i] > i ? '(' : ')')
  return out.join('')
}

/** Dot-bracket notation (only round brackets) to the pair table (partner index or -1). Throws on unbalanced brackets or other characters. */
export function dotBracketToPairTable(structure: string): Int32Array {
  const partner = new Int32Array(structure.length).fill(-1)
  const open: number[] = []
  for (let k = 0; k < structure.length; k++) {
    const c = structure[k]
    if (c === '(') open.push(k)
    else if (c === ')') {
      const i = open.pop()
      if (i === undefined) throw new Error(`Unbalanced closing bracket at position ${k + 1}.`)
      partner[i] = k
      partner[k] = i
    } else if (c !== '.') throw new Error(`Unexpected character "${c}" in dot-bracket notation at position ${k + 1}.`)
  }
  if (open.length) throw new Error(`Unbalanced opening bracket at position ${open[open.length - 1] + 1}.`)
  return partner
}

/** Base pairs (i < j, 0-based) of a pair table in order of i. */
export function pairsOf(partner: ArrayLike<number>): [number, number][] {
  const out: [number, number][] = []
  for (let i = 0; i < partner.length; i++) if (partner[i] > i) out.push([i, partner[i]])
  return out
}
