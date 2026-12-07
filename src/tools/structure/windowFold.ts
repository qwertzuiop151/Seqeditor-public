// issue #217 — LOCAL STRUCTURE along a construct: the minimum free energy (MFE) of the secondary structure of every window of a
// fixed length, the way a local-folding profile is computed in the field (RNALfold / sliding-window RNAfold).
//
// ENERGY MODEL = ViennaRNA's default model, reproduced exactly: nearest-neighbour free energies at 37 C (RNA: Turner 2004, DNA:
// Mathews 2004, the two sets ViennaRNA ships), dangles on both sides of every helix ("-d2"), special tetra-/tri-/hexaloop hairpins,
// interior loops up to 30 unpaired bases, minimum hairpin 3, GU pairs allowed, lonely pairs allowed. The tables are exported from
// ViennaRNA itself (dev/structure-profile/export-viennarna-nearest-neighbour-parameters.py -> nnParams.<set>.json); the loop energy
// functions follow ViennaRNA's E_Hairpin / E_IntLoop / E_ExtLoop / E_MLstem term by term. windowFold.test.ts compares the result with
// ViennaRNA's own folding of every sequence and every window in windowFoldOracle.fixture.json (written by ViennaRNA, no app code),
// and must match to the last 0.01 kcal/mol.
//
// ONE PASS FOR ALL WINDOWS: with dangles on both sides, the energy of a closed substructure (i, j) depends only on the bases from i to
// j, so the pair table V(i, j) and the multiloop table WM(i, j) are the same in every window that contains i and j. They are filled
// once for all spans shorter than the window, right to left, in a ring of `window` rows; each window then only needs its own
// exterior-loop recursion (O(window^2)), whose dangles stop at the window's ends. The result equals folding every window on its own,
// which is what the fixture checks.
import * as energies from './viennaRnaLoopEnergies'
import type { FoldMolecule } from './viennaRnaLoopEnergies'

// the energy model itself (tables, loop energies, pair types) is the one in viennaRnaLoopEnergies.ts, shared with the RNA folding module.
// The values are bound to module-local constants here (the same objects, not copies): the hot loops below read them millions of times, and a
// constant of the own module is folded by the engine where a binding imported from another module is read through a cell (measured 2026-12-07:
// about 9 % of the run time of this file).
export type { FoldMolecule }
export const foldAlphabet = energies.foldAlphabet
const { INF, MAXLOOP, TURN, PAIR, RTYPE, encode, paramsFor, eHairpin, eInterior, eExterior, eMultiStem } = energies

export interface WindowFoldResult {
  /** The window length used (the sequence length when it is shorter than the requested window). */
  window: number
  /** MFE in kcal/mol of the window starting at each 0-based position (circular: every position, the window wraps; linear: whole
   *  windows only). 0 = no structure better than the open chain. */
  energies: Float64Array
}

/**
 * MFE of every window of `window` bases. `onProgress(done, total)` is called now and then with the number of start positions done.
 */
export function windowMfe(
  sequence: string,
  window: number,
  opts: { molecule?: FoldMolecule; circular?: boolean; onProgress?: (done: number, total: number) => void } = {},
): WindowFoldResult {
  const molecule = opts.molecule ?? 'rna'
  const P = paramsFor(molecule)
  const seq = foldAlphabet(sequence, molecule)
  const n = seq.length
  if (n === 0) return { window: 0, energies: new Float64Array(0) }
  const L = Math.max(1, Math.min(window, n))
  const circular = !!opts.circular && L < n
  const text = circular ? seq + seq.slice(0, L - 1) : seq
  const N = text.length
  const windows = circular ? n : n - L + 1
  const S = new Int8Array(N)
  for (let k = 0; k < N; k++) S[k] = encode(text.charCodeAt(k))
  const pt = (a: number, b: number) => PAIR[S[a]][S[b]]

  const R = L + 1 // ring rows: row i holds spans d = j - i in [0, L)
  const V = new Int32Array(R * L).fill(INF)
  const WM = new Int32Array(R * L).fill(INF)
  const at = (i: number, j: number) => (i % R) * L + (j - i)
  const F = new Int32Array(L + 1)
  const energies = new Float64Array(windows)

  for (let i = N - 1; i >= 0; i--) {
    const row = (i % R) * L
    V.fill(INF, row, row + L)
    WM.fill(INF, row, row + L)
    const jMax = Math.min(N - 1, i + L - 1)
    for (let j = i + 1; j <= jMax; j++) {
      const type = pt(i, j)
      let v = INF
      if (type && j - i - 1 >= TURN) {
        const si1 = S[i + 1]
        const sj1 = S[j - 1]
        v = eHairpin(P, j - i - 1, type, si1, sj1, text, i)
        // interior loops, stacks and bulges closed by (i, j)
        const pMax = Math.min(i + MAXLOOP + 1, j - TURN - 2)
        for (let p = i + 1; p <= pMax; p++) {
          const u1 = p - i - 1
          const qMin = Math.max(j - (MAXLOOP - u1) - 1, p + TURN + 1)
          for (let q = j - 1; q >= qMin; q--) {
            const t2 = pt(p, q)
            if (!t2) continue
            const inner = V[at(p, q)]
            if (inner >= INF) continue
            const e = eInterior(P, u1, j - q - 1, type, RTYPE[t2], si1, sj1, S[p - 1], S[q + 1]) + inner
            if (e < v) v = e
          }
        }
        // multiloop closed by (i, j): two or more branches between i + 1 and j - 1
        let best = INF
        for (let k = i + TURN + 2; k <= j - TURN - 2; k++) {
          const a = WM[at(i + 1, k)]
          if (a >= INF) continue
          const b = WM[at(k + 1, j - 1)]
          if (b >= INF) continue
          if (a + b < best) best = a + b
        }
        if (best < INF) {
          const e = best + P.MLclosing + eMultiStem(P, RTYPE[type], sj1, si1)
          if (e < v) v = e
        }
      }
      V[row + (j - i)] = v
      // WM(i, j): one or more branches between i and j, unpaired bases at MLbase each
      let wm = INF
      if (v < INF) wm = v + eMultiStem(P, type, i > 0 ? S[i - 1] : -1, j + 1 < N ? S[j + 1] : -1)
      if (j - i > 1) {
        const left = WM[at(i + 1, j)]
        if (left < INF && left + P.MLbase < wm) wm = left + P.MLbase
      }
      const right = WM[row + (j - 1 - i)]
      if (right < INF && right + P.MLbase < wm) wm = right + P.MLbase
      for (let k = i + TURN + 2; k <= j - TURN - 1; k++) {
        const a = WM[row + (k - 1 - i)]
        if (a >= INF) continue
        const b = WM[at(k, j)]
        if (b >= INF) continue
        if (a + b < wm) wm = a + b
      }
      WM[row + (j - i)] = wm
    }

    // every window starting at i is now complete (all its rows i .. i + L - 1 are in the ring)
    if (i < windows) {
      const end = i + L - 1
      F[0] = 0
      for (let k = i; k <= end; k++) {
        let f = F[k - i]
        for (let a = i; a <= k - TURN - 1; a++) {
          const v = V[at(a, k)]
          if (v >= INF) continue
          const e = F[a - i] + v + eExterior(P, pt(a, k), a > i ? S[a - 1] : -1, k < end ? S[k + 1] : -1)
          if (e < f) f = e
        }
        F[k - i + 1] = f
      }
      energies[i] = F[L] / 100
      if (opts.onProgress && i % 256 === 0) opts.onProgress(windows - i, windows)
    }
  }
  return { window: L, energies }
}
