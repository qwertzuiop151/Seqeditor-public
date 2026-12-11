// A saved Custom cloning window (`.seqcloning`, 29.11.2026): the file a window is written to and the window that opens from it. Written and opened through the app's own Save / Save as / File > Open,
// like a sequence and like an alignment (workspace/toolDocuments.ts); it is a window of its own, so it asks before it is closed over unsaved work.
//
// WHAT IS STORED: everything the window needs to come back EXACTLY as it was, on this or another PC, without the maps the parts were taken from, the folders they came from, the oligo tables the plan
// looked into or the settings of the program: the parts (with the construct each was cut out of, their annotations, their strand and every other field a part has: written and read by the one
// stored form of the list itself, `assemblyParts.storedFormOf` / `partsOfStoredForm`), the choices of the window (method, steps, enzymes, the overhang and the enzyme chosen per junction, the
// names given to the oligos), the LIST-LEVEL VALUES in one named block `list` next to the parts (today the product name; see `CLONING_LIST_MEMBERS`) and THE PLAN as it stood on screen with the question it
// answered (the planners' options and the existing oligos they took from the tables).
//
// THE PLAN IS STORED, NOT RECOMPUTED. Its inputs are not all in the file: the existing oligos came from the user's oligo tables, the candidate enzymes from the enzyme library of the PC, and the planners
// keep a time budget of their own (`planCloning` asks for a deadline of 30 s, the planners for `timeBudgetMs`), so the same question can have another answer on a slower machine. A saved version has
// to be equal to the original in everything that is made of the plan (Open product, Open assembly map, the oligos, the notes in them): so what the window shows when it opens IS the stored plan, and it
// stays on screen until something the plan was made from is changed in the window (`planInputsKey`); from then on the plan is made anew, as it always is. ONLY A PLAN IS HELD: a saved "no plan" is not
// (`restoredPlanOf`): nothing is made of it, and the planners of a later version, or the oligo tables of another PC, may plan the same parts.
//
// Pure: no React, no store.
import { hash53 } from '../../util/hash53'
import { partsOfStoredForm, storedFormOf, type AssemblyListState, type AssemblyPart, type StoredSources } from './assemblyParts'
import type { CloningPlanJob, PlanOutcome } from './cloningPlanJob'
import { NO_RULE_OVERRIDES, overridesKey, overridesOfOptions, type RuleOverrides } from './cloningRuleSettings'
import { isFailure, type CloningPart } from './cloningTypes'
import type { Chemistry, PlanOptions } from './planCloning'
import type { Oligo } from '../../io/oligoMatch'
import { applyPrimerNames, defaultPrimerNames, displayedPrimerNames, type PrimerNames } from './primerNames'
import { choicesByPart, overlapPinsByIndex, pinsByIndex, templateOfPlannerPart } from './cloningViewModel'
import type { PartSnapshot, CloningSnapshot } from '../../workspace/describeChanges'
import { listBlockOf, listBlockSnapshot, readListBlock, type ListMembers } from '../../workspace/toolDocumentListBlock'

export const CLONING_DOCUMENT_FORMAT = 'seqeditor-custom-cloning'
export const CLONING_DOCUMENT_VERSION = 1

/**
 * The list-level values of the window, the block `list` of the file next to the parts (workspace/toolDocumentListBlock.ts): the name the list carries, the setting of the whole list "Annotate parts" and the name
 * typed for the product. A new one is one line in this type, one in `CLONING_LIST_MEMBERS` and the wiring of the value in the window (the compiler names the places that build a block); the layout of the file
 * does not change. (The switch of a single part is no list-level value: it is a field of the part and travels with it through the stored form of the list.)
 */
export type CloningListBlock = { name: string; annotateParts: boolean; productName: string }
export const CLONING_LIST_MEMBERS: ListMembers<CloningListBlock> = {
  /** The name the list carries (the design it was handed over from; '' for a list made from the maps): the name of the product where none was typed. */
  name: { default: '', changed: 'List name changed' },
  /** The setting of the whole list "Annotate parts": whether its parts are written as features named after them, and the default of a part added later (on where nothing was chosen). */
  annotateParts: { default: true, changed: 'Annotate parts changed' },
  /** What the user typed in the product name field ('' = the name of the list, else "Assembly of N parts"). */
  productName: { default: '', changed: 'Product name changed' },
}

export type CloningSteps = 'auto' | 'single' | 'two-step' | 'one-pot'

const METHODS: readonly Chemistry[] = ['typeIIS', 'gibson', 'hybrid']
const STEPS: readonly CloningSteps[] = ['auto', 'single', 'two-step', 'one-pot']

/**
 * The plan as the window showed it, with the question it answered: `options` are what the planners were asked, and `extras` the fields of each part as the planners read it that the part of the list
 * does not give by itself (the existing oligos found at its ends, with their names), one entry per part in list order. The planners' part is rebuilt from the part and its entry
 * (`restoredPlanOf`), so the construct a part was cut out of is in the file once, with the part.
 */
export interface SavedPlan {
  outcome: PlanOutcome
  options: PlanOptions
  extras: Record<string, unknown>[]
}

/** The window of Custom cloning as a document. */
export interface CloningDocument {
  /** The list of parts, in the order of the finished circle. */
  parts: AssemblyPart[]
  method: Chemistry
  steps: CloningSteps
  /** The enzymes the plan is restricted to, null = every candidate (nothing restricted). */
  enzymes: string[] | null
  /** The overhang chosen for a junction, by the junction (`junctionKey`: the ids of the two neighbouring parts). */
  overhangs: Record<string, string>
  /** One pot: the enzyme chosen for a junction, by the junction. */
  junctionEnzymes: Record<string, string>
  /** Gibson: the amplicon chosen to carry the overlap of a junction ('left' or 'right'), by the junction; empty where the plan chose. A file of an earlier build has none. */
  overlapSides?: Record<string, string>
  /** The list-level values: the block `list` of the file. */
  list: CloningListBlock
  /** The names the window showed for the new oligos of the plan that have a name of their own, by the bases of the oligo (`oligoNamesOfPlan`: what the chosen list, the remembered names or the user gave). */
  oligoNames: PrimerNames
  /** The plan on screen, or null where none had been made (fewer than two parts, no enzyme, a plan still on its way is waited for before a save). */
  plan: SavedPlan | null
  /**
   * The family the window holds (cloningFamily.ts): the constructs of a series that is planned together. The member whose id is `activeId` is THIS document (its `doc` is the document itself, without the family); the others
   * carry what the window held for them. Absent for a window that is no family: one construct, as a file always was.
   */
  family?: CloningFamilyDocument
}

/** One construct of a family: its id, the name the user sees, and what the window held for it. */
export interface CloningFamilyMemberDocument {
  id: string
  name: string
  doc: CloningDocument
}

export interface CloningFamilyDocument {
  activeId: string
  members: CloningFamilyMemberDocument[]
}

// ---- what a plan was made of -------------------------------------------------------------------------------------------------------------------------

/** The fields of a part as the planners read it that the part of the list does not give by itself (the existing oligos at its ends), as plain data. */
export function extrasOfPlannedPart(part: CloningPart): Record<string, unknown> {
  const { id: _id, name: _name, sequence: _sequence, template: _template, ...rest } = part
  return JSON.parse(JSON.stringify(rest)) as Record<string, unknown>
}

/** The plan of a window as a document holds it, from what `useCloningPlan` returns for it; null where the window shows no plan that belongs to its list. */
export function savedPlanOf(planned: { plan: PlanOutcome; job: CloningPlanJob; meta: readonly { id: string }[] } | null, parts: readonly { id: string }[]): SavedPlan | null {
  if (!planned || planned.meta.length !== parts.length || !planned.meta.every((p, i) => p.id === parts[i].id)) return null
  if (planned.job.parts.length !== parts.length || !planned.job.parts.every((p, i) => p.id === parts[i].id)) return null
  return { outcome: planned.plan, options: planned.job.options, extras: planned.job.parts.map(extrasOfPlannedPart) }
}

/** The question a document's saved plan answered, whatever the answer was: the planners' parts (with the existing oligos they took) and options. For a tool that plans the parts of a file again. */
export function savedJobOf(doc: CloningDocument): CloningPlanJob | null {
  if (!doc.plan) return null
  const planned = doc.parts.map((p, i): CloningPart => ({ id: p.id, name: p.name, sequence: p.sequence, template: templateOfPlannerPart(p), ...(doc.plan!.extras[i] as Partial<CloningPart>) }))
  return { parts: planned, options: doc.plan.options }
}

/**
 * The plan a document holds, as the window keeps it while it is on screen: the outcome, the job it answers (the planners' parts and options) and the parts it was made for. A plan that FAILED is not held:
 * nothing is made of it (no product, no map, no oligo), it is what the planners of the version that wrote the file said, and a later version, or a PC with other oligo tables, may plan the same parts. 04.12.2026:
 * a window saved by 2.17.13 held "no plan" for three parts that 2.17.14 plans, and kept holding it when an input was changed and changed back (the saved plan is the plan again for the saved inputs). The window plans anew.
 */
export function restoredPlanOf(doc: CloningDocument): { plan: PlanOutcome; job: CloningPlanJob; meta: AssemblyPart[] } | null {
  const job = savedJobOf(doc)
  if (!job || !doc.plan || isFailure(doc.plan.outcome)) return null
  return { plan: doc.plan.outcome, job, meta: doc.parts }
}

/** The names of an oligo list that is not there: nothing is given a name by it. */
export const NO_LIST_NAMES: ReadonlyMap<string, string> = new Map()

/**
 * The names the window SHOWS for the new oligos of this plan, by their bases: the names the plan carries once the window has renamed it (`applyPrimerNames`: the chosen list's names, else the remembered or given
 * ones), as far as they are not the planners' own numbers. This is what the file keeps of the names, so that a file read again names the oligos as the window showed them, whichever oligo lists the PC that reads
 * it has; an oligo of the lab's tables keeps its name in the plan itself.
 */
export function oligoNamesOfPlan(plan: PlanOutcome | null, names: PrimerNames, listNames: ReadonlyMap<string, string> = NO_LIST_NAMES, activeOligos?: readonly Oligo[]): PrimerNames {
  if (!plan || 'failed' in plan) return {}
  return displayedPrimerNames(applyPrimerNames(plan, names, listNames, activeOligos), defaultPrimerNames(plan), activeOligos)
}

/**
 * The names a document holds of its oligos: those of the oligos of its plan where the plan is there (`oligoNamesOfPlan`); where it is not (the plan is on its way, or it fails), `own`, the names the window holds
 * itself, so that a member of a family that is left before its plan has landed keeps the names it had. `own` is null where a window is no family: it holds nothing then, as it always did.
 */
export function oligoNamesHeld(plan: PlanOutcome | null, names: PrimerNames, listNames: ReadonlyMap<string, string>, own: PrimerNames | null, activeOligos?: readonly Oligo[]): PrimerNames {
  if (plan && !('failed' in plan)) return oligoNamesOfPlan(plan, names, listNames, activeOligos)
  return own ?? {}
}

/**
 * The names a Custom cloning window gives the oligos of its plan, from what it holds. `ownNames` are the names of THIS window (the file's, and the ones given in it), `rememberedNames` those this PC remembers,
 * `chosenListNames` what the oligo list chosen on this PC gives the oligos it holds (primerNames.ts). A window opened from a file is FROZEN to its file until the user chooses an oligo list in it: it shows the
 * names of the file and the ones given in the window, and neither the names this PC remembers nor the list this PC has chosen rename anything in it, so that "Open product" and "Open assembly map" write the very
 * texts of the window the file was saved from, on any PC with any oligo lists. Once the user chooses a list tile in the window, and in every window that was not opened from a file, the model of primerNames.ts
 * applies: the chosen list defines the names of the oligos it holds, the other oligos keep the name the window knows for them (the remembered name; in a window that came from a file, its own).
 */
export function namesOfWindow(input: { fromFile: boolean; listChosenHere: boolean; ownNames: PrimerNames; rememberedNames: PrimerNames; chosenListNames: ReadonlyMap<string, string> }): { names: PrimerNames; listNames: ReadonlyMap<string, string> } {
  if (!input.fromFile) return { names: input.rememberedNames, listNames: input.chosenListNames }
  return { names: input.ownNames, listNames: input.listChosenHere ? input.chosenListNames : NO_LIST_NAMES }
}

/** What the planners' choices are, as the text that tells whether a plan still answers the window: the parts as the planners read them and every choice that goes into the question. */
export function planInputsKey(input: {
  parts: readonly { id: string; name: string; sequence: string; template?: { sequence: string; circular: boolean; start: number }; madeBy?: string }[]
  method: Chemistry
  steps: CloningSteps
  enzymes: readonly string[] | null
  /** The overhangs chosen, by the index of the part the junction follows, as the planners are given them. */
  overhangs: Record<number, string>
  /** One pot: the enzymes chosen, by the same index; absent in the other methods. */
  junctionEnzymes: Record<number, string> | undefined
  /** The settings of the limits and rules the planners were asked with (`overridesKey`); absent where there are none, so that the key of a question asked with the defaults is what it always was. */
  rules?: string
  /** Gibson: the amplicon chosen to carry the overlap, by the same index; absent where nothing is chosen, so that the key of a question without a choice is what it always was. */
  overlapOn?: Record<number, 'left' | 'right'>
}): string {
  return JSON.stringify([
    input.parts.map(plannedPartKey),
    input.method,
    input.steps,
    input.enzymes,
    input.overhangs,
    input.junctionEnzymes ?? null,
    ...(input.rules ? [input.rules] : []),
    ...(input.overlapOn && Object.keys(input.overlapOn).length ? [{ overlapOn: input.overlapOn }] : []),
  ])
}

/**
 * The question of a window as `planInputsKey` tells it, from what the window holds: the parts, the method and steps, the enzyme restriction, and the overhang and the enzyme chosen per junction (by the id of
 * the part the junction follows, as `useJunctionChoices` gives them). The one place that turns the window's state into the key: the window asks it of its own state and of the file's, and the tests of both.
 */
export function askedKey(
  parts: readonly AssemblyPart[],
  method: Chemistry,
  steps: CloningSteps,
  enzymes: readonly string[] | null,
  overhangsByPart: Record<string, string>,
  junctionEnzymesByPart: Record<string, string>,
  rules: RuleOverrides = NO_RULE_OVERRIDES,
  /** Gibson: the amplicon chosen to carry the overlap, by the id of the part the junction follows. */
  overlapSidesByPart: Record<string, string> = {},
): string {
  return planInputsKey({
    parts,
    method,
    steps,
    enzymes,
    overhangs: pinsByIndex([...parts], overhangsByPart),
    junctionEnzymes: method === 'typeIIS' && steps === 'one-pot' ? pinsByIndex([...parts], junctionEnzymesByPart) : undefined,
    rules: overridesKey(rules),
    overlapOn: method === 'gibson' ? overlapPinsByIndex([...parts], overlapSidesByPart) : undefined,
  })
}

const plannedPartKeys = new WeakMap<object, string>()

/** What a part is to the planners (who it is, its bases, the construct it is amplified from and where, and how it is made where not by PCR), as a short text; made once per part object (a template may be a genome of several hundred kb). */
function plannedPartKey(p: { id: string; name: string; sequence: string; template?: { sequence: string; circular: boolean; start: number }; madeBy?: string }): string {
  let key = plannedPartKeys.get(p)
  if (key === undefined) {
    key = [p.id, p.name, hash53(p.sequence), p.sequence.length, p.template ? `${hash53(p.template.sequence)}:${p.template.sequence.length}:${p.template.circular}:${p.template.start}` : '', p.madeBy ?? ''].join('|')
    plannedPartKeys.set(p, key)
  }
  return key
}

// ---- the comparison of the unsaved-changes guard ----------------------------------------------------------------------------------------------------

const partSignatures = new WeakMap<object, string>()

/** Everything that is stored of a part, as a short text: its bases, source, template, annotations and every flag (the stored form of the list writes it). Made once per part object. */
export function partSignature(part: AssemblyPart): string {
  let sig = partSignatures.get(part)
  if (sig === undefined) {
    const { stored } = storedFormOf([part])
    sig = hash53(JSON.stringify(stored[0]))
    partSignatures.set(part, sig)
  }
  return sig
}

const sortedEntries = (r: Record<string, string>): string => JSON.stringify(Object.entries(r).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))

/**
 * What the guard compares: small, plain data (the parts by a signature, never their sequences). The names of the oligos stand as the NUMBER of names given in this window and whether an oligo list was chosen in it,
 * not as the names: a name is remembered for the oligo's bases in the program's store and the chosen list names the oligos it holds, so the names a plan shows change when the plan lands, without anyone
 * having named anything, and a comparison of the names would call a window that was only opened unsaved.
 */
export function cloningSnapshotOf(input: { parts: readonly AssemblyPart[]; method: Chemistry; steps: CloningSteps; enzymes: string[] | null; overhangs: Record<string, string>; junctionEnzymes: Record<string, string>; overlapSides?: Record<string, string>; list: CloningListBlock; oligoNamesGiven: number; listChosenHere: boolean; familyText?: string }): CloningSnapshot {
  return {
    kind: 'cloning',
    parts: input.parts.map((p): PartSnapshot => ({ id: p.id, name: p.name, sig: partSignature(p) })),
    method: input.method,
    steps: input.steps,
    enzymes: JSON.stringify(input.enzymes),
    overhangs: sortedEntries(input.overhangs),
    junctionEnzymes: sortedEntries(input.junctionEnzymes),
    overlapSides: sortedEntries(input.overlapSides ?? {}),
    list: listBlockSnapshot(CLONING_LIST_MEMBERS, input.list),
    // the names given in this window, and whether an oligo list was chosen in it (the chosen list then names the oligos it holds, and a file written now holds those names)
    oligoNames: `${input.oligoNamesGiven}${input.listChosenHere ? ' list chosen' : ''}`,
    // the constructs of the family: who they are and what each holds (cloningFamily.ts familySignature); a window that is no family has none
    ...(input.familyText ? { family: input.familyText } : {}),
  }
}

/** The question the file was saved with, as the window computes it of its own state (`askedKey`). */
export const savedAskedKey = (d: Pick<CloningDocument, 'parts' | 'method' | 'steps' | 'enzymes' | 'overhangs' | 'junctionEnzymes' | 'overlapSides' | 'plan'>): string =>
  askedKey(d.parts, d.method, d.steps, d.enzymes, choicesByPart(d.overhangs, d.parts), choicesByPart(d.junctionEnzymes, d.parts), overridesOfOptions(d.plan?.options), choicesByPart(d.overlapSides ?? {}, d.parts))

/** Why there is nothing to save in a window that holds this list, or null. */
export const cloningEmptyReason = (parts: readonly unknown[]): string | null => (parts.length ? null : 'The assembly contains no parts.')

// ---- the file ----------------------------------------------------------------------------------------------------------------------------------------

/** What the file holds of ONE construct (the window's own, and each other member of a family): the parts in their stored form and the choices made for them. */
interface CloningMemberFields {
  parts: unknown
  list: CloningListBlock
  method: Chemistry
  steps: CloningSteps
  enzymes: string[] | null
  overhangs: Record<string, string>
  junctionEnzymes: Record<string, string>
  /** Written only where a choice was made: a file without a choice is what it always was. */
  overlapSides?: Record<string, string>
  oligoNames: PrimerNames
  plan: SavedPlan | null
}

/** The family of a window as the file holds it: the member whose id is `activeId` carries nothing but its id and name (it is the top level of the file), the others carry their fields. */
interface FamilyFile {
  activeId: string
  members: ({ id: string; name: string } & Partial<CloningMemberFields>)[]
}

interface CloningFile extends CloningMemberFields {
  format: typeof CLONING_DOCUMENT_FORMAT
  version: typeof CLONING_DOCUMENT_VERSION
  savedAt: string
  sources: StoredSources
  /** Written only by a window that holds a family (cloningFamily.ts): the constructs of the series. A file without it is one construct. */
  family?: FamilyFile
}

/** The fields of one construct as the file writes them (the parts in their stored form are handed in: the writer collects the source constructs of every member into ONE block, each once). */
function memberFieldsOf(doc: CloningDocument, stored: unknown): CloningMemberFields {
  return {
    parts: stored,
    list: listBlockOf(CLONING_LIST_MEMBERS, doc.list),
    method: doc.method,
    steps: doc.steps,
    enzymes: doc.enzymes,
    overhangs: doc.overhangs,
    junctionEnzymes: doc.junctionEnzymes,
    ...(Object.keys(doc.overlapSides ?? {}).length ? { overlapSides: doc.overlapSides } : {}),
    oligoNames: doc.oligoNames,
    plan: doc.plan,
  }
}

export function serializeCloningDocument(doc: CloningDocument): string {
  // the source constructs of every member, each ONCE (a key is made of the bases, so two members that took a part from the same construct share it)
  const sources: StoredSources = {}
  const storedOf = (d: CloningDocument): unknown => {
    const form = storedFormOf(d.parts)
    Object.assign(sources, form.sources)
    return form.stored
  }
  const own = memberFieldsOf(doc, storedOf(doc))
  const family: FamilyFile | undefined = doc.family
    ? { activeId: doc.family.activeId, members: doc.family.members.map((m) => (m.id === doc.family!.activeId ? { id: m.id, name: m.name } : { id: m.id, name: m.name, ...memberFieldsOf(m.doc, storedOf(m.doc)) })) }
    : undefined
  // the order of the keys is the one the file always had (a window that is no family writes the very bytes it wrote before)
  const file: CloningFile = {
    format: CLONING_DOCUMENT_FORMAT,
    version: CLONING_DOCUMENT_VERSION,
    savedAt: new Date().toISOString(),
    parts: own.parts,
    sources,
    list: own.list,
    method: own.method,
    steps: own.steps,
    enzymes: own.enzymes,
    overhangs: own.overhangs,
    junctionEnzymes: own.junctionEnzymes,
    ...(own.overlapSides ? { overlapSides: own.overlapSides } : {}),
    oligoNames: own.oligoNames,
    plan: own.plan,
    ...(family ? { family } : {}),
  }
  return JSON.stringify(file)
}

const NOT_A_FILE = 'The file is not a Custom cloning file (.seqcloning).'
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const isStringRecord = (v: unknown): v is Record<string, string> => isObject(v) && Object.values(v).every((x) => typeof x === 'string')
const isStringArray = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string')

function incomplete(what: string): never {
  throw new Error(`The Custom cloning file is incomplete (${what}).`)
}

/** The plan outcome of a file, or the sentence that says which part of it is missing: what a window reads of a plan without a check would fail on at its first draw. */
function planOfFile(raw: unknown, parts: readonly AssemblyPart[]): SavedPlan | null {
  if (raw === null || raw === undefined) return null
  if (!isObject(raw) || !isObject(raw.outcome) || !isObject(raw.options) || !Array.isArray(raw.extras)) incomplete('plan')
  const outcome = raw.outcome as Record<string, unknown>
  if (raw.extras.length !== parts.length || !raw.extras.every(isObject)) incomplete('plan: the oligos at the ends of the parts')
  if (outcome.failed === true) {
    if (typeof outcome.reason !== 'string' || !isStringArray(outcome.details)) incomplete('plan: the reason of a failed plan')
  } else {
    const lists = ['parts', 'enzymes', 'stages', 'primers', 'junctions', 'products', 'amplicons', 'warnings'] as const
    for (const k of lists) if (!Array.isArray(outcome[k])) incomplete(`plan: ${k}`)
    const v = outcome.verification
    if (typeof outcome.target !== 'string' || !isObject(v) || typeof v.circleEqualsTarget !== 'boolean' || !isStringArray(v.problems)) incomplete('plan: the verdict')
    const known = new Set(parts.map((p) => p.id))
    for (const span of outcome.parts as Record<string, unknown>[]) {
      // a part of the plan is made of the parts of the list it names; without a list of members it is the part of its own id (cloningProduct.ts productOfPlan reads it so)
      const members = Array.isArray(span.members) && span.members.length ? (span.members as Record<string, unknown>[]) : [span]
      for (const m of members) if (typeof m.id !== 'string' || !known.has(m.id)) incomplete('plan: it names a part that the file does not hold')
    }
  }
  return { outcome: outcome as unknown as PlanOutcome, options: raw.options as unknown as PlanOptions, extras: raw.extras as Record<string, unknown>[] }
}

/** The fields of ONE construct of a file (the top level, or a member of a family), read and checked; `sources` are the source constructs of the whole file. */
function readMemberFields(raw: Record<string, unknown>, sources: Record<string, unknown>): CloningDocument {
  if (!Array.isArray(raw.parts)) incomplete('parts missing')
  // a part that points at a source construct the file does not hold would lose its PCR template without a word
  for (const p of raw.parts as Record<string, unknown>[]) {
    if (!isObject(p) || typeof p.id !== 'string' || typeof p.name !== 'string' || typeof p.sequence !== 'string' || !/^[A-Za-z]+$/.test(p.sequence)) incomplete('a part has no bases')
    if (p.tk !== undefined && !(typeof p.tk === 'string' && p.tk in sources)) incomplete(`the construct that the part ${p.name} was taken from is missing`)
  }
  const parts = partsOfStoredForm(raw.parts, sources as StoredSources)
  if (parts.length !== raw.parts.length) incomplete('a part could not be read')
  if (new Set(parts.map((p) => p.id)).size !== parts.length) incomplete('two parts have the same id')
  // the writer of this version always writes the block `list`: a file without it was written by an earlier version of the program (its list values stood at the top level of the file); saying "incomplete"
  // of a file that was complete when it was saved is not what was tested (#23, and 29.11.2026: an old file of the same name was taken for the one just saved)
  if (raw.list === undefined) throw new Error('The Custom cloning file was saved by an earlier version of the program and cannot be opened.')
  const list = readListBlock(CLONING_LIST_MEMBERS, raw.list, incomplete)
  const method = raw.method as Chemistry
  const steps = raw.steps as CloningSteps
  if (!METHODS.includes(method) || !STEPS.includes(steps)) incomplete('method or steps missing')
  if (!(raw.enzymes === null || isStringArray(raw.enzymes))) incomplete('enzymes')
  if (!isStringRecord(raw.overhangs) || !isStringRecord(raw.junctionEnzymes) || !isStringRecord(raw.oligoNames)) incomplete('choices')
  // the sides of the overlaps are new (a file of an earlier build has none): absent is no choice, present has to be a record like the others
  if (raw.overlapSides !== undefined && !isStringRecord(raw.overlapSides)) incomplete('choices')
  return {
    parts,
    method,
    steps,
    enzymes: raw.enzymes,
    overhangs: raw.overhangs,
    junctionEnzymes: raw.junctionEnzymes,
    overlapSides: raw.overlapSides ?? {},
    list,
    oligoNames: raw.oligoNames,
    plan: planOfFile(raw.plan, parts),
  }
}

/** The family of a file: at least two members with different ids, one of them the active one, which is the top level of the file (`own`). */
function readFamily(raw: unknown, sources: Record<string, unknown>, own: CloningDocument): CloningFamilyDocument {
  if (!isObject(raw) || typeof raw.activeId !== 'string' || !Array.isArray(raw.members)) incomplete('family')
  // the member that is the window's own is the top level of the file: it has to be one of them, or the others would be read without what they hold
  if (!raw.members.some((m) => isObject(m) && m.id === raw.activeId)) incomplete('family: the member on screen is not among the members')
  const ids = new Set<string>()
  const members = (raw.members as unknown[]).map((m): CloningFamilyMemberDocument => {
    if (!isObject(m) || typeof m.id !== 'string' || typeof m.name !== 'string') incomplete('a family member has no name')
    if (ids.has(m.id)) incomplete('two family members have the same id')
    ids.add(m.id)
    return { id: m.id, name: m.name, doc: m.id === raw.activeId ? own : readMemberFields(m, sources) }
  })
  if (members.length < 2 || !ids.has(raw.activeId)) incomplete('family')
  return { activeId: raw.activeId, members }
}

/**
 * Read a `.seqcloning`. Throws with a sentence naming what was tested when the text is not one: not JSON, not this format, a newer version, a part or a source that is not there.
 */
export function parseCloningDocument(text: string): CloningDocument {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    throw new Error(NOT_A_FILE)
  }
  if (!isObject(raw) || raw.format !== CLONING_DOCUMENT_FORMAT) throw new Error(NOT_A_FILE)
  if (raw.version !== CLONING_DOCUMENT_VERSION) throw new Error(`The Custom cloning file was saved by a newer version (format ${String(raw.version)}).`)
  if (!Array.isArray(raw.parts)) incomplete('parts missing')
  const sources = raw.sources
  if (!isObject(sources) || !Object.values(sources).every((s) => isObject(s) && typeof s.sequence === 'string' && typeof s.circular === 'boolean' && (s.name === undefined || typeof s.name === 'string') && (s.genbank === undefined || typeof s.genbank === 'string'))) incomplete('source constructs missing')
  const doc = readMemberFields(raw, sources)
  return raw.family === undefined ? doc : { ...doc, family: readFamily(raw.family, sources, doc) }
}

/** The document a window was opened from, in the payload the Workspace hands the window; undefined for a window that was opened empty (`{}`). */
export function cloningDocumentOfPayload(payload: unknown): CloningDocument | undefined {
  const d = isObject(payload) ? payload.document : undefined
  return isObject(d) && Array.isArray(d.parts) ? (d as unknown as CloningDocument) : undefined
}

/**
 * What the list of a window starts with, where the payload says (issue #242): the parts, the name and the setting of the file the window was opened from, or the content `seed` that a hand-over (the blocks of a
 * design) opened the window with. Undefined for a window opened empty: its list is then the remembered one (the first window) or none (a window opened beside another).
 */
export function listSeedOfPayload(payload: unknown): AssemblyListState | undefined {
  const doc = cloningDocumentOfPayload(payload)
  if (doc) return { parts: doc.parts, name: doc.list.name, annotate: doc.list.annotateParts }
  const seed = isObject(payload) ? payload.seed : undefined
  return isObject(seed) && Array.isArray(seed.parts) ? (seed as unknown as AssemblyListState) : undefined
}
