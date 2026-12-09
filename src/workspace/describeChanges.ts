// What actually changed in a document since it was last saved — the lines the unsaved-close guard
// shows (issue #96: "if i had it open the whole day and close after 7h, i am not sure if i made
// actual changes or just played around").
//
// It compares the SAME snapshot the dirty check compares, so the dialog can never claim a change
// the guard did not see, or stay silent about one it did. Deriving the wording from a second,
// hand-kept description of "what counts as a change" is how the two drift apart.
//
// Every line names the thing that changed, not the category it falls into: a user
// who reads "bla, ori" knows whether the day's work is worth keeping; "3 features changed" does not.
import { listBlockLines, type ListSnapshot } from './toolDocumentListBlock'

/** One annotation, reduced to the fields a change is visible in. */
interface Anno {
  id: string
  name: string
  start?: number
  end?: number
  type?: string
  strand?: number
  /** The arrowhead as the annotation dialog sets it, with the strand flag: "both" and "none" leave `strand` at 1. */
  direction?: string
  /** The segments of a joined annotation; two annotations with the same outer ends can differ in them. */
  segments?: string
  /** The qualifiers of the annotation (/note, /product, /gene ...: the notes of the annotation dialog); a save writes them. */
  qualifiers?: string
  /** The bases a primer carries of its own (an oligo that is not the template base for base); a save writes them. */
  bases?: string
}

export interface SequenceSnapshot {
  kind: 'sequence'
  sequence: string
  features: Anno[]
  primers: Anno[]
  /** The record's own name and description (Properties, General); a save writes both. */
  name?: string
  description?: string
  /** The Parts of the record, where it has any: a GenBank save writes them like features. */
  parts?: Anno[]
  /** Circular or linear (Properties, General): a GenBank save writes it into the LOCUS line, a .sbd save into the file (whole-app review
   *  level C, c4-03: OVE's "Linear" changes nothing else when no annotation crosses the origin, and the change went unnoticed). */
  circular?: boolean
}

export interface DesignSnapshot {
  kind: 'design'
  title: string
  boxes: { id?: string; label?: string }[]
  /** The setting "Annotate blocks" where it is off (a change of it is a change of the file). */
  annotateBlocks?: false
}

/** An alignment window (savable since 2026-09-27): which reads it holds, which are ticked, and
 *  which reads the alignment on screen was computed from. */
export interface AlignmentSnapshot {
  kind: 'alignment'
  reads: string[]
  selected: string[]
  aligned: string[] | null
}

/** One part of a Custom cloning list or one plasmid of a Golden Gate assembly, for the comparison: who it is, what it is called and a signature of everything else that is stored of it. */
export interface PartSnapshot {
  id: string
  name: string
  sig: string
}

/** A Custom cloning window (savable since 2026-11-29): the parts of its list and the choices it was asked with. Text, so that the comparison is a string comparison and a line can say which choice changed. */
export interface CloningSnapshot {
  kind: 'cloning'
  parts: PartSnapshot[]
  method: string
  steps: string
  enzymes: string
  overhangs: string
  junctionEnzymes: string
  /** Gibson: the amplicon chosen to carry the overlap of a junction, by junction (absent in a snapshot of an earlier build: no choice). */
  overlapSides?: string
  /** The list-level values (the block `list` of the file, toolDocumentListBlock.ts), each with the line the close question shows when it changes. */
  list: ListSnapshot
  oligoNames: string
  /** The constructs of the family the window holds and what each holds, as one text (absent: the window is no family). */
  family?: string
}

/** A Golden Gate window (savable since 2026-11-29): the plasmids chosen, in the order they were chosen, the system in force and the list-level values (the block `list` of the file). */
export interface GoldenGateSnapshot {
  kind: 'golden-gate'
  parts: PartSnapshot[]
  system: string
  list: ListSnapshot
}

export type DocSnapshot = SequenceSnapshot | DesignSnapshot | AlignmentSnapshot | CloningSnapshot | GoldenGateSnapshot | null

/** A field of an annotation as one comparable string; undefined when the annotation has none, so it leaves no trace in the snapshot. */
const stated = (v: unknown): string | undefined => {
  if (v === undefined || v === null) return undefined
  if (typeof v === 'object' && Object.keys(v as object).length === 0) return undefined
  return JSON.stringify(v)
}

/**
 * OVE keeps features and primers as id-keyed OBJECTS, not arrays — accept either.
 *
 * The list holds EVERYTHING A SAVE WRITES for an annotation, not only what the change lines can name (whole-app review 22.11.2026): the
 * arrowhead and the strand flag, the segments of a join, the qualifiers and a primer's bases. It used to stop at name, range, type and
 * strand, so a qualifier added in the annotation dialog or a direction set to "both" left the snapshot identical: no dot on the pill, no
 * question on close, and the edit was gone. Only fields that are written to the file belong here; a field OVE computes for display would
 * mark a document unsaved by merely looking at it.
 */
export function toAnnoList(coll: unknown): Anno[] {
  const raw: unknown[] = Array.isArray(coll)
    ? coll
    : coll && typeof coll === 'object'
      ? Object.values(coll as Record<string, unknown>)
      : []
  return raw
    .filter((a): a is Record<string, unknown> => !!a && typeof a === 'object')
    .map((a, i) => ({
      id: String(a.id ?? `#${i}`),
      name: String(a.name ?? a.label ?? 'unnamed'),
      start: typeof a.start === 'number' ? a.start : undefined,
      end: typeof a.end === 'number' ? a.end : undefined,
      type: typeof a.type === 'string' ? a.type : undefined,
      strand: typeof a.strand === 'number' ? a.strand : undefined,
      direction: a.arrowheadType === undefined && a.forward === undefined ? undefined : `${String(a.arrowheadType ?? '')}/${String(a.forward ?? '')}`,
      segments: Array.isArray(a.locations) && a.locations.length ? stated(a.locations.map((l) => [(l as { start?: number })?.start, (l as { end?: number })?.end])) : undefined,
      qualifiers: stated(a.notes),
      bases: typeof a.bases === 'string' && a.bases ? a.bases : undefined,
    }))
}

/**
 * A sequence document reduced to what counts as a change: the bases and its features and primers. Selection, caret and view state are
 * left out on purpose, so clicking around never marks a document unsaved. Null for a window with no bases.
 *
 * It is the SNAPSHOT, not a hash of it: the dirty check serialises it, and the unsaved-close dialog (issue #96) names the differences of
 * the same object, so "what counts as a change" is stated once.
 */
export function sequenceSnapshot(seq: unknown): DocSnapshot {
  const s = seq as { sequence?: string; features?: unknown; primers?: unknown; parts?: unknown; name?: unknown; description?: unknown; circular?: unknown } | undefined
  if (!s?.sequence) return null
  const parts = toAnnoList(s.parts)
  return {
    kind: 'sequence',
    sequence: s.sequence ?? '',
    features: toAnnoList(s.features),
    primers: toAnnoList(s.primers),
    name: typeof s.name === 'string' ? s.name : undefined,
    description: typeof s.description === 'string' && s.description ? s.description : undefined,
    parts: parts.length ? parts : undefined,
    circular: !!s.circular,
  }
}

const MAX_NAMES = 6

/** "bla, ori and 4 more" — a list long enough to recognise the work, short enough to read. */
function names(list: Anno[]): string {
  const shown = list.slice(0, MAX_NAMES).map((a) => a.name)
  const rest = list.length - shown.length
  return rest > 0 ? `${shown.join(', ')} and ${rest} more` : shown.join(', ')
}

/** How one annotation differs from its earlier self, in the user's terms. Empty = unchanged. */
function annoDiff(before: Anno, after: Anno): string {
  const parts: string[] = []
  if (before.name !== after.name) parts.push(`renamed from ${before.name}`)
  if (before.start !== after.start || before.end !== after.end || before.segments !== after.segments) parts.push('moved')
  if (before.type !== after.type && after.type) parts.push(`now ${after.type}`)
  if (before.strand !== after.strand || before.direction !== after.direction) parts.push('direction changed')
  // Qualifiers and a primer's own bases are named too (22.11.2026): a change in them alone used to read "The changes cannot be
  // itemized.", the sentence for a change the program cannot name, about a change it can.
  if (before.qualifiers !== after.qualifiers) parts.push('qualifiers changed')
  if (before.bases !== after.bases) parts.push('bases changed')
  return parts.join(', ')
}

function annoLines(label: string, before: Anno[], after: Anno[]): string[] {
  const byId = (list: Anno[]) => new Map(list.map((a) => [a.id, a]))
  const b = byId(before)
  const a = byId(after)
  const added = after.filter((x) => !b.has(x.id))
  const removed = before.filter((x) => !a.has(x.id))
  const edited = after
    .filter((x) => b.has(x.id) && annoDiff(b.get(x.id)!, x))
    .map((x) => ({ ...x, note: annoDiff(b.get(x.id)!, x) }))

  const lines: string[] = []
  if (added.length) lines.push(`${label} added: ${names(added)}`)
  if (removed.length) lines.push(`${label} removed: ${names(removed)}`)
  if (edited.length) {
    const shown = edited.slice(0, MAX_NAMES).map((x) => `${x.name} (${x.note})`)
    const rest = edited.length - shown.length
    lines.push(`${label} edited: ${shown.join(', ')}${rest > 0 ? ` and ${rest} more` : ''}`)
  }
  return lines
}

/** The lines for a list of parts that is kept in an order: which were added, which removed, which edited (anything stored of them differs), and whether the rest changed places. */
function partLines(label: string, before: PartSnapshot[], after: PartSnapshot[]): string[] {
  const b = new Map(before.map((p) => [p.id, p]))
  const a = new Map(after.map((p) => [p.id, p]))
  const added = after.filter((p) => !b.has(p.id))
  const removed = before.filter((p) => !a.has(p.id))
  const edited = after.filter((p) => b.has(p.id) && b.get(p.id)!.sig !== p.sig)
  const lines: string[] = []
  if (added.length) lines.push(`${label} added: ${names(added)}`)
  if (removed.length) lines.push(`${label} removed: ${names(removed)}`)
  if (edited.length) lines.push(`${label} edited: ${names(edited)}`)
  const kept = (list: PartSnapshot[], other: Map<string, PartSnapshot>) => list.filter((p) => other.has(p.id)).map((p) => p.id)
  if (JSON.stringify(kept(before, a)) !== JSON.stringify(kept(after, b))) lines.push(`${label} reordered`)
  return lines
}

/**
 * The change lines for one document. An empty result means the two snapshots differ in a way this
 * summary does not name — the dialog then says so rather than showing nothing, because "no changes
 * listed" over a guard that fired is the one reading that must not happen.
 */
export function describeChanges(before: DocSnapshot, after: DocSnapshot): string[] {
  if (!before || !after || before.kind !== after.kind) return []

  if (before.kind === 'design' && after.kind === 'design') {
    const lines: string[] = []
    if (before.title !== after.title) lines.push(`Renamed to ${after.title}`)
    const b = new Map(before.boxes.map((x, i) => [String(x.id ?? i), x]))
    const a = new Map(after.boxes.map((x, i) => [String(x.id ?? i), x]))
    const added = after.boxes.filter((x, i) => !b.has(String(x.id ?? i)))
    const removed = before.boxes.filter((x, i) => !a.has(String(x.id ?? i)))
    const edited = after.boxes.filter((x, i) => {
      const prev = b.get(String(x.id ?? i))
      return prev && JSON.stringify(prev) !== JSON.stringify(x)
    })
    if (added.length) lines.push(`${added.length} element${added.length > 1 ? 's' : ''} added`)
    if (removed.length) lines.push(`${removed.length} element${removed.length > 1 ? 's' : ''} removed`)
    if (edited.length) lines.push(`${edited.length} element${edited.length > 1 ? 's' : ''} edited`)
    return lines
  }

  if (before.kind === 'alignment' && after.kind === 'alignment') {
    const lines: string[] = []
    const added = after.reads.filter((r) => !before.reads.includes(r)).length
    const removed = before.reads.filter((r) => !after.reads.includes(r)).length
    if (added) lines.push(`${added} read${added > 1 ? 's' : ''} added`)
    if (removed) lines.push(`${removed} read${removed > 1 ? 's' : ''} removed`)
    if (JSON.stringify(before.aligned) !== JSON.stringify(after.aligned)) lines.push('Alignment recomputed')
    else if (JSON.stringify([...before.selected].sort()) !== JSON.stringify([...after.selected].sort())) lines.push('Read selection changed')
    return lines
  }

  if (before.kind === 'cloning' && after.kind === 'cloning') {
    const lines = partLines('Parts', before.parts, after.parts)
    if (before.method !== after.method) lines.push('Method changed')
    if (before.steps !== after.steps) lines.push('Steps changed')
    if (before.enzymes !== after.enzymes) lines.push('Enzymes changed')
    if (before.overhangs !== after.overhangs) lines.push('Overhang choices changed')
    if (before.junctionEnzymes !== after.junctionEnzymes) lines.push('Enzyme choices changed')
    if ((before.overlapSides ?? '[]') !== (after.overlapSides ?? '[]')) lines.push('Overlap side choices changed')
    lines.push(...listBlockLines(before.list, after.list))
    if (before.oligoNames !== after.oligoNames) lines.push('Oligo names changed')
    if ((before.family ?? '') !== (after.family ?? '')) lines.push('Family changed')
    return lines
  }

  if (before.kind === 'golden-gate' && after.kind === 'golden-gate') {
    const lines = partLines('Plasmids', before.parts, after.parts)
    if (before.system !== after.system) lines.push('System changed')
    lines.push(...listBlockLines(before.list, after.list))
    return lines
  }

  const bs = before as SequenceSnapshot
  const as_ = after as SequenceSnapshot
  const lines: string[] = []
  if (bs.name !== as_.name && as_.name) lines.push(`Renamed to ${as_.name}`)
  // The description is the DEFINITION line of the record, edited under Properties, General.
  if (bs.description !== as_.description) lines.push('Description changed')
  if (bs.sequence !== as_.sequence) {
    lines.push(
      bs.sequence.length === as_.sequence.length
        ? `Sequence edited (${as_.sequence.length} bases, length unchanged)`
        : `Sequence ${bs.sequence.length} → ${as_.sequence.length} bases`,
    )
  }
  lines.push(...annoLines('Features', bs.features, as_.features))
  lines.push(...annoLines('Primers', bs.primers, as_.primers))
  return lines
}
