// Apply the changes of a document to the `.sbd` it came from: the join between what CHANGED
// (`sbdDiffOps.planSbdWrite`) and the file as a document of parts (`sbdDocument.ts`).
//
// THE DOCUMENT IS THE TRUTH. The diff names what the user did, for the report and for the refusal;
// what is WRITTEN is taken from the document's state: after the base edit, every annotation's record
// is compared with what the document says about it (name, type, segments) and rewritten where they
// differ. So a record cannot end up somewhere the document does not have it, whatever the base edit
// did to its coordinates on the way.
//
// What this module adds on top of the parts:
//   1. WHICH RECORD an annotation is. An id is `sbd:<record offset>` (`sbdBinary.sbdRecordId`), true
//      for the file the document was opened from; after a save the caller hands back `slotById`,
//      because every offset behind a length change has moved.
//   2. REFUSING BY NAME. A change this build does not write is named in the error and nothing is
//      written; a silently skipped change is a file that opens without what the user did.
import { describeOp, planSbdWrite, type DiffFeature, type DiffState, type SbdOp } from './sbdDiffOps.ts'
import { inspectSbdContainer, sequenceResource, type SbdSectionToWrite } from './sbdContainer.ts'
import {
  openSbdDocument,
  sbdDocumentBytes,
  documentSequence,
  recordSections,
  editBases,
  deleteAnnotation,
  addAnnotations,
  setDocumentTopology,
  clearExtraInfo,
  type SbdObjectStyle,
} from './sbdDocument.ts'
import { readRecordFields, buildRecord, RECORD_NAME_MAX_BYTES, RECORD_TYPE_MAX_BYTES, type SbdRecordSegment } from './sbdRecordLayout.ts'
import { formatQualifierTail, qualifiersForAnnotation, replaceQualifierValues, renameInQualifierText } from './sbdQualifiers.ts'
import { sbdRecordOffset } from './sbdBinary.ts'
import { readTypeColors } from './sbdColors.ts'
import { spansOfFeature } from '../util/featureSpans.ts'

export class SbdApplyError extends Error {
  /** The changes that could not be written, in the diff's own words. */
  readonly refused: string[]
  constructor(message: string, refused: string[] = []) {
    super(message)
    this.name = 'SbdApplyError'
    this.refused = refused
  }
}

/** The refusal of changes this build cannot write to a `.sbd`, named one by one; one sentence for every place that refuses (sbdSave.ts refuses what the diff does not see). */
export function sbdRefusal(refused: string[]): SbdApplyError {
  return new SbdApplyError(
    `This build cannot write ${refused.length === 1 ? 'one change' : `${refused.length} changes`} back to a .sbd: ` + `${refused.join('; ')}. Save as GenBank to keep everything.`,
    refused,
  )
}

/** What a caller gets back: the new bytes, plus what was done, in the words a user would read. */
export interface SbdApplyResult {
  buffer: Uint8Array
  applied: string[]
  /** How much the file grew or shrank. */
  delta: number
  /**
   * Where each annotation's record sits in the WRITTEN file, by slot (its index among the records).
   * The caller keeps this beside the document and hands it back on the next save: an id names a byte
   * offset of the file the document was OPENED from, and an annotation added since has no such id
   * at all. The document's own ids are never rewritten.
   */
  slotById: Map<string, number>
}

// ---------------------------------------------------------------------------------------------
// What a record should say, from the document
// ---------------------------------------------------------------------------------------------

/** Text as the bytes a record field holds: UTF-8, the way SeqBuilder writes a non-ASCII name. */
function utf8(text: string): Uint8Array {
  return new TextEncoder().encode(text)
}

/** The longest prefix of `text` whose UTF-8 form fits `max` bytes (never cut inside a character). */
function fitUtf8(text: string, max: number): Uint8Array {
  let out = utf8(text)
  let chars = [...text]
  while (out.length > max) {
    chars = chars.slice(0, -1)
    out = utf8(chars.join(''))
  }
  return out
}

const latin1Bytes = (text: string): Uint8Array => Uint8Array.from(text, (c) => c.charCodeAt(0) & 0xff)
const latin1Text = (bytes: Uint8Array): string => {
  let s = ''
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i])
  return s
}

/**
 * The segments a record holds for an annotation of the document: 1-based inclusive, in display
 * order (a reverse annotation as end, start), an origin-spanning one with its end beyond the
 * sequence length. This is the form the reader turns back into the document's coordinates.
 */
export function segmentsOf(f: Pick<DiffFeature, 'start' | 'end' | 'forward' | 'locations'>, seqLength: number): Pick<SbdRecordSegment, 'a' | 'b' | 'reverse'>[] {
  return spansOfFeature(f).map((span) => {
    const lo = span.start + 1
    const hi = span.end + 1 + (span.end < span.start ? seqLength : 0)
    return f.forward ? { a: lo, b: hi, reverse: false } : { a: hi, b: lo, reverse: true }
  })
}

const sameSegments = (a: readonly Pick<SbdRecordSegment, 'a' | 'b' | 'reverse'>[], b: readonly Pick<SbdRecordSegment, 'a' | 'b' | 'reverse'>[]): boolean =>
  a.length === b.length && a.every((s, i) => s.a === b[i].a && s.b === b[i].b && s.reverse === b[i].reverse)

const sameBytes = (a: Uint8Array, b: Uint8Array): boolean => a.length === b.length && a.every((v, i) => v === b[i])

/** A new record for an annotation the file does not hold yet. */
export function recordFor(f: DiffFeature, seqLength: number): Uint8Array {
  return buildRecord({
    name: fitUtf8(f.name, RECORD_NAME_MAX_BYTES),
    type: latin1Bytes((f.type || 'misc_feature').slice(0, RECORD_TYPE_MAX_BYTES)),
    segments: segmentsOf(f, seqLength).map((s) => ({ ...s, extraInfoMark: 0 })),
    text: latin1Bytes(formatQualifierTail(qualifiersForAnnotation({ name: f.name, notes: f.notes ?? null }))),
  })
}

/** How SeqBuilder draws an annotation of this type by default, read from the file's own type table. */
function typeStyles(bytes: Uint8Array): Map<string, SbdObjectStyle> {
  const out = new Map<string, SbdObjectStyle>()
  const rgb = (hex: string): [number, number, number] => {
    const h = hex.replace(/^#/, '').padEnd(6, '0')
    return [parseInt(h.slice(0, 2), 16) || 0, parseInt(h.slice(2, 4), 16) || 0, parseInt(h.slice(4, 6), 16) || 0]
  }
  const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
  for (const [type, e] of readTypeColors(ab)) out.set(type, { fill: rgb(e.fill), outline: rgb(e.outline), outlineOn: e.outlineOn, shape: 6 })
  return out
}

// ---------------------------------------------------------------------------------------------
// Applying
// ---------------------------------------------------------------------------------------------

/**
 * Turn the document's two states into new `.sbd` bytes.
 *
 * `original` is the file as it stands (the one opened, or the one the last save wrote); `before` is
 * the document as it was then, `after` as it is now.
 *
 * Refuses, by name and without writing, when
 *   - the file's sequence is not the one the diff starts from (the file on disk is not the file this
 *     document was read from, so every coordinate would be measured against the wrong sequence), or
 *   - the diff holds a change this build does not write (`IMPLEMENTED_OPS`).
 */
export function applySbdEdits(
  original: Uint8Array,
  before: DiffState,
  after: DiffState,
  opts: {
    /** Where each annotation's record sits in `original`, by slot. Given on every save after the first. */
    slotById?: ReadonlyMap<string, number>
  } = {},
): SbdApplyResult {
  let doc
  try {
    doc = openSbdDocument(original)
  } catch (err) {
    throw new SbdApplyError((err as Error).message)
  }
  const templateSeq = documentSequence(doc)
  if (templateSeq.toLowerCase() !== before.sequence.toLowerCase()) {
    throw new SbdApplyError(
      `sbd: the file on disk holds a different sequence (${templateSeq.length} bases) than the one this ` +
        `window was opened with (${before.sequence.length} bases), so the edits cannot be placed in it. ` +
        `Save as GenBank instead, or reopen the file.`,
    )
  }

  const plan = planSbdWrite(before, after)
  if (plan.unsupported.length) throw sbdRefusal(plan.unsupported.map(describeOp))

  // WHICH RECORD each annotation of `before` is, resolved against the untouched file.
  const records = recordSections(doc)
  const offsets = (sequenceResource(inspectSbdContainer(original).container!)?.sections ?? []).filter((s) => s.tag === 'UVFT').map((s) => s.offset)
  const sectionOf = new Map<string, SbdSectionToWrite>()
  for (const f of before.features) {
    const known = opts.slotById?.get(f.id)
    const slot = known !== undefined ? known : offsets.indexOf(sbdRecordOffset(f.id) ?? -1)
    const section = slot >= 0 ? records[slot] : undefined
    if (!section) {
      throw new SbdApplyError(`The annotation "${f.name}" has no record in this .sbd (${known !== undefined ? `slot ${known} of ${records.length}` : `id ${f.id}`}). Reopen the file and try again.`)
    }
    sectionOf.set(f.id, section)
  }

  try {
    // 1. Bases. Every stored coordinate moves with them; step 3 then makes each record say what the
    //    document says.
    for (const op of plan.supported) {
      if (op.kind === 'baseEdit') editBases(doc, { start: op.start, deleted: op.deleted, inserted: op.inserted })
    }

    // 2. Removed annotations.
    for (const op of plan.supported) {
      if (op.kind !== 'deleteFeature') continue
      deleteAnnotation(doc, recordSections(doc).indexOf(sectionOf.get(op.feature.id)!))
      sectionOf.delete(op.feature.id)
    }

    // 3. Every annotation that was in the file and still is: name, type, segments from the document;
    //    qualifiers where the diff saw a change.
    const beforeById = new Map(before.features.map((f) => [f.id, f]))
    const renoted = new Map<string, string[]>()
    for (const op of plan.supported) if (op.kind === 'renoteFeature') renoted.set(op.id, op.keys)
    const seqLength = after.sequence.length
    for (const now of after.features) {
      const section = sectionOf.get(now.id)
      const old = beforeById.get(now.id)
      if (!section || !old) continue
      const fields = readRecordFields(section.payload)
      if (!fields) throw new SbdApplyError(`The record of "${now.name}" contradicts itself; the file was not written.`)
      let changed = false
      let text = latin1Text(fields.text)
      if (old.name !== now.name) {
        fields.name = fitUtf8(now.name, RECORD_NAME_MAX_BYTES)
        // The entries that mirror the name (/label, /dnas_title) state the new one, unless the document
        // changed that qualifier itself in the same save; no other qualifier is touched (c2-01).
        text = renameInQualifierText(text, old.name, now.name)
        changed = true
      }
      if (old.type !== now.type) {
        fields.type = latin1Bytes(now.type.slice(0, RECORD_TYPE_MAX_BYTES))
        changed = true
      }
      const want = segmentsOf(now, seqLength)
      if (!sameSegments(fields.segments, want)) {
        const sameCount = want.length === fields.segments.length
        if (!sameCount) clearExtraInfo(doc, recordSections(doc).indexOf(section))
        fields.segments = want.map((s, i) => ({ ...s, extraInfoMark: sameCount ? fields.segments[i].extraInfoMark : 0 }))
        changed = true
      }
      for (const key of renoted.get(now.id) ?? []) {
        text = replaceQualifierValues(text, key, now.notes?.[key] ?? [])
        changed = true
      }
      if (!changed) continue
      const textBytes = latin1Bytes(text)
      if (!sameBytes(textBytes, fields.text)) fields.text = textBytes
      section.payload = buildRecord(fields)
    }

    // 4. New annotations, with the style SeqBuilder gives their type in this file.
    const added = plan.supported.filter((op): op is Extract<SbdOp, { kind: 'addFeature' }> => op.kind === 'addFeature')
    if (added.length) {
      const styles = typeStyles(original)
      const made = addAnnotations(doc, added.map((op) => ({ record: recordFor(op.feature, seqLength), style: styles.get(op.feature.type) })))
      const all = recordSections(doc)
      added.forEach((op, i) => sectionOf.set(op.feature.id, all[made[i].slot]))
    }

    // 5. Topology.
    for (const op of plan.supported) if (op.kind === 'setTopology') setDocumentTopology(doc, op.circular)
  } catch (err) {
    if (err instanceof SbdApplyError) throw err
    throw new SbdApplyError((err as Error).message)
  }

  const buffer = sbdDocumentBytes(doc)
  // A record written back to where the document has it is not something the user did.
  const applied = plan.supported.filter((op) => !(op.kind === 'moveFeature' && op.keep)).map(describeOp)
  const finalRecords = recordSections(doc)
  const slotById = new Map<string, number>()
  for (const f of after.features) {
    const section = sectionOf.get(f.id)
    if (section) slotById.set(f.id, finalRecords.indexOf(section))
  }
  return { buffer, applied, delta: buffer.length - original.length, slotById }
}
