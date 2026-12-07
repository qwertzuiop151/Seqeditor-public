// Minimum free energy (MFE) secondary structure of ONE sequence, the calculation of ViennaRNA's RNAfold without the partition function
// (Zuker and Stiegler 1981 recursion, energies of ViennaRNA's default model from ../structure/viennaRnaLoopEnergies.ts), with the
// traceback that the window profile of "Local structure" (windowFold.ts) does not need. The recursion is the one of windowFold.ts filled
// for the single window that is the whole sequence; both use the same loop energies, and the tests tie the two together.
//
// Matrices (triangular, 0-based, i < j): V(i, j) energy of the best structure on i..j that contains the pair (i, j); WM(i, j) best energy
// of a multiloop segment i..j holding at least one stem, unpaired bases at the multiloop base cost; F(t) best exterior-loop energy of the
// first t bases. Dangling ends and terminal mismatches of every helix use the neighbouring bases whether paired or not (RNAfold -d2),
// at the sequence ends only the existing neighbour counts.
//
// noLonelyPairs (RNAfold --noLP): ViennaRNA's mfe.c keeps a second matrix CC(i, j) and defines V(i, j) = stack of (i, j) on the best
// closed structure CC(i+1, j-1) of its inner neighbour, CC(i, j) = min(loop energy closed by (i, j), V(i, j)); loops, multiloop stems and the
// exterior loop read V, so every helix has at least two pairs. Pairs that can only form isolated are removed beforehand (foldInput.ts).
//
// options.temperature (degrees C, default 37, RNAfold -T) selects ViennaRNA's MFE parameters at that temperature (integers, paramsFor); the
// recursion is the same at every temperature.
import * as energies from '../structure/viennaRnaLoopEnergies'
import { pairTableToDotBracket, prepareSequence, type FoldOptions, type FoldProgress } from './foldInput'

// module-local bindings of the shared energy model (the same objects): an engine folds a constant of the own module, a binding imported from another module is read through a cell in the hot loops
const { INF, MAXLOOP, TURN, RTYPE, paramsFor, eHairpin, eInterior, eExterior, eMultiStem } = energies

export interface MfeResult {
  /** MFE in kcal/mol (0 for the open chain). */
  energy: number
  /** MFE in dcal/mol, the integer ViennaRNA's calculation works in. */
  energyDcal: number
  /** Partner of every base (0-based) or -1. */
  partner: Int32Array
  /** Structure in dot-bracket notation. */
  dotBracket: string
}

export function foldMinimumFreeEnergy(sequence: string, options: FoldOptions = {}, onProgress?: FoldProgress): MfeResult {
  const P = paramsFor(options.molecule ?? 'rna', options.temperature)
  const noLP = !!options.noLonelyPairs
  const seq = prepareSequence(sequence, options)
  const { n, S, text, rowStart } = seq
  if (n === 0) return { energy: 0, energyDcal: 0, partner: new Int32Array(0), dotBracket: '' }
  const at = (i: number, j: number) => rowStart[i] + (j - i)

  const V = new Int32Array(seq.triangularSize).fill(INF)
  const WM = new Int32Array(seq.triangularSize).fill(INF)
  const CC = noLP ? new Int32Array(seq.triangularSize).fill(INF) : V

  // closing energy of a loop closed by (i, j), excluding the stack on the inner neighbour of --noLP
  const loopCore = (i: number, j: number, type: number): number => {
    const si1 = S[i + 1]
    const sj1 = S[j - 1]
    let v = eHairpin(P, j - i - 1, type, si1, sj1, text, i)
    const pMax = Math.min(i + MAXLOOP + 1, j - TURN - 2)
    for (let p = i + 1; p <= pMax; p++) {
      const u1 = p - i - 1
      const qMin = Math.max(j - (MAXLOOP - u1) - 1, p + TURN + 1)
      for (let q = j - 1; q >= qMin; q--) {
        const inner = V[at(p, q)]
        if (inner >= INF) continue
        const e = eInterior(P, u1, j - q - 1, type, RTYPE[seq.pairType(p, q)], si1, sj1, S[p - 1], S[q + 1]) + inner
        if (e < v) v = e
      }
    }
    let best = INF
    for (let k = i + TURN + 2; k <= j - TURN - 2; k++) {
      const a = WM[at(i + 1, k)]
      if (a >= INF) continue
      const b = WM[at(k + 1, j - 1)]
      if (b >= INF) continue
      if (a + b < best) best = a + b
    }
    if (best < INF) {
      const e = best + P.MLclosing + eMultiStem(P, RTYPE[type], S[j - 1], S[i + 1])
      if (e < v) v = e
    }
    return v
  }
  const stackOnInner = (i: number, j: number, type: number): number => {
    const inner = CC[at(i + 1, j - 1)]
    if (inner >= INF) return INF
    return inner + eInterior(P, 0, 0, type, RTYPE[seq.pairType(i + 1, j - 1)], 0, 0, 0, 0)
  }

  for (let i = n - 1; i >= 0; i--) {
    for (let j = i + 1; j < n; j++) {
      const type = seq.allowedType(i, j)
      let v = INF
      if (type) {
        const core = loopCore(i, j, type)
        if (noLP) {
          const stacked = stackOnInner(i, j, type)
          v = stacked
          CC[at(i, j)] = Math.min(core, stacked)
        } else v = core
      }
      V[at(i, j)] = v
      let wm = INF
      if (v < INF) wm = v + eMultiStem(P, type, i > 0 ? S[i - 1] : -1, j + 1 < n ? S[j + 1] : -1)
      if (j - i > 1) {
        const left = WM[at(i + 1, j)]
        if (left < INF && left + P.MLbase < wm) wm = left + P.MLbase
      }
      const right = WM[at(i, j - 1)]
      if (right < INF && right + P.MLbase < wm) wm = right + P.MLbase
      for (let k = i + TURN + 2; k <= j - TURN - 1; k++) {
        const a = WM[at(i, k - 1)]
        if (a >= INF) continue
        const b = WM[at(k, j)]
        if (b >= INF) continue
        if (a + b < wm) wm = a + b
      }
      WM[at(i, j)] = wm
    }
    if (onProgress && (i & 15) === 0) onProgress(n - i, n)
  }

  // exterior loop: F[t] = best energy of the first t bases
  const F = new Int32Array(n + 1)
  const extEnergy = (a: number, k: number) => eExterior(P, seq.pairType(a, k), a > 0 ? S[a - 1] : -1, k < n - 1 ? S[k + 1] : -1)
  for (let k = 0; k < n; k++) {
    let f = F[k]
    for (let a = 0; a <= k - TURN - 1; a++) {
      const v = V[at(a, k)]
      if (v >= INF) continue
      const e = F[a] + v + extEnergy(a, k)
      if (e < f) f = e
    }
    F[k + 1] = f
  }

  // traceback with an explicit stack of tasks
  const partner = new Int32Array(n).fill(-1)
  const pair = (i: number, j: number) => {
    partner[i] = j
    partner[j] = i
  }
  const EXT = 0 // first t bases of the exterior loop
  const CORE = 1 // pair (i, j) is set, decompose the loop it closes
  const AFTER = 2 // pair (i, j) is set, its energy is V(i, j)
  const CLOSED = 3 // pair (i, j) is set, its energy is CC(i, j) (--noLP)
  const SEG = 4 // multiloop segment i..j
  const tasks: number[] = [EXT, n, 0]
  while (tasks.length) {
    const b = tasks.pop() as number
    const a = tasks.pop() as number
    const kind = tasks.pop() as number
    if (kind === EXT) {
      const t = a
      if (t <= 0) continue
      if (F[t] === F[t - 1]) {
        tasks.push(EXT, t - 1, 0)
        continue
      }
      const k = t - 1
      let found = false
      for (let s = 0; s <= k - TURN - 1; s++) {
        const v = V[at(s, k)]
        if (v >= INF) continue
        if (F[s] + v + extEnergy(s, k) === F[t]) {
          pair(s, k)
          tasks.push(AFTER, s, k)
          tasks.push(EXT, s, 0)
          found = true
          break
        }
      }
      if (!found) throw new Error('Traceback of the exterior loop found no decomposition.')
    } else if (kind === AFTER) {
      const i = a
      const j = b
      if (noLP) {
        pair(i + 1, j - 1)
        tasks.push(CLOSED, i + 1, j - 1)
      } else tasks.push(CORE, i, j)
    } else if (kind === CLOSED) {
      const i = a
      const j = b
      if (V[at(i, j)] < INF && V[at(i, j)] === CC[at(i, j)]) tasks.push(AFTER, i, j)
      else tasks.push(CORE, i, j)
    } else if (kind === CORE) {
      const i = a
      const j = b
      const target = CC[at(i, j)] // CC is V itself without --noLP
      const type = seq.pairType(i, j)
      const si1 = S[i + 1]
      const sj1 = S[j - 1]
      if (eHairpin(P, j - i - 1, type, si1, sj1, text, i) === target) continue
      let done = false
      const pMax = Math.min(i + MAXLOOP + 1, j - TURN - 2)
      for (let p = i + 1; p <= pMax && !done; p++) {
        const u1 = p - i - 1
        const qMin = Math.max(j - (MAXLOOP - u1) - 1, p + TURN + 1)
        for (let q = j - 1; q >= qMin; q--) {
          const inner = V[at(p, q)]
          if (inner >= INF) continue
          if (eInterior(P, u1, j - q - 1, type, RTYPE[seq.pairType(p, q)], si1, sj1, S[p - 1], S[q + 1]) + inner === target) {
            pair(p, q)
            tasks.push(AFTER, p, q)
            done = true
            break
          }
        }
      }
      if (done) continue
      const closing = P.MLclosing + eMultiStem(P, RTYPE[type], sj1, si1)
      for (let k = i + TURN + 2; k <= j - TURN - 2; k++) {
        const x = WM[at(i + 1, k)]
        const y = WM[at(k + 1, j - 1)]
        if (x >= INF || y >= INF) continue
        if (x + y + closing === target) {
          tasks.push(SEG, i + 1, k)
          tasks.push(SEG, k + 1, j - 1)
          done = true
          break
        }
      }
      if (!done) throw new Error(`Traceback found no decomposition of the loop closed by ${i + 1}-${j + 1}.`)
    } else {
      // SEG: multiloop segment a..b
      const i = a
      const j = b
      const w = WM[at(i, j)]
      const v = V[at(i, j)]
      if (v < INF && v + eMultiStem(P, seq.pairType(i, j), i > 0 ? S[i - 1] : -1, j + 1 < n ? S[j + 1] : -1) === w) {
        pair(i, j)
        tasks.push(AFTER, i, j)
        continue
      }
      if (j - i > 1 && WM[at(i + 1, j)] < INF && WM[at(i + 1, j)] + P.MLbase === w) {
        tasks.push(SEG, i + 1, j)
        continue
      }
      if (WM[at(i, j - 1)] < INF && WM[at(i, j - 1)] + P.MLbase === w) {
        tasks.push(SEG, i, j - 1)
        continue
      }
      let found = false
      for (let k = i + TURN + 2; k <= j - TURN - 1; k++) {
        const x = WM[at(i, k - 1)]
        const y = WM[at(k, j)]
        if (x >= INF || y >= INF) continue
        if (x + y === w) {
          tasks.push(SEG, i, k - 1)
          tasks.push(SEG, k, j)
          found = true
          break
        }
      }
      if (!found) throw new Error(`Traceback found no decomposition of the multiloop segment ${i + 1}..${j + 1}.`)
    }
  }
  return { energy: F[n] / 100, energyDcal: F[n], partner, dotBracket: pairTableToDotBracket(partner) }
}
