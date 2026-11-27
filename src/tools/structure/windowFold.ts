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
import rnaParams from './nnParams.rna.json' with { type: 'json' }
import dnaParams from './nnParams.dna.json' with { type: 'json' }

export type FoldMolecule = 'rna' | 'dna'

const INF = 10000000
const MAXLOOP = 30
const TURN = 3

interface RawParams {
  stack: number[][]
  hairpin: number[]
  bulge: number[]
  internal: number[]
  mismatchH: number[][][]
  mismatchI: number[][][]
  mismatch1nI: number[][][]
  mismatch23I: number[][][]
  mismatchM: number[][][]
  mismatchExt: number[][][]
  dangle5: number[][]
  dangle3: number[][]
  int11: number[][][][]
  int21: number[][][][][]
  int22: number[][][][][][]
  ninio: number
  maxNinio: number
  lxc: number
  MLbase: number
  MLclosing: number
  MLintern: number[]
  TerminalAU: number
  tetraloops: [string, number][]
  triloops: [string, number][]
  hexaloops: [string, number][]
}

interface Params {
  stack: Int32Array // [8][8]
  hairpin: Int32Array
  bulge: Int32Array
  internal: Int32Array
  mismatchH: Int32Array // [8][5][5]
  mismatchI: Int32Array
  mismatch1nI: Int32Array
  mismatch23I: Int32Array
  mismatchM: Int32Array
  mismatchExt: Int32Array
  dangle5: Int32Array // [8][5]
  dangle3: Int32Array
  int11: Int32Array // [8][8][5][5]
  int21: Int32Array // [8][8][5][5][5]
  int22: Int32Array // [8][8][5][5][5][5]
  ninio: number
  maxNinio: number
  lxc: number
  MLbase: number
  MLclosing: number
  MLintern: Int32Array
  TerminalAU: number
  tetra: Map<string, number>
  tri: Map<string, number>
  hexa: Map<string, number>
}

const flat = (a: unknown): Int32Array => Int32Array.from((a as number[]).flat(Infinity as 1) as number[])

function compile(raw: RawParams): Params {
  return {
    stack: flat(raw.stack),
    hairpin: Int32Array.from(raw.hairpin),
    bulge: Int32Array.from(raw.bulge),
    internal: Int32Array.from(raw.internal),
    mismatchH: flat(raw.mismatchH),
    mismatchI: flat(raw.mismatchI),
    mismatch1nI: flat(raw.mismatch1nI),
    mismatch23I: flat(raw.mismatch23I),
    mismatchM: flat(raw.mismatchM),
    mismatchExt: flat(raw.mismatchExt),
    dangle5: flat(raw.dangle5),
    dangle3: flat(raw.dangle3),
    int11: flat(raw.int11),
    int21: flat(raw.int21),
    int22: flat(raw.int22),
    ninio: raw.ninio,
    maxNinio: raw.maxNinio,
    lxc: raw.lxc,
    MLbase: raw.MLbase,
    MLclosing: raw.MLclosing,
    MLintern: Int32Array.from(raw.MLintern),
    TerminalAU: raw.TerminalAU,
    tetra: new Map(raw.tetraloops),
    tri: new Map(raw.triloops),
    hexa: new Map(raw.hexaloops),
  }
}

const compiled: Partial<Record<FoldMolecule, Params>> = {}
function paramsFor(molecule: FoldMolecule): Params {
  return (compiled[molecule] ??= compile((molecule === 'rna' ? rnaParams : dnaParams) as unknown as RawParams))
}

/** Base code as ViennaRNA encodes it: A 1, C 2, G 3, U/T 4, anything else 0 (pairs with nothing). */
function encode(c: number): number {
  switch (c | 32) {
    case 97: return 1 // a
    case 99: return 2 // c
    case 103: return 3 // g
    case 116: case 117: return 4 // t u
    default: return 0
  }
}

// Pair types: CG 1, GC 2, GU 3, UG 4, AU 5, UA 6 (0 = cannot pair). Index [5' base][3' base].
const PAIR = [
  [0, 0, 0, 0, 0],
  [0, 0, 0, 0, 5],
  [0, 0, 0, 1, 0],
  [0, 0, 2, 0, 3],
  [0, 6, 0, 4, 0],
]
const RTYPE = [0, 2, 1, 4, 3, 6, 5, 7]

/** The letters the special-hairpin tables are written in (RNA: U, DNA: T), upper case. */
export function foldAlphabet(sequence: string, molecule: FoldMolecule): string {
  const s = sequence.toUpperCase()
  return molecule === 'rna' ? s.replace(/T/g, 'U') : s.replace(/U/g, 'T')
}

const loopExtension = (P: Params, size: number) => Math.trunc(P.lxc * Math.log(size / 30))

function eHairpin(P: Params, size: number, type: number, si1: number, sj1: number, text: string, i: number): number {
  let e = size <= 30 ? P.hairpin[size] : P.hairpin[30] + loopExtension(P, size)
  if (size < 3) return e
  if (size === 4) {
    const t = P.tetra.get(text.substr(i, 6))
    if (t !== undefined) return t
  } else if (size === 6) {
    const t = P.hexa.get(text.substr(i, 8))
    if (t !== undefined) return t
  } else if (size === 3) {
    const t = P.tri.get(text.substr(i, 5))
    if (t !== undefined) return t
    return e + (type > 2 ? P.TerminalAU : 0)
  }
  e += P.mismatchH[type * 25 + si1 * 5 + sj1]
  return e
}

/** ViennaRNA E_IntLoop: loop closed by (i, j) of `type` outside and (p, q) inside, `type2` = type of (q, p). */
function eInterior(P: Params, n1: number, n2: number, type: number, type2: number, si1: number, sj1: number, sp1: number, sq1: number): number {
  const nl = n1 > n2 ? n1 : n2
  const ns = n1 > n2 ? n2 : n1
  if (nl === 0) return P.stack[type * 8 + type2]
  if (ns === 0) {
    let e = nl <= MAXLOOP ? P.bulge[nl] : P.bulge[30] + loopExtension(P, nl)
    if (nl === 1) e += P.stack[type * 8 + type2]
    else {
      if (type > 2) e += P.TerminalAU
      if (type2 > 2) e += P.TerminalAU
    }
    return e
  }
  if (ns === 1) {
    if (nl === 1) return P.int11[((type * 8 + type2) * 5 + si1) * 5 + sj1]
    if (nl === 2) {
      if (n1 === 1) return P.int21[(((type * 8 + type2) * 5 + si1) * 5 + sq1) * 5 + sj1]
      return P.int21[(((type2 * 8 + type) * 5 + sq1) * 5 + si1) * 5 + sp1]
    }
    let e = nl + 1 <= MAXLOOP ? P.internal[nl + 1] : P.internal[30] + loopExtension(P, nl + 1)
    e += Math.min(P.maxNinio, (nl - ns) * P.ninio)
    e += P.mismatch1nI[type * 25 + si1 * 5 + sj1] + P.mismatch1nI[type2 * 25 + sq1 * 5 + sp1]
    return e
  }
  if (ns === 2) {
    if (nl === 2) return P.int22[((((type * 8 + type2) * 5 + si1) * 5 + sp1) * 5 + sq1) * 5 + sj1]
    if (nl === 3) {
      let e = P.internal[5] + P.ninio
      e += P.mismatch23I[type * 25 + si1 * 5 + sj1] + P.mismatch23I[type2 * 25 + sq1 * 5 + sp1]
      return e
    }
  }
  const u = nl + ns
  let e = u <= MAXLOOP ? P.internal[u] : P.internal[30] + loopExtension(P, u)
  e += Math.min(P.maxNinio, (nl - ns) * P.ninio)
  e += P.mismatchI[type * 25 + si1 * 5 + sj1] + P.mismatchI[type2 * 25 + sq1 * 5 + sp1]
  return e
}

/** Dangles / terminal mismatch of a helix end; -1 = no neighbouring base. */
function eStemEnd(P: Params, mismatch: Int32Array, type: number, si1: number, sj1: number): number {
  let e = 0
  if (si1 >= 0 && sj1 >= 0) e += mismatch[type * 25 + si1 * 5 + sj1]
  else if (si1 >= 0) e += P.dangle5[type * 5 + si1]
  else if (sj1 >= 0) e += P.dangle3[type * 5 + sj1]
  if (type > 2) e += P.TerminalAU
  return e
}
const eExterior = (P: Params, type: number, si1: number, sj1: number) => eStemEnd(P, P.mismatchExt, type, si1, sj1)
const eMultiStem = (P: Params, type: number, si1: number, sj1: number) => eStemEnd(P, P.mismatchM, type, si1, sj1) + P.MLintern[type]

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
