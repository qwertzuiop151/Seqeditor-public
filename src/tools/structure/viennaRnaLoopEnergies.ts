// The nearest-neighbour energy model of ViennaRNA (RNAfold's default: 37 C, dangles on both sides of every helix "-d2", special
// tetra-/tri-/hexaloops, interior loops up to 30 unpaired bases, minimum hairpin 3, GU pairs allowed), as ONE definition for every
// folding calculation of the app: the window profile (windowFold.ts, "Local structure") and the single-sequence folding of the RNA
// folding module (src/tools/rnafold/). Loop energies follow ViennaRNA's E_Hairpin / E_IntLoop / E_ExtLoop / E_MLstem term by term (all
// in dcal/mol, as integers like ViennaRNA's MFE code); the tables are exported from ViennaRNA itself
// (dev/structure-profile/export-viennarna-nearest-neighbour-parameters.py -> nnParams.<set>.json).
//
// The Boltzmann side (partition function) lives here as well, because it is the same model seen through exp(-E/kT): every loop weight
// is exp(-E/kT) of the SAME energy (at 37 C the integer one; at another temperature the exact rescaled one, see below), with the two places where ViennaRNA's partition function differs from its MFE code:
// (1) the logarithmic extension of hairpins longer than 30 is not truncated to an integer (`eHairpin(..., exact)`), (2) the dangling-end
// and terminal-mismatch tables of multiloops and the exterior loop pass through ViennaRNA's smoothing function (`smoothStemEnergy`),
// which turns an energy of exactly 0 into a slight stabilisation of 1.698 dcal/mol.
//
// Temperature (RNAfold -T): every free energy of the tables is measured at 37 C; at another temperature T ViennaRNA rescales each table entry and
// term with its enthalpy H (nnParams.<set>.enthalpies.json, exported from ViennaRNA's own parameter file by the same script):
// G(T) = H - (H - G37) * (T + 273.15) / (37 + 273.15) (its RESCALE_dG), the logarithmic loop extension as lxc37 * (T + 273.15) / 310.15, and kT =
// (T + 273.15) * 1.98717 cal/mol. Two parameter sets per temperature, as in ViennaRNA (params.c): the MFE side (`paramsFor`, ViennaRNA's
// get_scaled_params) truncates every rescaled value to an integer towards zero and clamps dangles and multiloop/exterior mismatches to <= 0; the
// partition function side (`boltzmannParamsFor`, get_scaled_exp_params with its default pf_smooth = 1) keeps the exact, non-integer values and
// passes the raw dangles and mismatches through the smoothing function instead of clamping them. At 37 C both are the integer tables of the
// JSON themselves (the same objects as before temperatures were added), so every result at 37 C is unchanged, the window profile included.
// The temperatures for which this was checked against ViennaRNA are MIN_FOLD_TEMPERATURE .. MAX_FOLD_TEMPERATURE; others are refused.
import rnaParams from './nnParams.rna.json' with { type: 'json' }
import dnaParams from './nnParams.dna.json' with { type: 'json' }
import rnaEnthalpies from './nnParams.rna.enthalpies.json' with { type: 'json' }
import dnaEnthalpies from './nnParams.dna.enthalpies.json' with { type: 'json' }

export type FoldMolecule = 'rna' | 'dna'

export const INF = 10000000
export const MAXLOOP = 30
export const TURN = 3

export interface RawParams {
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

/** A table of energies in dcal/mol: integers (Int32Array) on the MFE side and at 37 C, exact values (Float64Array) in the partition function at another temperature. */
export type EnergyTable = Int32Array | Float64Array

export interface Params {
  stack: EnergyTable // [8][8]
  hairpin: EnergyTable
  bulge: EnergyTable
  internal: EnergyTable
  mismatchH: EnergyTable // [8][5][5]
  mismatchI: EnergyTable
  mismatch1nI: EnergyTable
  mismatch23I: EnergyTable
  mismatchM: EnergyTable
  mismatchExt: EnergyTable
  dangle5: EnergyTable // [8][5]
  dangle3: EnergyTable
  int11: EnergyTable // [8][8][5][5]
  int21: EnergyTable // [8][8][5][5][5]
  int22: EnergyTable // [8][8][5][5][5][5]
  ninio: number
  maxNinio: number
  lxc: number
  MLbase: number
  MLclosing: number
  MLintern: EnergyTable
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
/** The integer tables at 37 C, exactly as exported (one object per parameter set for the life of the program). */
function paramsAt37(molecule: FoldMolecule): Params {
  return (compiled[molecule] ??= compile((molecule === 'rna' ? rnaParams : dnaParams) as unknown as RawParams))
}

/** The temperature the tables were measured at and the default of every folding calculation, in degrees Celsius. */
export const MODEL_TEMPERATURE_CELSIUS = 37
/** 0 degrees C in Kelvin, as ViennaRNA (K0). */
export const KELVIN_AT_ZERO_CELSIUS = 273.15
/**
 * The range of temperatures (degrees C) the rescaling was checked for against ViennaRNA 2.7.2 (dev/rnafold/rnafold-temperature-against-viennarna-gate.mjs:
 * MFE, partition function, pair probabilities, centroid, MEA and structure evaluation at its edges and inside); a folding calculation outside it is refused.
 */
export const MIN_FOLD_TEMPERATURE = -10
export const MAX_FOLD_TEMPERATURE = 110

/** The temperature of a calculation in degrees C (default 37); throws on a value that is not a number or lies outside the checked range. */
export function foldTemperature(temperature: number | undefined): number {
  if (temperature === undefined) return MODEL_TEMPERATURE_CELSIUS
  if (typeof temperature !== 'number' || !Number.isFinite(temperature) || temperature < MIN_FOLD_TEMPERATURE || temperature > MAX_FOLD_TEMPERATURE) {
    throw new Error(`The folding temperature must be a number from ${MIN_FOLD_TEMPERATURE} to ${MAX_FOLD_TEMPERATURE} °C; the value given is ${String(temperature)}.`)
  }
  return temperature
}

/** ViennaRNA's RESCALE_dG: the free energy at the temperature ratio tt = (T + 273.15) / (37 + 273.15) from the free energy at 37 C and the enthalpy (dcal/mol). */
export const rescaleFreeEnergy = (g37: number, enthalpy: number, tt: number): number => enthalpy - (enthalpy - g37) * tt

const enthalpyTables: Partial<Record<FoldMolecule, Params>> = {}
/** The enthalpy of every value of the 37 C tables, in the same layout (lxc and maxNinio have none: lxc scales with T itself, maxNinio is fixed). */
function enthalpiesOf(molecule: FoldMolecule): Params {
  return (enthalpyTables[molecule] ??= compile({ ...((molecule === 'rna' ? rnaEnthalpies : dnaEnthalpies) as unknown as RawParams), lxc: 0, maxNinio: 0 }))
}

// tables rescaled entry by entry; the four of ViennaRNA's MFE side that are clamped to <= 0 after rescaling (params.c: "must be <= 0")
const RESCALED_TABLES = ['stack', 'hairpin', 'bulge', 'internal', 'mismatchH', 'mismatchI', 'mismatch1nI', 'mismatch23I', 'int11', 'int21', 'int22', 'MLintern'] as const
const CLAMPED_TABLES = ['mismatchM', 'mismatchExt', 'dangle5', 'dangle3'] as const
const RESCALED_TERMS = ['ninio', 'MLbase', 'MLclosing', 'TerminalAU'] as const
const SPECIAL_HAIRPINS = ['tetra', 'tri', 'hexa'] as const

/**
 * The parameter set at `temperature` (not 37 C): `exact` false gives ViennaRNA's MFE parameters (every rescaled value truncated to an integer towards
 * zero, as its assignment of a double to an int; dangles and multiloop/exterior mismatches clamped to <= 0), `exact` true its partition function
 * parameters (no truncation, no clamping: the smoothing of smoothedStemTablesFor takes the raw values).
 */
function rescaledParams(molecule: FoldMolecule, temperature: number, exact: boolean): Params {
  const base = paramsAt37(molecule)
  const H = enthalpiesOf(molecule)
  const tt = (temperature + KELVIN_AT_ZERO_CELSIUS) / (MODEL_TEMPERATURE_CELSIUS + KELVIN_AT_ZERO_CELSIUS)
  const value = (g37: number, h: number) => (exact ? rescaleFreeEnergy(g37, h, tt) : Math.trunc(rescaleFreeEnergy(g37, h, tt)))
  const table = (g37: EnergyTable, h: EnergyTable, clamp: boolean): EnergyTable => {
    const out = exact ? new Float64Array(g37.length) : new Int32Array(g37.length)
    for (let k = 0; k < g37.length; k++) {
      const v = value(g37[k], h[k])
      out[k] = clamp && !exact && v > 0 ? 0 : v
    }
    return out
  }
  const P: Params = { ...base }
  for (const key of RESCALED_TABLES) P[key] = table(base[key], H[key], false)
  for (const key of CLAMPED_TABLES) P[key] = table(base[key], H[key], true)
  for (const key of RESCALED_TERMS) P[key] = value(base[key], H[key])
  for (const key of SPECIAL_HAIRPINS) P[key] = new Map(Array.from(base[key], ([loop, g37]) => [loop, value(g37, H[key].get(loop) as number)]))
  P.lxc = base.lxc * tt
  return P
}

// parameter sets at temperatures other than 37 C, a few per process (a worker folds at one temperature; tests at several)
const RESCALED_CACHE_SIZE = 12
const rescaledCache = new Map<string, Params>()
function cachedRescaled(molecule: FoldMolecule, temperature: number, exact: boolean): Params {
  const key = `${molecule} ${temperature} ${exact ? 'exact' : 'integer'}`
  let P = rescaledCache.get(key)
  if (!P) {
    P = rescaledParams(molecule, temperature, exact)
    if (rescaledCache.size >= RESCALED_CACHE_SIZE) rescaledCache.delete(rescaledCache.keys().next().value as string)
    rescaledCache.set(key, P)
  }
  return P
}

/** The parameters of the minimum free energy and of the evaluation of a structure (integers, ViennaRNA's vrna_param_t) at `temperature` degrees C (default 37). */
export function paramsFor(molecule: FoldMolecule, temperature?: number): Params {
  const T = foldTemperature(temperature)
  return T === MODEL_TEMPERATURE_CELSIUS ? paramsAt37(molecule) : cachedRescaled(molecule, T, false)
}

/** The energies the partition function weighs at `temperature` (ViennaRNA's vrna_exp_param_t before exp()): not truncated; at 37 C the integer tables of `paramsFor`. */
export function boltzmannParamsFor(molecule: FoldMolecule, temperature?: number): Params {
  const T = foldTemperature(temperature)
  return T === MODEL_TEMPERATURE_CELSIUS ? paramsAt37(molecule) : cachedRescaled(molecule, T, true)
}

/** Base code as ViennaRNA encodes it: A 1, C 2, G 3, U/T 4, anything else 0 (pairs with nothing). */
export function encode(c: number): number {
  switch (c | 32) {
    case 97: return 1 // a
    case 99: return 2 // c
    case 103: return 3 // g
    case 116: case 117: return 4 // t u
    default: return 0
  }
}

// Pair types: CG 1, GC 2, GU 3, UG 4, AU 5, UA 6 (0 = cannot pair). Index [5' base][3' base].
export const PAIR = [
  [0, 0, 0, 0, 0],
  [0, 0, 0, 0, 5],
  [0, 0, 0, 1, 0],
  [0, 0, 2, 0, 3],
  [0, 6, 0, 4, 0],
]
export const RTYPE = [0, 2, 1, 4, 3, 6, 5, 7]

/** The letters the special-hairpin tables are written in (RNA: U, DNA: T), upper case. */
export function foldAlphabet(sequence: string, molecule: FoldMolecule): string {
  const s = sequence.toUpperCase()
  return molecule === 'rna' ? s.replace(/T/g, 'U') : s.replace(/U/g, 'T')
}

/** The logarithmic extension of loops longer than 30. ViennaRNA's MFE code truncates it to an integer; its partition function does not (`exact`). */
const loopExtension = (P: Params, size: number, exact = false) => (exact ? P.lxc * Math.log(size / 30) : Math.trunc(P.lxc * Math.log(size / 30)))

export function eHairpin(P: Params, size: number, type: number, si1: number, sj1: number, text: string, i: number, exact = false): number {
  let e = size <= 30 ? P.hairpin[size] : P.hairpin[30] + loopExtension(P, size, exact)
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
export function eInterior(P: Params, n1: number, n2: number, type: number, type2: number, si1: number, sj1: number, sp1: number, sq1: number): number {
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
export function eStemEnd(P: Params, mismatch: EnergyTable, type: number, si1: number, sj1: number): number {
  let e = 0
  if (si1 >= 0 && sj1 >= 0) e += mismatch[type * 25 + si1 * 5 + sj1]
  else if (si1 >= 0) e += P.dangle5[type * 5 + si1]
  else if (sj1 >= 0) e += P.dangle3[type * 5 + sj1]
  if (type > 2) e += P.TerminalAU
  return e
}
export const eExterior = (P: Params, type: number, si1: number, sj1: number) => eStemEnd(P, P.mismatchExt, type, si1, sj1)
export const eMultiStem = (P: Params, type: number, si1: number, sj1: number) => eStemEnd(P, P.mismatchM, type, si1, sj1) + P.MLintern[type]

// ---------------------------------------------------------------------------------------------------------------------------------
// Boltzmann side
// ---------------------------------------------------------------------------------------------------------------------------------

/** ViennaRNA's gas constant in cal/(K mol) (with KELVIN_AT_ZERO_CELSIUS and MODEL_TEMPERATURE_CELSIUS above). */
export const GAS_CONSTANT = 1.98717
/** kT in dcal/mol at `temperature` degrees C (ViennaRNA: kT = (T + 273.15) * 1.98717 cal/mol, energies in dcal/mol). */
export const kTdcal = (temperature: number = MODEL_TEMPERATURE_CELSIUS): number => ((temperature + KELVIN_AT_ZERO_CELSIUS) * GAS_CONSTANT) / 10
/** kT in dcal/mol at 37 C. */
export const KT_DCAL = kTdcal(MODEL_TEMPERATURE_CELSIUS)
/** kT in kcal/mol at 37 C. */
export const KT_KCAL = (KT_DCAL * 10) / 1000

/** The Boltzmann weight exp(-E/kT) of an energy in dcal/mol. */
export const boltzmann = (dcal: number): number => Math.exp(-dcal / KT_DCAL)

/**
 * ViennaRNA's smoothing of the dangling-end and terminal-mismatch energies of the partition function (params.c, SMOOTH with pf_smooth = 1,
 * its default): dangling ends are never destabilising, and the step at 0 is rounded off. Takes the raw table energy in dcal/mol (at 37 C <= 0; at another temperature it can be positive, and above 12.28 it counts 0) and
 * returns the energy the partition function uses; a table value of exactly 0 becomes about -1.698 dcal/mol, values below -9 are unchanged.
 */
export function smoothStemEnergy(dcal: number): number {
  const x = -dcal
  const SCALE = 10
  if (x / SCALE < -1.2283697) return 0
  if (x / SCALE > 0.8660254) return -x
  const s = Math.sin(x / SCALE - 0.34242663) + 1
  return -(SCALE * 0.38490018 * s * s)
}

/** The stem-end tables as the partition function sees them (smoothed), same layout as in `Params`. */
export interface SmoothedStemTables {
  dangle5: Float64Array
  dangle3: Float64Array
  mismatchM: Float64Array
  mismatchExt: Float64Array
}

/** The smoothed stem-end tables of the partition function at `temperature` (default 37), from the raw (unclamped) energies of boltzmannParamsFor. */
const smoothedCache = new Map<Params, SmoothedStemTables>()
export function smoothedStemTablesFor(molecule: FoldMolecule, temperature?: number): SmoothedStemTables {
  const P = boltzmannParamsFor(molecule, temperature)
  let tables = smoothedCache.get(P)
  if (!tables) {
    const sm = (a: EnergyTable) => Float64Array.from(a, smoothStemEnergy)
    tables = { dangle5: sm(P.dangle5), dangle3: sm(P.dangle3), mismatchM: sm(P.mismatchM), mismatchExt: sm(P.mismatchExt) }
    if (smoothedCache.size >= RESCALED_CACHE_SIZE + 2) smoothedCache.delete(smoothedCache.keys().next().value as Params)
    smoothedCache.set(P, tables)
  }
  return tables
}

/** Energy (dcal/mol, not an integer) of a helix end in the partition function: like `eStemEnd` with the smoothed tables. */
export function eStemEndSmoothed(P: Params, mismatch: Float64Array, d5: Float64Array, d3: Float64Array, type: number, si1: number, sj1: number): number {
  let e = 0
  if (si1 >= 0 && sj1 >= 0) e += mismatch[type * 25 + si1 * 5 + sj1]
  else if (si1 >= 0) e += d5[type * 5 + si1]
  else if (sj1 >= 0) e += d3[type * 5 + sj1]
  if (type > 2) e += P.TerminalAU
  return e
}
