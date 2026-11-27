// The names of the oligos of a plan. The planners number what they design ("Primer 1" ...); the user names the oligos the way the lab does (oDC310)
// and the name has to hold everywhere at once: the oligo list, the junction lines, the steps, the product and the map, and the oligo tables they are
// added to. So the plan is renamed ONCE, here, and every view reads the renamed plan. A name belongs to an oligo by its SEQUENCE: a re-plan that
// numbers the same oligo differently keeps its name, and a name never follows a number onto another oligo. Pure.
import { readJSON, readString, writeJSON } from '../../util/localStore'
import { cleanBases } from '../../util/dna'
import type { Oligo } from '../../io/oligoMatch'
import type { CloningPlan } from './cloningTypes'

/** Names by oligo sequence (upper case). */
export type PrimerNames = Record<string, string>

const KEY = 'seqeditor.customCloning.primerNames.v1'
/** How many names are remembered: the oldest go first. */
const MAX_NAMES = 300

/** The planners' own numbering, which a product name is put in front of when such an oligo is handed to the oligo tables. */
export const isDefaultPrimerName = (name: string): boolean => /^Primer \d+$/.test(name)

export const primerKey = (sequence: string): string => sequence.toUpperCase()

/** A name as it is kept: trimmed, inner white space collapsed. Empty means "no name of its own". */
export const cleanPrimerName = (name: string): string => name.trim().replace(/\s+/g, ' ')

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * The plan with every oligo that has a name of its own under that name, in the oligo list, in the PCRs that name it, in the steps and in the warnings.
 * An existing oligo (one of the lab's tables) keeps the name it has there. Without any name of its own the plan itself is returned.
 */
export function applyPrimerNames(plan: CloningPlan, names: PrimerNames): CloningPlan {
  const rename = new Map<string, string>()
  for (const p of plan.primers) {
    if (p.existing) continue
    const own = cleanPrimerName(names[primerKey(p.sequence)] ?? '')
    if (own && own !== p.name) rename.set(p.name, own)
  }
  if (!rename.size) return plan
  // one pass over every old name at once, longest first, so that swapping "Primer 1" and "Primer 2" cannot chain and "Primer 1" never eats "Primer 10"
  const keys = [...rename.keys()].sort((a, b) => b.length - a.length)
  const re = new RegExp(`(?<![\\w])(${keys.map(escapeRe).join('|')})(?![\\w])`, 'g')
  const text = (s: string) => s.replace(re, (m) => rename.get(m) ?? m)
  return {
    ...plan,
    primers: plan.primers.map((p) => ({ ...p, name: rename.get(p.name) ?? p.name, warning: p.warning === undefined ? undefined : text(p.warning) })),
    amplicons: plan.amplicons.map((a) => ({ ...a, primers: [rename.get(a.primers[0]) ?? a.primers[0], rename.get(a.primers[1]) ?? a.primers[1]] as [string, string] })),
    stages: plan.stages.map((s) => ({ ...s, reactions: s.reactions.map((r) => ({ ...r, text: text(r.text) })) })),
    warnings: plan.warnings.map(text),
    verification: { ...plan.verification, problems: plan.verification.problems.map(text) },
  }
}

/** The name the planners gave each oligo, by sequence: what a name falls back to when it is cleared. */
export function defaultPrimerNames(plan: CloningPlan): Map<string, string> {
  return new Map(plan.primers.map((p) => [primerKey(p.sequence), p.name]))
}

/**
 * Names that cannot be handed to the oligo tables as they are: two oligos of the plan with the same name, or a name an oligo of the tables
 * already has with ANOTHER sequence (a lab's oligo names are unique; the same name and sequence is the same oligo and no conflict). By oligo name.
 */
export function nameConflicts(primers: ReadonlyArray<{ name: string; sequence: string; existing?: boolean }>, tableOligos: readonly Oligo[]): Map<string, string> {
  const out = new Map<string, string>()
  const lower = (s: string) => s.toLowerCase()
  // an oligo is its bases, however a list cell writes them (5'-...-3', blocks of ten, digits, U for T): the same bases under one name are the same oligo
  const bases = cleanBases
  const seen = new Map<string, string>()
  for (const p of primers) {
    if (p.existing) continue
    const k = lower(p.name)
    const other = seen.get(k)
    if (other !== undefined && other !== bases(p.sequence)) out.set(p.name, 'Two of these oligos have this name')
    seen.set(k, bases(p.sequence))
  }
  const byName = new Map<string, Set<string>>()
  for (const o of tableOligos) {
    const k = lower(o.name)
    byName.set(k, (byName.get(k) ?? new Set()).add(bases(o.sequence)))
  }
  for (const p of primers) {
    if (p.existing || out.has(p.name)) continue
    const same = byName.get(lower(p.name))
    // the tooltip names the oligo as it is WRITTEN (the product name in front of a made-up number is part of it): that is the name the tables are asked about
    if (same && !same.has(bases(p.sequence))) out.set(p.name, `An oligo named '${p.name}' is in the oligo tables, with another sequence`)
  }
  return out
}

export function loadPrimerNames(): PrimerNames {
  const raw = readJSON<unknown>(KEY, {})
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const out: PrimerNames = {}
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v === 'string' && /^[ACGTN]+$/.test(k) && cleanPrimerName(v)) out[k] = cleanPrimerName(v)
  }
  return out
}

/** Who is told when the stored names change (`subscribePrimerNames`). */
const listeners = new Set<() => void>()

/**
 * `names` with the oligo of `sequence` named (an empty name takes its entry out), remembered, the oldest names dropped past the limit.
 * What is STORED is brought in first: every window that names oligos (Custom cloning, the Design part of the PCR window) holds the names it loaded when it opened,
 * and a name given in another window since was lost when the store was written from that older copy (review finding pcr2-10). The stored names win over `names`.
 */
export function withPrimerName(names: PrimerNames, sequence: string, name: string): PrimerNames {
  const next: PrimerNames = { ...names, ...loadPrimerNames() }
  const key = primerKey(sequence)
  delete next[key]
  const clean = cleanPrimerName(name)
  if (clean) next[key] = clean
  const keys = Object.keys(next)
  const kept = keys.length > MAX_NAMES ? Object.fromEntries(keys.slice(keys.length - MAX_NAMES).map((k) => [k, next[k]])) : next
  writeJSON(KEY, kept)
  // the listeners as they were when the write was made: one that stops while it is told must not change who is told
  Array.from(listeners).forEach((onChange) => onChange())
  return kept
}

/**
 * The names as they are stored, as TEXT: a primitive that differs exactly when the stored names do, for a view that subscribes to them (React's `useSyncExternalStore`, see
 * `pcr/useRememberedPrimerNames.ts`). A view that loads the names once shows the ones from when it opened (Design part of the PCR window after a name given in Custom cloning).
 */
export const primerNamesSnapshot = (): string => readString(KEY)

/**
 * Tell `onChange` when the stored names change: after a write by `withPrimerName` in any window of this page (the browser's `storage` event reaches OTHER documents only, never the one that
 * wrote) and after a write by another document (a second window of the app sharing the profile). Returns the way to stop.
 */
export function subscribePrimerNames(onChange: () => void): () => void {
  listeners.add(onChange)
  const onStorage = (e: StorageEvent) => {
    if (e.key === null || e.key === KEY) onChange()
  }
  globalThis.addEventListener?.('storage', onStorage)
  return () => {
    listeners.delete(onChange)
    globalThis.removeEventListener?.('storage', onStorage)
  }
}
