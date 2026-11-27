// What CHANGED between the .sbd we opened and the document as it stands now — expressed as the
// operations a `.sbd` writer can apply.
//
// This is the piece the app has never had. It holds two STATES (the file as parsed, and the live
// document) but the `.sbd` format is written in terms of OPERATIONS: delete this slot, append that
// record, move these bases. Saving without this translation would mean rewriting the whole file,
// which is exactly what nobody can do — the format is only partly decoded, and the undecoded parts
// have to be carried over untouched. So: diff the two states, name the operations, and let the
// caller apply the ones that are implemented and refuse the rest by name. A colour is not part of
// the diff: it is view state, and a `.sbd` save writes only the information (22.11.2026).
//
// Deliberately pure and UI-free: no store, no OVE, no file system. The save itself is `sbdSave.ts`
// -> `sbdApplyOps.ts`; this module only names what changed.

import { remapCoordinate } from './sbdSequence.ts'

/** An annotation as both sides of the diff express it. Coordinates are 0-based inclusive. */
export interface DiffFeature {
  /** Stable across the session — how a rename is told apart from a delete plus an add. */
  id: string
  name: string
  type: string
  start: number
  end: number
  forward: boolean
  /** Every segment of a JOIN, 0-based inclusive, in order. Absent for an annotation of one segment. */
  locations?: { start: number; end: number }[]
  /** The record's qualifiers, in the shape the parser produces. A change is written (`renoteFeature`). */
  notes?: Record<string, string[]>
  /** Which OVE bucket it came from. A `.sbd` has ONE kind of record, but the reader routes a
   *  primer-typed record into `.primers` — so a diff reading `.features` alone is blind to every
   *  primer in the file, and this app writes primers constantly. */
  bucket?: 'feature' | 'primer'
}

export interface DiffState {
  sequence: string
  features: DiffFeature[]
  /** Circular or linear. Left out by a caller that does not know it; then it is not compared. */
  circular?: boolean
}

/** Bases changed. `start` is 1-based, matching `sbdSequence.SequenceEdit`. */
export interface BaseEditOp {
  kind: 'baseEdit'
  start: number
  deleted: number
  inserted: string
}

export type SbdOp =
  | BaseEditOp
  | { kind: 'addFeature'; feature: DiffFeature }
  | { kind: 'deleteFeature'; feature: DiffFeature }
  | { kind: 'renameFeature'; id: string; from: string; to: string }
  | { kind: 'retypeFeature'; id: string; name: string; from: string; to: string }
  | {
      kind: 'moveFeature'
      id: string
      from: { start: number; end: number; forward: boolean }
      to: { start: number; end: number; forward: boolean }
      /** The annotation did NOT move in the document: the record is written where the document has
       *  it, because the base edit of this save would leave it somewhere else (see `diffSbdOps`). */
      keep?: true
    }
  | { kind: 'renoteFeature'; id: string; name: string; keys: string[] }
  | { kind: 'setTopology'; circular: boolean }

/**
 * Which operations the writer performs; an operation outside this set is refused BY NAME.
 *
 * Every operation the diff produces is in it. Until 2026-11-24 a colour change was diffed as
 * `recolorFeature` and refused here; it is no operation any more (a colour is view state,
 * 22.11.2026: only the information counts). A new kind of operation stays refused by name until
 * the writer performs it.
 *
 * `addFeature` and `renoteFeature` were refused until 2026-11-22 for want of a way to write a
 * record's qualifier text and of a record to pattern a new one on. A record is now built from its
 * fields (`sbdRecordLayout.buildRecord`, every corpus record reproduced byte for byte) and an edited
 * qualifier replaces its own entries only (`sbdQualifiers.replaceQualifierValues`).
 */
export const IMPLEMENTED_OPS: ReadonlySet<SbdOp['kind']> = new Set([
  'baseEdit',
  'deleteFeature',
  'renameFeature',
  'retypeFeature',
  'moveFeature',
  'addFeature',
  'renoteFeature',
  'setTopology',
])

/**
 * The ONE base edit that turns `before` into `after`.
 *
 * Computed as common prefix + common suffix, which yields a single replacement covering everything
 * that moved. Two separate edits in one session therefore come back as one wider edit spanning both
 * — coarser than necessary, and correct FOR THE BASES. It is NOT correct for the annotations: the
 * writer moves every stored coordinate across the edit (`remapCoordinate`), and a coordinate inside
 * a replaced stretch collapses onto the base in front of it. Two point substitutions at 500 and 3000
 * are one "replacement" of 2501 bases, and every annotation boundary between them landed on 499
 * while the document had not moved one of them (whole-app review 22.11.2026). So the annotations
 * are never left to this edit alone: `diffSbdOps` writes each record where the DOCUMENT has it
 * whenever the edit would leave it somewhere else.
 *
 * Returns null when the sequences are identical.
 */
export function diffSequence(before: string, after: string): BaseEditOp | null {
  if (before === after) return null
  let prefix = 0
  const maxPrefix = Math.min(before.length, after.length)
  while (prefix < maxPrefix && before[prefix] === after[prefix]) prefix++
  let suffix = 0
  const maxSuffix = Math.min(before.length, after.length) - prefix
  while (suffix < maxSuffix && before[before.length - 1 - suffix] === after[after.length - 1 - suffix]) suffix++
  return {
    kind: 'baseEdit',
    start: prefix + 1, // 1-based, as the writer wants it
    deleted: before.length - prefix - suffix,
    inserted: after.slice(prefix, after.length - suffix),
  }
}

const segmentsKey = (f: DiffFeature): string =>
  (f.locations && f.locations.length > 1 ? f.locations : [{ start: f.start, end: f.end }]).map((l) => `${l.start}-${l.end}`).join(',')

const sameSpan = (a: DiffFeature, b: DiffFeature): boolean =>
  a.start === b.start && a.end === b.end && a.forward === b.forward && segmentsKey(a) === segmentsKey(b)

/** The coordinate pair a record holds for a feature: 1-based, an origin-spanning end beyond the sequence length (as `sbdApplyOps.rewriteRecord` writes it). */
const storedPair = (f: { start: number; end: number }, seqLength: number): [number, number] => [f.start + 1, f.end + 1 + (f.end < f.start ? seqLength : 0)]

/**
 * True when the base edit of this save leaves the feature's record exactly where the document has
 * the feature afterwards. The writer applies the base edit first, and that moves every stored
 * coordinate (`sbdDocument.editBases` -> `remapCoordinate`); this asks the same function what it
 * will do, so the two cannot disagree about it.
 */
function baseEditLeavesInPlace(old: DiffFeature, now: DiffFeature, edit: BaseEditOp, beforeLength: number, afterLength: number): boolean {
  const [a, b] = storedPair(old, beforeLength)
  const [wantA, wantB] = storedPair(now, afterLength)
  return remapCoordinate(a, edit, beforeLength) === wantA && remapCoordinate(b, edit, beforeLength) === wantB
}

/**
 * Every operation needed to turn `before` into `after`, in the order a writer should apply them.
 *
 * Features are matched by ID, not by name or position. That is the whole reason a rename can be told
 * from a delete-plus-add: the same annotation keeps its id while its name changes. Matching by name
 * would call a rename "delete X, add Y", which in this format means removing a record and appending
 * a new one at the END of the directory — the feature would silently change slot order, and the two
 * files would no longer diff cleanly against each other. Matching by position would break on a move.
 *
 * Ordering: the base edit comes FIRST. Every annotation coordinate is expressed against the sequence,
 * so a writer that appended a feature before shifting the bases would have to re-map the coordinates
 * it just wrote. Deletes then run before adds, so the directory does not grow and shrink around a
 * slot that is about to disappear anyway.
 */
export function diffSbdOps(before: DiffState, after: DiffState): SbdOp[] {
  const ops: SbdOp[] = []

  const baseEdit = diffSequence(before.sequence, after.sequence)
  if (baseEdit) ops.push(baseEdit)

  const beforeById = new Map(before.features.map((f) => [f.id, f]))
  const afterById = new Map(after.features.map((f) => [f.id, f]))

  for (const old of before.features) {
    if (!afterById.has(old.id)) ops.push({ kind: 'deleteFeature', feature: old })
  }
  for (const now of after.features) {
    const old = beforeById.get(now.id)
    if (!old) {
      ops.push({ kind: 'addFeature', feature: now })
      continue
    }
    if (old.name !== now.name) ops.push({ kind: 'renameFeature', id: now.id, from: old.name, to: now.name })
    if (old.type !== now.type) ops.push({ kind: 'retypeFeature', id: now.id, name: now.name, from: old.type, to: now.type })
    if (!sameSpan(old, now)) {
      ops.push({
        kind: 'moveFeature',
        id: now.id,
        from: { start: old.start, end: old.end, forward: old.forward },
        to: { start: now.start, end: now.end, forward: now.forward },
      })
    } else if (baseEdit && !baseEditLeavesInPlace(old, now, baseEdit, before.sequence.length, after.sequence.length)) {
      // THE DOCUMENT IS THE TRUTH FOR EVERY ANNOTATION. This one did not move in the document, but
      // the base edit would move its record (it lies inside the replaced stretch of a wide edit, or
      // behind an edit that changes the length). Without this op nothing would put it back.
      ops.push({
        kind: 'moveFeature',
        id: now.id,
        from: { start: old.start, end: old.end, forward: old.forward },
        to: { start: now.start, end: now.end, forward: now.forward },
        keep: true,
      })
    }
    // Qualifiers are diffed key by key; a colour is not diffed at all (view state: a `.sbd` save writes only the information, 22.11.2026).
    const keys = changedNoteKeys(old.notes, now.notes)
    if (keys.length) ops.push({ kind: 'renoteFeature', id: now.id, name: now.name, keys })
  }
  if (before.circular !== undefined && after.circular !== undefined && before.circular !== after.circular) {
    ops.push({ kind: 'setTopology', circular: after.circular })
  }
  return ops
}

/**
 * The qualifier keys whose value differs — added, removed or changed.
 *
 * Key by key rather than by comparing the two objects whole: a refusal has to NAME what it is about
 * ("/note on oDC050"), and a whole-object comparison can only say that something differs.
 */
/**
 * One qualifier's values as a single comparable string.
 *
 * The separator is built with `String.fromCharCode`, not typed into the file: a raw C0 byte in a
 * source file makes git treat it as binary and the diff unreviewable, which is what
 * `noRawControlChars.test.ts` exists to catch (five modules had done it). And a separator there must
 * be, or `['a','b']` would compare equal to `['ab']`.
 */
const SEP = String.fromCharCode(1)
const join = (values: string[] | undefined): string => (values ?? []).join(SEP)

export function changedNoteKeys(
  before: Record<string, string[]> | undefined,
  after: Record<string, string[]> | undefined,
): string[] {
  const a = before ?? {}
  const b = after ?? {}
  const out: string[] = []
  for (const k of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) {
    if (join(a[k]) !== join(b[k])) out.push(k)
  }
  return out
}

export interface OpPlan {
  ops: SbdOp[]
  /** Operations this build can actually write. */
  supported: SbdOp[]
  /** Operations outside `IMPLEMENTED_OPS` — named, so a refusal can say what it is about. Empty while every kind is written. */
  unsupported: SbdOp[]
}

/** Human-readable, for a dialog or a refusal message. English. */
export function describeOp(op: SbdOp): string {
  switch (op.kind) {
    case 'baseEdit': {
      if (op.deleted === 0) return `insert ${op.inserted.length} bases at ${op.start}`
      if (op.inserted.length === 0) return `delete ${op.deleted} bases at ${op.start}`
      return `replace ${op.deleted} bases at ${op.start} with ${op.inserted.length}`
    }
    case 'addFeature':
      return `add feature "${op.feature.name}"`
    case 'deleteFeature':
      return `delete feature "${op.feature.name}"`
    case 'renameFeature':
      return `rename "${op.from}" to "${op.to}"`
    case 'retypeFeature':
      return `change "${op.name}" from ${op.from} to ${op.to}`
    case 'moveFeature':
      return `move a feature from ${op.from.start}..${op.from.end} to ${op.to.start}..${op.to.end}`
    case 'renoteFeature':
      return `change ${op.keys.map((k) => `/${k}`).join(', ')} on "${op.name}"`
    case 'setTopology':
      return `set the topology to ${op.circular ? 'circular' : 'linear'}`
  }
}

/** Split a diff into what can be written now and what cannot. */
export function planSbdWrite(before: DiffState, after: DiffState): OpPlan {
  const ops = diffSbdOps(before, after)
  return {
    ops,
    supported: ops.filter((o) => IMPLEMENTED_OPS.has(o.kind)),
    unsupported: ops.filter((o) => !IMPLEMENTED_OPS.has(o.kind)),
  }
}
