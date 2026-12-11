// The names of the oligos of a plan. The planners number what they design ("Primer 1" ...); the user names the oligos the way the lab does (oDC310)
// and the name has to hold everywhere at once: the oligo list, the junction lines, the steps, the product and the map, and the oligo tables they are
// added to. So the plan is renamed ONCE, here, and every view reads the renamed plan. A name belongs to an oligo by its SEQUENCE: a re-plan that
// numbers the same oligo differently keeps its name, and a name never follows a number onto another oligo.
// THE CHOSEN LIST DEFINES THE NAMES of the oligos it holds (the file is the truth): an oligo of the plan that the list the user works in holds, found by its bases, is shown
// under the name it has THERE, whatever name was remembered for it; choosing another list re-labels at once, with no button. Another loaded list gives no names. An oligo the chosen list
// does not hold is shown under the name remembered for it, else under the planners' name. What is remembered is never overwritten by a list's names. Pure.
import { readJSON } from '../../util/localStore'
import { storedKey } from '../../util/storedKey'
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

export const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** The bases of an oligo as the tables and the plan compare them: capitals, no digits, spaces or 5'/3' marks, U as T (an oligo is its bases, however a cell writes them). */
export const primerBases = (sequence: string): string => cleanBases(sequence)

/**
 * The names a list gives its oligos, by their bases: the name of the FIRST row that has those bases (a row without a name or without bases gives nothing). Called with the oligos of the
 * CHOSEN list only; nothing is given where no list is chosen.
 */
export function listNamesByBases(oligos: readonly Oligo[] | undefined): Map<string, string> {
  const out = new Map<string, string>()
  for (const o of oligos ?? []) {
    const key = primerBases(o.sequence)
    const name = cleanPrimerName(o.name)
    if (key && name && !out.has(key)) out.set(key, name)
  }
  return out
}

/**
 * THE one answer to "under which name is this oligo shown": the name the chosen list gives it by its bases; else, for an oligo of the lab's tables (`tableName`: the name it has there), that name;
 * else the name remembered for it; else '' (the caller's own name stands: the planners' number, the design's proposal). Custom cloning (applyPrimerNames) and the Design part of the PCR
 * window both ask this and nothing else. Another loaded list gives a name only through `tableName`, to an oligo of the lab that the plan uses; it never overrides the chosen list.
 */
export function ownPrimerName(sequence: string, names: PrimerNames, listNames: ReadonlyMap<string, string>, tableName?: string): string {
  return listNames.get(primerBases(sequence)) ?? tableName ?? cleanPrimerName(names[primerKey(sequence)] ?? '')
}

/** Whether the chosen list holds the oligo of this sequence: its name is then the list's, and the field of its name is no place to change it (the file is where a name is changed). */
export const isNamedByList = (sequence: string, listNames: ReadonlyMap<string, string>): boolean => listNames.has(primerBases(sequence))

/**
 * The oligos of `newOligos` that the chosen list does not hold, by their bases: what "Add to oligo tables" still has to write. A row of the list with bases and no name holds its oligo too
 * (it is in the file; it gives no name, `listNamesByBases`). The two windows that number and add oligos ask this one function for the step they are at.
 */
export function oligosMissingFromList<T extends { sequence: string }>(newOligos: readonly T[], listOligos: readonly Oligo[] | undefined): T[] {
  const held = new Set((listOligos ?? []).map((o) => primerBases(o.sequence)))
  return newOligos.filter((o) => !held.has(primerBases(o.sequence)))
}

/**
 * Matches an oligo by normalized bases in `oligos` (preferring a row with the same name when several rows share bases).
 * Returns `undefined` when no loaded active table holds those bases.
 */
export function findExistingOligo(oligos: readonly Oligo[], sequence: string, name?: string): Oligo | undefined {
  const target = primerBases(sequence)
  if (!target) return undefined
  let first: Oligo | undefined
  const want = name ? cleanPrimerName(name).toLowerCase() : ''
  for (const o of oligos) {
    if (primerBases(o.sequence) !== target) continue
    if (!first) first = o
    if (want && cleanPrimerName(o.name).toLowerCase() === want) return o
  }
  return first
}

/**
 * Where an existing oligo lives in this PC's active oligo tables (`Oligo.source`, or `''` when matched against a table whose entries carry no source label), matched by bases
 * (preferring a row with the same name when several rows share bases). Returns `undefined` when the oligo is not in any active table on this PC (e.g. a saved `.seqcloning` opened
 * on another PC, issue #239).
 */
export function findExistingOligoSource(oligos: readonly Oligo[], sequence: string, name?: string): string | undefined {
  const hit = findExistingOligo(oligos, sequence, name)
  return hit ? (hit.source ?? '') : undefined
}

/**
 * Formats the purpose subtitle of an existing oligo so the user sees WHICH table it came from, or that it came from a saved file and is not in this PC's active tables (issue #239).
 */
export function existingOligoPurpose(purpose: string, source: string | undefined, tablesReading: boolean): string {
  if (tablesReading) return purpose
  if (source === undefined) {
    return purpose.includes('(existing oligo)') ? purpose.replace('(existing oligo)', '(from saved file, not in the oligo tables)') : `${purpose} (from saved file, not in the oligo tables)`
  }
  if (!source) return purpose
  return purpose.includes('(existing oligo)') ? purpose.replace('(existing oligo)', `(existing oligo in ${source})`) : `${purpose} (in ${source})`
}

/**
 * The plan with every oligo that has a name of its own under that name, in the oligo list, in the PCRs that name it, in the steps and in the warnings.
 * Every oligo is named by `ownPrimerName`: by the chosen list (`listNames`, listNamesByBases) where that holds it; an existing oligo (one of the lab's tables) otherwise keeps the name it has
 * there — EXCEPT when `activeOligos` is supplied and that existing oligo is not in any active table on this PC (saved file from another PC, issue #239), in which case user renames in `names`
 * apply while its saved name stands if not renamed; a new one otherwise has its remembered name. Without any name of its own the plan itself is returned.
 */
export function applyPrimerNames(plan: CloningPlan, names: PrimerNames, listNames: ReadonlyMap<string, string> = new Map(), activeOligos?: readonly Oligo[]): CloningPlan {
  const rename = new Map<string, string>()
  const promoted = new Set<string>()
  for (const p of plan.primers) {
    const tableHit = activeOligos ? findExistingOligo(activeOligos, p.sequence, p.name) : undefined
    if (!p.existing && tableHit) promoted.add(p.name)
    const heldLocally = !p.existing || !activeOligos || tableHit !== undefined
    const tableName = tableHit ? tableHit.name : (p.existing && heldLocally ? p.name : undefined)
    const own = ownPrimerName(p.sequence, names, listNames, tableName)
    if (own && own !== p.name) rename.set(p.name, own)
  }
  if (!rename.size && !promoted.size) return plan
  // one pass over every old name at once, longest first, so that swapping "Primer 1" and "Primer 2" cannot chain and "Primer 1" never eats "Primer 10"
  const keys = [...rename.keys()].sort((a, b) => b.length - a.length)
  const re = keys.length ? new RegExp(`(?<![\\w])(${keys.map(escapeRe).join('|')})(?![\\w])`, 'g') : null
  const text = (s: string) => (re ? s.replace(re, (m) => rename.get(m) ?? m) : s)
  return {
    ...plan,
    primers: plan.primers.map((p) => ({
      ...p,
      ...(promoted.has(p.name) ? { existing: true } : {}),
      name: rename.get(p.name) ?? p.name,
      warning: p.warning === undefined ? undefined : text(p.warning),
    })),
    amplicons: plan.amplicons.map((a) => ({ ...a, primers: [rename.get(a.primers[0]) ?? a.primers[0], rename.get(a.primers[1]) ?? a.primers[1]] as [string, string] })),
    stages: plan.stages.map((s) => ({ ...s, reactions: s.reactions.map((r) => ({ ...r, text: text(r.text) })) })),
    warnings: plan.warnings.map(text),
    verification: { ...plan.verification, problems: plan.verification.problems.map(text) },
  }
}

/**
 * The names the plan shows for the oligos that have a name of their own (not the planners' number), by sequence: what a saved document keeps of the names, so that a file read again names the oligos as
 * the window showed them (the names a table gave are in it, as `applyPrimerNames` put them, and not what was remembered). An existing oligo keeps its name in the table and is not in it.
 */
export function displayedPrimerNames(plan: CloningPlan, defaults: ReadonlyMap<string, string>, activeOligos?: readonly Oligo[]): PrimerNames {
  const out: PrimerNames = {}
  for (const p of plan.primers) {
    const editableExisting = !!p.existing && !!activeOligos && findExistingOligoSource(activeOligos, p.sequence, p.name) === undefined
    if ((!p.existing || editableExisting) && p.name !== (defaults.get(primerKey(p.sequence)) ?? p.name)) out[primerKey(p.sequence)] = p.name
  }
  return out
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

/** The store of the names: the key of localStorage, as text, written and subscribed to (util/storedKey.ts). */
const store = storedKey(KEY)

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
  store.write(JSON.stringify(kept))
  return kept
}

/**
 * The names as they are stored, as TEXT: a primitive that differs exactly when the stored names do, for a view that subscribes to them (React's `useSyncExternalStore`, see
 * `pcr/useRememberedPrimerNames.ts`). A view that loads the names once shows the ones from when it opened (Design part of the PCR window after a name given in Custom cloning).
 */
export const primerNamesSnapshot: () => string = store.read

/**
 * Tell `onChange` when the stored names change: after a write by `withPrimerName` in any window of this page (the browser's `storage` event reaches OTHER documents only, never the one that
 * wrote) and after a write by another document (a second window of the app sharing the profile). Returns the way to stop.
 */
export const subscribePrimerNames: (onChange: () => void) => () => void = store.subscribe
