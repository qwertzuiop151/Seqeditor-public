// SAVING A `.sbd` — the layer between an open document and `applySbdEdits` (issue #126, step 5).
//
// Everything below it was built and byte-verified long ago; what was missing is the bookkeeping that
// makes a save SAFE to offer, and it is three things:
//
//   1. THE TEMPLATE. A `.sbd` is written by patching the file it came from, never by re-serialising
//      — most of the format is undecoded and has to travel through untouched. `openSbd` used to read
//      the bytes and throw them away, so at save time there was nothing to patch.
//   2. WHAT THE DIFF LOOKS AT. Both annotation buckets, and each annotation's qualifiers. A change
//      the diff cannot see is written as nothing and reported as a successful save. A colour is
//      the exception by decision: it is view state, a `.sbd` save writes only the information
//      (22.11.2026), so it is carried but not compared (`sbdDiffOps`).
//   3. WHICH RECORD IS WHICH, AFTER A WRITE. An id is a byte offset into the file it was parsed
//      from, so the first length change invalidates every id behind it. The slot map returned by
//      `applySbdEdits` travels with the document instead, and the document's ids are never rewritten
//      — rewriting them would mean replacing every annotation in the editor, undo history included.
//
// Pure: no store, no React, no file system. The Workspace holds one `SbdDocState` per window and
// hands it back on the next save.
import { applySbdEdits, SbdApplyError, sbdRefusal, type SbdApplyResult } from './sbdApplyOps'
import type { DiffFeature, DiffState } from './sbdDiffOps'
import { createSbdFromSeed, genbankHeaderOf, type SbdCreateResult } from './sbdCreate'
import { openSbdDocument, sbdDocumentBytes, setDocumentHeaderText } from './sbdDocument'
import { sbdHeaderText } from './sbdBinary'

export { SbdApplyError }

/** What a window opened from a `.sbd` has to remember to be able to save back to one. */
export interface SbdDocState {
  /** The bytes of the file this document is currently a patch of — the open, or the last save. */
  bytes: Uint8Array
  /** The document as those bytes state it: what a save diffs AGAINST. */
  baseline: DiffState
  /**
   * Where each annotation's record sits, by slot. Absent until the first save, where the ids are
   * still true offsets into `bytes` and resolve on their own.
   */
  slotById?: Map<string, number>
  /** What the dirty check counts as written beside the diff's state, as `bytes` state it (`extrasOf`). Absent: not compared. */
  extras?: SbdDocExtras
}

/**
 * What a save of a sequence window writes besides the bases and the annotations the diff compares
 * (workspace/describeChanges.ts counts all of it as a change): the description, an annotation's
 * arrowheads when they are not the default ("BOTH" or "NONE"), and a primer's own bases. Review
 * level C, c2-05, 06.12.2026: the diff did not look at these, so such an edit was written as nothing
 * and reported as "No changes".
 */
export interface SbdDocExtras {
  description: string
  arrowheads: Record<string, string>
  bases: Record<string, string>
}

export function extrasOf(sequenceData: unknown): SbdDocExtras {
  const sd = (sequenceData ?? {}) as OveSequenceData & { description?: unknown }
  const out: SbdDocExtras = { description: typeof sd.description === 'string' ? sd.description.trim() : '', arrowheads: {}, bases: {} }
  for (const a of [...list(sd.features), ...list(sd.primers)]) {
    const id = String(a.id ?? '')
    const arrows = String(a.arrowheadType ?? '').toUpperCase()
    if (arrows === 'BOTH' || arrows === 'NONE') out.arrowheads[id] = arrows
    if (typeof a.bases === 'string' && a.bases) out.bases[id] = a.bases
  }
  return out
}

/**
 * A GenBank header (CR LF lines, as a `UVTX` section holds it) with its DEFINITION stating
 * `description`, wrapped at 80 columns with the continuation indent of 12 the format uses; an empty
 * description is the format's ".". Every other line stays as it is; a header without a DEFINITION
 * gets one behind its LOCUS line.
 */
export function headerWithDefinition(header: string, description: string): string {
  const eol = header.includes('\r\n') ? '\r\n' : '\n'
  const lines = header.split(/\r?\n/)
  const words = (description.replace(/[\r\n]+/g, ' ').trim() || '.').split(/\s+/)
  const block: string[] = []
  let line = 'DEFINITION  '
  for (const w of words) {
    if (line.length > 12 && line.length + 1 + w.length > 80) {
      block.push(line)
      line = ' '.repeat(12)
    }
    line += line.length > 12 ? ` ${w}` : w
  }
  block.push(line)
  const at = lines.findIndex((l) => l.startsWith('DEFINITION'))
  if (at < 0) {
    lines.splice(1, 0, ...block)
  } else {
    let end = at + 1
    while (end < lines.length && lines[end].startsWith(' ')) end++
    lines.splice(at, end - at, ...block)
  }
  return lines.join(eol)
}

/** The annotation shape both OVE buckets present. Read structurally: this module does not import OVE. */
interface OveAnnotation {
  id?: string
  name?: string
  type?: string
  start?: number
  end?: number
  forward?: boolean
  strand?: number
  color?: string
  locations?: { start: number; end: number }[]
  notes?: Record<string, string[]>
  arrowheadType?: string
  bases?: string
}

interface OveSequenceData {
  sequence?: string
  circular?: boolean
  features?: Record<string, OveAnnotation> | OveAnnotation[]
  primers?: Record<string, OveAnnotation> | OveAnnotation[]
  originalBytes?: Uint8Array
}

const list = (bucket: Record<string, OveAnnotation> | OveAnnotation[] | undefined): OveAnnotation[] =>
  Array.isArray(bucket) ? bucket : Object.values(bucket ?? {})

/**
 * Direction, from whichever field the annotation states it in.
 *
 * `forward` and `strand` are both in use (the primer dedupe rule, issue #111, was broken by reading
 * only one of them and comparing `undefined` against 1 on every reopened primer). Default forward:
 * an annotation that states no direction is drawn forward, so writing it that way is what the user
 * is looking at.
 */
function isForward(a: OveAnnotation): boolean {
  if (typeof a.forward === 'boolean') return a.forward
  if (typeof a.strand === 'number') return a.strand >= 0
  return true
}

/**
 * The document as the diff wants it — BOTH buckets, because a `.sbd` has one kind of record and the
 * reader routes a primer-typed one into `.primers`. Reading `.features` alone was the blindness that
 * made every primer in the file invisible to a save.
 */
export function diffStateOf(sequenceData: unknown): DiffState {
  const sd = (sequenceData ?? {}) as OveSequenceData
  const of = (a: OveAnnotation, bucket: 'feature' | 'primer'): DiffFeature => {
    const f: DiffFeature = {
      id: String(a.id ?? ''),
      name: String(a.name ?? ''),
      type: String(a.type ?? ''),
      start: Number(a.start ?? 0),
      end: Number(a.end ?? 0),
      forward: isForward(a),
      notes: a.notes,
      bucket,
    }
    // A JOIN: every segment. Without them a save wrote the outer span over the first segment.
    if (Array.isArray(a.locations) && a.locations.length > 1) {
      f.locations = a.locations.map((l) => ({ start: Number(l.start), end: Number(l.end) }))
    }
    return f
  }
  const features = [
    ...list(sd.features).map((a) => of(a, 'feature')),
    ...list(sd.primers).map((a) => of(a, 'primer')),
  ]
  // Sorted by id so two states of one document are compared in a stable order. The diff matches by
  // id, so order does not change its answer — it changes the order the OPERATIONS come out in, and
  // a report that reshuffles between saves reads as though something moved.
  features.sort((x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0))
  const state: DiffState = { sequence: String(sd.sequence ?? ''), features }
  if (typeof sd.circular === 'boolean') state.circular = sd.circular
  return state
}

/** The bytes a `.sbd` document was opened from, where the parser kept them (see `openSbd`). */
export function templateBytesOf(sequenceData: unknown): Uint8Array | null {
  const b = (sequenceData as OveSequenceData | undefined)?.originalBytes
  return b instanceof Uint8Array && b.length > 0 ? b : null
}

/** The state a freshly opened `.sbd` document starts from, or null when it did not come from one. */
export function sbdStateFrom(sequenceData: unknown): SbdDocState | null {
  const bytes = templateBytesOf(sequenceData)
  if (!bytes) return null
  return { bytes, baseline: diffStateOf(sequenceData), extras: extrasOf(sequenceData) }
}

export interface SbdSaveResult extends SbdApplyResult {
  /** What the document is a patch of AFTER this save — hand it back on the next one. */
  next: SbdDocState
  /** True when the document is unchanged, so nothing was rewritten. */
  unchanged: boolean
}

/**
 * The bytes to write for the document as it now stands.
 *
 * Throws `SbdApplyError` — naming the changes it cannot write — rather than writing a file that is
 * missing them. The caller shows that message and offers GenBank, which loses nothing.
 *
 * An unchanged document still returns bytes (the template, byte for byte), so "save" on an untouched
 * `.sbd` writes the file back exactly as it was rather than refusing with a message nobody asked for.
 */
export function sbdSaveBytes(state: SbdDocState, sequenceData: unknown): SbdSaveResult {
  const after = diffStateOf(sequenceData)
  const extras = extrasOf(sequenceData)

  // What the diff does not see, measured here: written where the file has a place for it, refused by name where it has none.
  const refused: string[] = []
  let header: string | null = null
  const was = state.extras
  if (was) {
    const nameOf = new Map(after.features.map((f) => [f.id, f.name]))
    for (const id of new Set([...Object.keys(was.arrowheads), ...Object.keys(extras.arrowheads)])) {
      if (nameOf.has(id) && was.arrowheads[id] !== extras.arrowheads[id]) refused.push(`change the arrowheads of "${nameOf.get(id)}"`)
    }
    for (const id of new Set([...Object.keys(was.bases), ...Object.keys(extras.bases)])) {
      if (nameOf.has(id) && was.bases[id] !== extras.bases[id]) refused.push(`change the bases of primer "${nameOf.get(id)}"`)
    }
    if (was.description !== extras.description) {
      const doc = openSbdDocument(state.bytes)
      const own = doc.seq.sections.find((s) => s.tag === 'UVTX')
      const text = own ? sbdHeaderText(own.payload) : null
      if (text) header = headerWithDefinition(text, extras.description)
      else refused.push('change the description') // the file's header is SeqBuilder's empty marker: no LOCUS line to put a DEFINITION under
    }
  }

  let result: SbdApplyResult
  try {
    result = applySbdEdits(state.bytes, state.baseline, after, { slotById: state.slotById })
  } catch (err) {
    if (err instanceof SbdApplyError && err.refused.length && refused.length) throw sbdRefusal([...err.refused, ...refused])
    throw err
  }
  if (refused.length) throw sbdRefusal(refused)
  if (header !== null) {
    const doc = openSbdDocument(result.buffer)
    setDocumentHeaderText(doc, new TextEncoder().encode(header))
    const buffer = sbdDocumentBytes(doc)
    result = { ...result, buffer, applied: [...result.applied, 'change the description'], delta: buffer.length - state.bytes.length }
  }
  return {
    ...result,
    unchanged: result.applied.length === 0,
    // The written bytes become the template for the next save, and `after` becomes what that save
    // diffs against — otherwise the second save would try to apply the first one's changes again.
    next: { bytes: result.buffer, baseline: after, slotById: result.slotById, extras },
  }
}

/** The name to offer in the dialog: the window's own name with a `.sbd` extension. */
export function suggestedSbdName(baseName: string): string {
  const base = baseName.trim().replace(/\.(sbd|gb|gbk|genbank)$/i, '')
  return `${base || 'construct'}.sbd`
}

export function isSbdPath(p: string): boolean {
  return /\.sbd$/i.test(p)
}

/**
 * The `.sbd` bytes for a document that never came from one — the SEED route.
 *
 * This is what makes "Save as .sbd" available for a GenBank construct, a FASTA, a blank window,
 * anything (issue #136). It maps the editor's own sequenceData onto `createSbdFromSeed`, which
 * patches the seed shipped with the app (pUC19 with a SeqBuilder file's view state) into the construct being saved. Both
 * annotation buckets go in, because a `.sbd` has ONE kind of record and the reader routes a
 * primer-typed one into `.primers` — writing `.features` alone would drop every primer on the map.
 */
export function sbdBytesFromSeed(seed: Uint8Array, sequenceData: unknown, path: string): SbdCreateResult & { next: SbdDocState } {
  const sd = (sequenceData ?? {}) as OveSequenceData & { originalText?: unknown }
  const map = (a: OveAnnotation) => ({
    id: a.id === undefined ? undefined : String(a.id),
    name: a.name,
    type: a.type,
    start: Number(a.start ?? 0),
    end: Number(a.end ?? 0),
    forward: isForward(a),
    locations: Array.isArray(a.locations) && a.locations.length > 1 ? a.locations.map((l) => ({ start: Number(l.start), end: Number(l.end) })) : undefined,
    notes: a.notes ?? null,
  })
  const made = createSbdFromSeed(seed, {
    sequence: String(sd.sequence ?? ''),
    circular: !!sd.circular,
    features: list(sd.features).map(map),
    primers: list(sd.primers).map(map),
    // the file states itself: its path and name, and the header of the GenBank file it was opened from, with the description the window holds now
    path,
    headerText: headerOfSeedRoute(typeof sd.originalText === 'string' ? sd.originalText : undefined, extrasOf(sequenceData).description),
  })
  // The document is now a patch of the file just built: the NEXT save edits it, and finds each
  // annotation's record through `slotById` (the document's ids are OVE's, not record offsets;
  // without the map every later edit was refused as "added after the file was opened").
  return { ...made, next: { bytes: made.buffer, baseline: diffStateOf(sequenceData), slotById: made.slotById, extras: extrasOf(sequenceData) } }
}

/** The header a Save as .sbd writes: the header of the GenBank text the window was opened from, its DEFINITION stating the window's description when the window has one. */
function headerOfSeedRoute(originalText: string | undefined, description: string): string | undefined {
  const header = genbankHeaderOf(originalText)
  return header && description ? headerWithDefinition(header, description) : header
}

/** The seed shipped beside the Electron main script, or null in a build that has no bridge. */
export async function loadSbdSeed(): Promise<Uint8Array | null> {
  const nb = (globalThis as unknown as { window?: { seqEditorNative?: { readSbdSeed?: () => Promise<ArrayBuffer> } } })
    .window?.seqEditorNative
  if (!nb || typeof nb.readSbdSeed !== 'function') return null
  try {
    const buf = await nb.readSbdSeed()
    const bytes = new Uint8Array(buf)
    return bytes.length ? bytes : null
  } catch {
    return null
  }
}
