// The settings of the reaction the user may change (total volume, the amounts in fmol, the rounding, the buffer, the ligase, the enzyme and its stock), kept as the CHANGES from the defaults of
// cloning/digestionLigationVolumes.ts: what the user did not touch follows the defaults, so a default that is corrected later reaches every window that never changed it. They are remembered for the windows that
// open next (local storage) and written into a saved window as one text (the member `reaction` of the block `list`, goldenGateDocument.ts). Pure; the panel is ReactionVolumes.tsx.
import { DEFAULT_REACTION, knownEnzymeStock, type EnzymeStock, type ReactionSettings } from '../cloning/digestionLigationVolumes'
import { readString, writeString } from '../../util/localStore'

/** The numbers of the reaction a user can state, each with the label and the unit the panel shows and the smallest value it accepts. */
export const REACTION_FIELDS = [
  { key: 'totalUl', label: 'Total volume', unit: 'µL', min: 1 },
  { key: 'backboneFmol', label: 'Backbone, amount', unit: 'fmol', min: 0.1 },
  { key: 'insertFmol', label: 'Insert, amount of each', unit: 'fmol', min: 0.1 },
  { key: 'stepUl', label: 'Volumes rounded to a multiple of', unit: 'µL', min: 0 },
  { key: 'minUl', label: 'Smallest volume pipetted', unit: 'µL', min: 0 },
  { key: 'bufferFinalX', label: 'T4 DNA ligase buffer, final concentration', unit: 'X', min: 0.1 },
  { key: 'bufferStockX', label: 'T4 DNA ligase buffer, stock', unit: 'X', min: 0.1 },
  { key: 'ligaseCeu', label: 'T4 DNA ligase, in the reaction', unit: 'CEU', min: 1 },
  { key: 'ligaseStockWeissPerUl', label: 'T4 DNA ligase, stock', unit: 'Weiss U/µL', min: 0.1 },
  { key: 'ceuPerWeissUnit', label: 'Cohesive end units per Weiss unit', unit: 'CEU', min: 1 },
  { key: 'enzymeUnits', label: 'Enzyme, in the reaction', unit: 'U', min: 0.1 },
] as const

export type ReactionFieldKey = (typeof REACTION_FIELDS)[number]['key']

export interface ReactionOverrides extends Partial<Record<ReactionFieldKey, number>> {
  /** The stock of an enzyme in U/uL by its lower-case name: for an enzyme the program has no value for, and for a tube of another strength than the one it knows. */
  enzymeStocks?: Record<string, number>
}

const positive = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0

/** The value a field has without a change of the user, from the defaults. */
export function defaultOfField(key: ReactionFieldKey): number {
  const d = DEFAULT_REACTION
  return key === 'ligaseCeu' ? d.ligaseCeuPerReaction : key === 'enzymeUnits' ? d.enzyme.unitsPerReaction : (d[key as Exclude<ReactionFieldKey, 'ligaseCeu' | 'enzymeUnits'>] as number)
}

/** The stock of the enzyme as the reaction takes it: the user's, else the one the program knows for it; null where neither exists (the user has to state it). */
export function enzymeStockOf(enzymeName: string, o: ReactionOverrides): EnzymeStock | null {
  const known = knownEnzymeStock(enzymeName)
  const stated = o.enzymeStocks?.[enzymeName.trim().toLowerCase()]
  const stock = positive(stated) ? stated : known?.stockUnitsPerUl
  if (stock === undefined) return null
  return { name: known?.name ?? enzymeName.trim(), unitsPerReaction: o.enzymeUnits ?? DEFAULT_REACTION.enzyme.unitsPerReaction, stockUnitsPerUl: stock, ...(known?.activator ? { activator: known.activator } : {}) }
}

/** The settings the reaction runs with, or null while the stock of the enzyme is not known. */
export function reactionSettingsOf(enzymeName: string, o: ReactionOverrides): ReactionSettings | null {
  const enzyme = enzymeStockOf(enzymeName, o)
  if (!enzyme) return null
  const d = DEFAULT_REACTION
  return {
    totalUl: o.totalUl ?? d.totalUl,
    backboneFmol: o.backboneFmol ?? d.backboneFmol,
    insertFmol: o.insertFmol ?? d.insertFmol,
    stepUl: o.stepUl ?? d.stepUl,
    minUl: o.minUl ?? d.minUl,
    bufferFinalX: o.bufferFinalX ?? d.bufferFinalX,
    bufferStockX: o.bufferStockX ?? d.bufferStockX,
    ligaseCeuPerReaction: o.ligaseCeu ?? d.ligaseCeuPerReaction,
    ligaseStockWeissPerUl: o.ligaseStockWeissPerUl ?? d.ligaseStockWeissPerUl,
    ceuPerWeissUnit: o.ceuPerWeissUnit ?? d.ceuPerWeissUnit,
    enzyme,
  }
}

/** The overrides with a field stated (`value`) or taken back to its default (undefined); a value that is no number the field accepts is not stated. */
export function withFieldOf(o: ReactionOverrides, key: ReactionFieldKey, value: number | undefined): ReactionOverrides {
  const { [key]: _was, ...rest } = o
  const field = REACTION_FIELDS.find((f) => f.key === key)!
  return value === undefined || !Number.isFinite(value) || value < field.min || (field.min > 0 && value <= 0) ? rest : { ...rest, [key]: value }
}

/** The overrides with the stock of an enzyme stated (`value`) or taken back (undefined). */
export function withEnzymeStockOf(o: ReactionOverrides, enzymeName: string, value: number | undefined): ReactionOverrides {
  const name = enzymeName.trim().toLowerCase()
  const { enzymeStocks, ...rest } = o
  const others = Object.fromEntries(Object.entries(enzymeStocks ?? {}).filter(([k]) => k !== name))
  const next = positive(value) ? { ...others, [name]: value } : others
  return Object.keys(next).length ? { ...rest, enzymeStocks: next } : rest
}

/** The overrides as the one text a file and the local storage keep ('' where nothing was changed). */
export function serializeReactionOverrides(o: ReactionOverrides): string {
  const out: Record<string, unknown> = {}
  for (const f of REACTION_FIELDS) if (o[f.key] !== undefined) out[f.key] = o[f.key]
  if (o.enzymeStocks && Object.keys(o.enzymeStocks).length) out.enzymeStocks = Object.fromEntries(Object.entries(o.enzymeStocks).sort(([a], [b]) => a.localeCompare(b)))
  return Object.keys(out).length ? JSON.stringify(out) : ''
}

/** The overrides a text stands for. A text that is not one, a field the program does not know and a value that is no number the field accepts are left out, so a damaged value never stops the window. */
export function parseReactionOverrides(text: string): ReactionOverrides {
  if (!text) return {}
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return {}
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const given = raw as Record<string, unknown>
  let out: ReactionOverrides = {}
  for (const f of REACTION_FIELDS) {
    const v = given[f.key]
    if (typeof v === 'number') out = withFieldOf(out, f.key, v)
  }
  const stocks = given.enzymeStocks
  if (stocks && typeof stocks === 'object' && !Array.isArray(stocks)) for (const [name, v] of Object.entries(stocks)) if (positive(v)) out = withEnzymeStockOf(out, name, v)
  return out
}

// ---- remembered for the windows that open next --------------------------------------------------------------------------------------------------

export const REACTION_SETTINGS_KEY = 'seqeditor.goldengate.reactionSettings.v1'

/** The text a window opens with: the one of its file where it was opened from one (`fromFile`, '' = nothing changed), else the one chosen last. */
export const openingReactionText = (fromFile: string | undefined): string => fromFile ?? readString(REACTION_SETTINGS_KEY, '')

/** Remember the text for the windows that open next. */
export const rememberReactionText = (text: string): void => writeString(REACTION_SETTINGS_KEY, text)
