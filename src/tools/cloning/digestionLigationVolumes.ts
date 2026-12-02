// The pipetting volumes of a one-pot digestion-ligation (Golden Gate): how much of every DNA piece and of the enzyme mix goes into the tube.
// A piece is asked for in fmol (molecules, so every piece is present in the same ratio however long it is); its mass follows from its length and its
// volume from the concentration of its stock. Pure arithmetic with no knowledge of any assembly system: the Modular cloning window supplies the
// pieces (goldengate/reactionPieces.ts), and the spreadsheet export writes the same numbers (one definition).
// Written 2026-12-02 after the lab's calculation sheet (backbone 25 fmol, every insert 50 fmol, 10 uL, volumes rounded to 0.1 uL with a floor of 0.2 uL);
// the sheet itself was recomputed with an independent spreadsheet engine on random inputs (dev/golden-gate/digestion-ligation-volumes-verify-independent.py).

/** Mass of one fmol of double-stranded DNA per base pair, in ng: 660 g/mol per bp x 1e-15 mol x 1e9 ng/g. */
export const NG_PER_FMOL_PER_BP = 660e-6

export interface DnaPiece {
  id: string
  name: string
  /** Length of the plasmid or PCR product as it is in the tube, in bp. */
  bp: number
  /** Concentration of the stock, in ng/uL. */
  concNgPerUl: number
  role: 'backbone' | 'insert'
}

export interface EnzymeStock {
  name: string
  /** Units of the enzyme in the reaction (not scaled with the volume). */
  unitsPerReaction: number
  stockUnitsPerUl: number
  /** An activator that goes with the enzyme, in uL per reaction. */
  activator?: { name: string; ul: number }
}

export interface ReactionSettings {
  totalUl: number
  backboneFmol: number
  insertFmol: number
  /** Volumes are rounded to a multiple of this (uL); 0 = no rounding. */
  stepUl: number
  /** The smallest volume that is pipetted (uL): a calculated volume below it is raised to it. */
  minUl: number
  /** The ligase buffer: final concentration in the reaction and concentration of the stock (both in X). */
  bufferFinalX: number
  bufferStockX: number
  /** The ligase: cohesive end units (CEU) in the reaction, stock in Weiss units per uL, CEU per Weiss unit. */
  ligaseCeuPerReaction: number
  ligaseStockWeissPerUl: number
  ceuPerWeissUnit: number
  enzyme: EnzymeStock
}

export const BSAI_HFV2: EnzymeStock = { name: 'BsaI-HFv2', unitsPerReaction: 5, stockUnitsPerUl: 20 }
export const PAQCI: EnzymeStock = { name: 'PaqCI', unitsPerReaction: 5, stockUnitsPerUl: 10, activator: { name: 'PaqCI activator', ul: 0.125 } }

/** The stock of an enzyme the lab sheet names, by the name a system gives it (BsaI, also as BsaI-HFv2, the name of the tube; PaqCI and its other name AarI); undefined for every other (Eco31I, BsmBI ...): no vendor value is written down that is not known from a source. */
export const knownEnzymeStock = (enzymeName: string): EnzymeStock | undefined => {
  const key = enzymeName.trim().toLowerCase()
  return key === 'bsai' || key === 'bsai-hfv2' ? BSAI_HFV2 : key === 'paqci' || key === 'aari' ? PAQCI : undefined
}

export const DEFAULT_REACTION: ReactionSettings = {
  totalUl: 10,
  backboneFmol: 25,
  insertFmol: 50,
  stepUl: 0.1,
  minUl: 0.2,
  bufferFinalX: 1,
  bufferStockX: 10,
  // The volumes of the lab protocol this follows (0.2 uL of ligase in 10 uL) are those of a ligase of 30 Weiss U/uL (stated 2026-12-02; the sheet itself labels 5): 0.2 uL of it is 6 Weiss units, 1200 CEU.
  // A stock another than 30 changes the ligase volume by itself, and the amount in the reaction stays what the user set.
  ligaseCeuPerReaction: 1200,
  ligaseStockWeissPerUl: 30,
  ceuPerWeissUnit: 200,
  enzyme: BSAI_HFV2,
}

/** Concentration assumed for a stock until the user states it, in ng/uL. */
export const DEFAULT_CONC_NG_PER_UL = 100

export interface PieceVolume {
  piece: DnaPiece
  /** The amount asked for, in fmol. */
  fmol: number
  ng: number
  /** The volume that carries `ng` (unrounded); null where the length or the concentration is not a positive number. */
  ul: number | null
  /** The volume to pipette: `ul` rounded to the step and not below the floor. */
  pipetteUl: number | null
  /** The amount of DNA the pipetted volume carries, in fmol. */
  pipetteFmol: number | null
  /** True where the floor raised the volume. */
  raisedToFloor: boolean
}

export interface MixLine {
  key: 'buffer' | 'ligase' | 'enzyme' | 'activator'
  label: string
  ul: number
}

export interface DigestionLigation {
  rows: PieceVolume[]
  mix: MixLine[]
  /** Sum of the pipetted DNA volumes; null while a row has no volume. */
  dnaUl: number | null
  /** What is left of the total volume for water; negative where the pieces and the mix do not fit. Null while a row has no volume. */
  waterUl: number | null
  totalUl: number
  /** True where the pieces and the mix are more than the total volume. */
  overfull: boolean
}

/** Removes the noise of floating point (1.1000000000000001) from a volume. */
const clean = (x: number): number => Number(x.toFixed(6))

/** `ul` as a multiple of `step`, the half rounded up (a step of 0 leaves it as it is). */
export const roundToStep = (ul: number, step: number): number => (step > 0 ? clean(Math.round(ul / step + 1e-9) * step) : ul)

const usable = (x: number): boolean => Number.isFinite(x) && x > 0

export function digestionLigation(pieces: readonly DnaPiece[], s: ReactionSettings = DEFAULT_REACTION): DigestionLigation {
  const rows: PieceVolume[] = pieces.map((piece) => {
    const fmol = piece.role === 'backbone' ? s.backboneFmol : s.insertFmol
    const ng = fmol * piece.bp * NG_PER_FMOL_PER_BP
    if (!usable(piece.bp) || !usable(piece.concNgPerUl)) return { piece, fmol, ng, ul: null, pipetteUl: null, pipetteFmol: null, raisedToFloor: false }
    const ul = ng / piece.concNgPerUl
    const rounded = roundToStep(ul, s.stepUl)
    const pipetteUl = Math.max(s.minUl, rounded)
    return { piece, fmol, ng, ul, pipetteUl, pipetteFmol: (pipetteUl * piece.concNgPerUl) / (piece.bp * NG_PER_FMOL_PER_BP), raisedToFloor: rounded < s.minUl }
  })
  const mix: MixLine[] = [
    { key: 'buffer', label: `T4 DNA ligase buffer (${s.bufferStockX}X)`, ul: clean((s.totalUl * s.bufferFinalX) / s.bufferStockX) },
    { key: 'ligase', label: `T4 DNA ligase (${s.ligaseStockWeissPerUl} Weiss U/µL)`, ul: clean(s.ligaseCeuPerReaction / (s.ligaseStockWeissPerUl * s.ceuPerWeissUnit)) },
    { key: 'enzyme', label: `${s.enzyme.name} (${s.enzyme.stockUnitsPerUl} U/µL)`, ul: clean(s.enzyme.unitsPerReaction / s.enzyme.stockUnitsPerUl) },
  ]
  if (s.enzyme.activator) mix.push({ key: 'activator', label: s.enzyme.activator.name, ul: s.enzyme.activator.ul })
  const complete = rows.every((r) => r.pipetteUl !== null)
  const dnaUl = complete ? clean(rows.reduce((sum, r) => sum + (r.pipetteUl as number), 0)) : null
  const waterUl = dnaUl === null ? null : clean(s.totalUl - mix.reduce((sum, m) => sum + m.ul, 0) - dnaUl)
  return { rows, mix, dnaUl, waterUl, totalUl: s.totalUl, overfull: waterUl !== null && waterUl < 0 }
}
