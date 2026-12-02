// A saved Golden Gate window (`.seqgoldengate`, 29.11.2026): the file a window is written to and the window that opens from it. Written and opened through the app's own Save / Save as / File > Open
// (workspace/toolDocuments.ts), like a sequence and like an alignment.
//
// WHAT IS STORED: everything the window needs to come back EXACTLY as it was, on this or another PC, without the folders of the kit: THE PLASMIDS THEMSELVES, each as a full record (its bases,
// its topology, every annotation with its qualifiers and the segments of a joined one: whatever the digest, the ring search and the product read of it), in the order they were chosen, each with the
// chosen part as the window held it (the folder and path it was chosen from, which are information and never the source, and every flag the window keeps of it); the overhang SYSTEM in force, as it was
// (a system of the user's own too: it is no entry of this PC's list); the ENZYME as it was defined when the file was saved (a custom enzyme of this PC, or a shipped one the user redefined under its
// name, cuts the same plasmids at other places); and the LIST-LEVEL VALUES in one named block `list` next to the plasmids (today the name typed for the product; see `GOLDEN_GATE_LIST_MEMBERS`).
//
// Before, a chosen plasmid was a REFERENCE (folder identity and path) into folders that need not exist on another PC, so there was nothing to save that would open elsewhere. Which ring the chosen
// plasmids close, the order of its parts and the orientation of each are found by the ring search from these records (assemble.ts solveRings), the same function the window runs, with no choice of the
// user in between, so they are not stored: the ring is what the stored plasmids make, and the gate for this file compares the product of the opened window with the original's, byte for byte.
//
// Pure: no React, no store.
import type { Enzyme } from '../../enzymes/enzymeTypes'
import { hash53 } from '../../util/hash53'
import { idOfFile, type SearchFeature, type SearchRecord } from '../../search/librarySearch'
import type { GoldenGateSnapshot, PartSnapshot } from '../../workspace/describeChanges'
import { listBlockOf, listBlockSnapshot, readListBlock, type ListMembers } from '../../workspace/toolDocumentListBlock'
import type { ChosenPart } from './chosenParts'
import { idsOfChosen } from './chosenParts'
import { normalizeSystem, type OverhangSystem } from './overhangSystems'
import { recordName } from './fragmentIndex'

export const GOLDEN_GATE_DOCUMENT_FORMAT = 'seqeditor-golden-gate'
export const GOLDEN_GATE_DOCUMENT_VERSION = 1

/**
 * The list-level values of the window, the block `list` of the file next to the plasmids (workspace/toolDocumentListBlock.ts): the setting of the whole assembly "Annotate parts" and the name typed for the
 * product. A new one is one line in this type, one in `GOLDEN_GATE_LIST_MEMBERS` and the wiring of the value in the window; the file's layout does not change. (The switch of a single plasmid is no list-level
 * value: it is a field of its chosen part and travels with it.)
 */
export type GoldenGateListBlock = { annotateParts: boolean; productName: string; reaction: string }
export const GOLDEN_GATE_LIST_MEMBERS: ListMembers<GoldenGateListBlock> = {
  /** The setting of the whole assembly "Annotate parts": whether its plasmids are written as features named after them, and the default of a plasmid chosen later (on where nothing was chosen). */
  annotateParts: { default: true, changed: 'Annotate parts changed' },
  /** What the user typed in the product name field ('' = the default, "Assembly of N parts"). */
  productName: { default: '', changed: 'Product name changed' },
  /** The settings of the reaction the user changed from the defaults, as one text (reactionSettings.ts `serializeReactionOverrides`); '' = none changed. */
  reaction: { default: '', changed: 'Reaction settings changed' },
}

/** What the window needs of a plasmid to cut it, search the rings and write the product. */
export interface SavedRecord {
  folderName: string
  displayName: string
  circular: boolean
  sequence: string
  features: SearchFeature[]
}

export interface SavedPlasmid {
  /** The chosen part as the window held it: folder and path (where it was chosen from; information) and every other field the window keeps of it. */
  chosen: ChosenPart
  record: SavedRecord
}

/** The window of Golden Gate as a document. */
export interface GoldenGateDocument {
  /** The plasmids, in the order they were chosen (the ring search starts from the first). */
  plasmids: SavedPlasmid[]
  system: OverhangSystem
  /** The enzyme as it was defined when the file was saved; null where the system's enzyme was unknown to the window. */
  enzyme: Enzyme | null
  /** The list-level values: the block `list` of the file. */
  list: GoldenGateListBlock
}

// ---- from the window to the document and back -----------------------------------------------------------------------------------------------------

/** The record a plasmid is saved with, from the library record of its file. */
export function savedRecordOf(rec: Pick<SearchRecord, 'folderName' | 'displayName' | 'circular' | 'sequence' | 'features'>): SavedRecord {
  return { folderName: rec.folderName, displayName: rec.displayName, circular: rec.circular, sequence: rec.sequence, features: rec.features }
}

/**
 * The chosen parts of a window as saved plasmids: each chosen part that names a record that is there now (`recordOf` by the id the window's lists carry it under), in the order they were chosen.
 * A chosen part whose record is not there (its folder was taken away) is no part of the assembly on screen, and is not saved. The chosen part travels as it is: the fields the code does not know are the fields
 * of a switch some later change gives the part, and they come back with it.
 */
export function savedPlasmidsOf(chosen: readonly ChosenPart[], folders: readonly string[], recordOf: (id: string) => SearchRecord | undefined): SavedPlasmid[] {
  const out: SavedPlasmid[] = []
  for (const c of chosen) {
    const [id] = idsOfChosen([c], folders)
    const rec = id === undefined ? undefined : recordOf(id)
    if (rec) out.push({ chosen: c, record: savedRecordOf(rec) })
  }
  return out
}

/** The identities of the folders the window works with: those of the folders it has now, then every folder a saved plasmid was chosen from that is not among them (so each has a number that the ids of the lists can carry). */
export function foldersWithSaved(live: readonly string[], plasmids: readonly SavedPlasmid[]): string[] {
  const out = [...live]
  for (const p of plasmids) if (!out.includes(p.chosen.folder)) out.push(p.chosen.folder)
  return out
}

/** The records of the saved plasmids, numbered by `folders` (`foldersWithSaved`), so that the id of a saved plasmid is the id the window's lists give the same file where its folder is among them. */
export function recordsOfSaved(plasmids: readonly SavedPlasmid[], folders: readonly string[]): SearchRecord[] {
  return plasmids.map((p): SearchRecord => ({
    folderIdx: folders.indexOf(p.chosen.folder),
    folderName: p.record.folderName,
    rel: p.chosen.rel,
    displayName: p.record.displayName,
    comments: [],
    circular: p.record.circular,
    length: p.record.sequence.length,
    sequence: p.record.sequence,
    features: p.record.features,
  }))
}

// ---- the comparison of the unsaved-changes guard ----------------------------------------------------------------------------------------------------

const featureSignatures = new WeakMap<object, string>()

/** A short text for what a plasmid is: its bases, topology and annotations. Made once per list of features (a record of the index is not changed in place). */
function recordSignature(rec: Pick<SearchRecord, 'circular' | 'sequence' | 'features'>): string {
  let features = featureSignatures.get(rec.features)
  if (features === undefined) {
    features = hash53(JSON.stringify(rec.features))
    featureSignatures.set(rec.features, features)
  }
  return `${rec.circular ? 'c' : 'l'}${rec.sequence.length}:${hash53(rec.sequence)}:${features}`
}

/** What the guard compares: the chosen plasmids (who, what each is and the fields of the chosen part), the system and the list-level values. */
export function goldenGateSnapshotOf(plasmids: readonly SavedPlasmid[], system: OverhangSystem | undefined, list: GoldenGateListBlock): GoldenGateSnapshot {
  return {
    kind: 'golden-gate',
    parts: plasmids.map((p): PartSnapshot => ({ id: `${p.chosen.folder}\u0001${p.chosen.rel}`, name: recordName({ displayName: p.record.displayName } as SearchRecord), sig: `${recordSignature(p.record)}|${JSON.stringify(p.chosen)}` })),
    // the fields in a fixed order: the same system read from the store, from a file and through `normalizeSystem` has its keys in another order
    system: JSON.stringify(system ? [system.id, system.name, system.enzyme, system.overhangs, system.placeholders ?? null, !!system.builtIn] : null),
    list: listBlockSnapshot(GOLDEN_GATE_LIST_MEMBERS, list),
  }
}

/** Why there is nothing to save in a window that holds these plasmids, or null. */
export const goldenGateEmptyReason = (plasmids: readonly unknown[]): string | null => (plasmids.length ? null : 'The assembly contains no plasmids.')

// ---- the file ----------------------------------------------------------------------------------------------------------------------------------------

interface GoldenGateFile {
  format: typeof GOLDEN_GATE_DOCUMENT_FORMAT
  version: typeof GOLDEN_GATE_DOCUMENT_VERSION
  savedAt: string
  plasmids: SavedPlasmid[]
  list: GoldenGateListBlock
  system: OverhangSystem
  enzyme: Enzyme | null
}

export function serializeGoldenGateDocument(doc: GoldenGateDocument): string {
  const file: GoldenGateFile = {
    format: GOLDEN_GATE_DOCUMENT_FORMAT,
    version: GOLDEN_GATE_DOCUMENT_VERSION,
    savedAt: new Date().toISOString(),
    plasmids: doc.plasmids,
    list: listBlockOf(GOLDEN_GATE_LIST_MEMBERS, doc.list),
    system: doc.system,
    enzyme: doc.enzyme,
  }
  return JSON.stringify(file)
}

const NOT_A_FILE = 'The file is not a Modular cloning file (.seqgoldengate).'
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v)

function incomplete(what: string): never {
  throw new Error(`The Modular cloning file is incomplete (${what}).`)
}

function featureOfFile(raw: unknown, plasmid: string): SearchFeature {
  const f = raw as Record<string, unknown>
  const ok =
    isObject(f) &&
    typeof f.name === 'string' &&
    typeof f.type === 'string' &&
    isInt(f.start) &&
    isInt(f.end) &&
    (f.strand === 1 || f.strand === -1) &&
    isObject(f.qualifiers) &&
    Object.values(f.qualifiers).every((q) => Array.isArray(q) && q.every((x) => typeof x === 'string')) &&
    (f.locations === undefined || (Array.isArray(f.locations) && f.locations.every((l) => isObject(l) && isInt(l.start) && isInt(l.end))))
  if (!ok) incomplete(`an annotation of ${plasmid} cannot be read`)
  return f as unknown as SearchFeature
}

function enzymeOfFile(raw: unknown): Enzyme | null {
  if (raw === null) return null
  const e = raw as Record<string, unknown>
  const ok =
    isObject(e) &&
    typeof e.name === 'string' &&
    typeof e.site === 'string' &&
    typeof e.forwardRegex === 'string' &&
    typeof e.reverseRegex === 'string' &&
    typeof e.topSnipOffset === 'number' &&
    typeof e.bottomSnipOffset === 'number'
  if (!ok) incomplete('the enzyme')
  return e as unknown as Enzyme
}

/**
 * Read a `.seqgoldengate`. Throws with a sentence naming what was tested when the text is not one: not JSON, not this format, a newer version, a plasmid without bases, an annotation
 * that cannot be read, a system or an enzyme that is not there.
 */
export function parseGoldenGateDocument(text: string): GoldenGateDocument {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    throw new Error(NOT_A_FILE)
  }
  if (!isObject(raw) || raw.format !== GOLDEN_GATE_DOCUMENT_FORMAT) throw new Error(NOT_A_FILE)
  if (raw.version !== GOLDEN_GATE_DOCUMENT_VERSION) throw new Error(`The Modular cloning file was saved by a newer version (format ${String(raw.version)}).`)
  if (!Array.isArray(raw.plasmids)) incomplete('plasmids missing')
  const plasmids = raw.plasmids.map((p: unknown): SavedPlasmid => {
    if (!isObject(p) || !isObject(p.chosen) || typeof p.chosen.folder !== 'string' || typeof p.chosen.rel !== 'string' || !isObject(p.record)) incomplete('a plasmid is not there')
    const r = p.record
    if (typeof r.sequence !== 'string' || !/^[A-Za-z]+$/.test(r.sequence) || typeof r.circular !== 'boolean' || typeof r.displayName !== 'string' || typeof r.folderName !== 'string' || !Array.isArray(r.features))
      incomplete(`the plasmid ${String(p.chosen.rel)} has no bases`)
    return {
      chosen: p.chosen as unknown as ChosenPart,
      record: { folderName: r.folderName, displayName: r.displayName, circular: r.circular, sequence: r.sequence, features: r.features.map((f) => featureOfFile(f, r.displayName as string)) },
    }
  })
  // the writer of this version always writes the block `list`: a file without it was written by an earlier version of the program, and is not an incomplete file of this one (#23)
  if (raw.list === undefined) throw new Error('The Modular cloning file was saved by an earlier version of the program and cannot be opened.')
  const list = readListBlock(GOLDEN_GATE_LIST_MEMBERS, raw.list, incomplete)
  const normalized = normalizeSystem(raw.system)
  if (!normalized) incomplete('the overhang system')
  // `normalizeSystem` is the reading of a system from the store and drops what a store does not keep: the flag that says the system is shipped with the program is kept here
  const system: OverhangSystem = { ...normalized, ...(isObject(raw.system) && raw.system.builtIn === true ? { builtIn: true } : {}) }
  return { plasmids, system, enzyme: enzymeOfFile(raw.enzyme === undefined ? null : raw.enzyme), list }
}

/** The document a window was opened from, in the payload the Workspace hands the window; undefined for a window that was opened empty (`{}`). */
export function goldenGateDocumentOfPayload(payload: unknown): GoldenGateDocument | undefined {
  const d = isObject(payload) ? payload.document : undefined
  return isObject(d) && Array.isArray(d.plasmids) ? (d as unknown as GoldenGateDocument) : undefined
}

/** The id the window's lists give a saved plasmid, given the folders it works with (`foldersWithSaved`): `idOfFile` of its folder's number and its path. */
export const idOfSaved = (p: SavedPlasmid, folders: readonly string[]): string => idOfFile(folders.indexOf(p.chosen.folder), p.chosen.rel)
