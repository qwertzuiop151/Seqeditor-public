// The STRUCTURE of a `.sbd` feature record: where its head ends and which segments it holds.
//
// A record (one `UVFT` section) is a head followed by qualifier text. The head is not a fixed 416
// bytes: it is 354 bytes plus 62 bytes PER SEGMENT, and the record says so itself.
//
//   +264  u16 BE   head length = 354 + 62 * segments
//   +350  u32 BE   number of segments
//   +354 + 62*s    segment s: 40 zero bytes, u32 BE a, u32 BE b, u16 BE direction (0 forward,
//                  1 reverse), u16 1, u32 BE extra-info mark (0, or 0x21 when the annotation's
//                  `FXIF` section carries a `SegXInfo` for this segment), 6 zero bytes
//
// Measured over all 18 915 records of the corpus (dev/sbd-re/uvft-record-head-every-byte-census.py,
// 2026-11-22): 18 904 records hold one segment (the "416-byte head" every earlier note describes),
// 3 hold two (a JOIN: "T7 RNA polymerase" in pDC086 / pDC087 / pDC103) and 8 hold none (an
// annotation without a location, all in one file). The head length field equals 354 + 62 * n in
// every one of them.
//
// THE DIRECTION IS A FIELD, NOT THE ORDER OF THE COORDINATES. The pair is stored in display order
// (a reverse annotation as end, start), and for every record longer than one base the two agree:
// 18 142 of 18 142. For a ONE-BASE annotation the order says nothing and the field still does: 149
// of the corpus's 765 one-base annotations are reverse. Reading the strand from the order made
// each of those forward.

export const RECORD_BASE_BYTES = 354
export const SEGMENT_BYTES = 62
const HEAD_LENGTH_AT = 264
const SEGMENT_COUNT_AT = 350
const SEG_A = 40
const SEG_B = 44
const SEG_DIRECTION = 48
const SEG_EXTRA = 52
/** The extra-info mark of a segment whose annotation carries a `SegXInfo` block. */
export const SEGMENT_EXTRA_INFO_MARK = 0x21

export interface SbdRecordSegment {
  /** The stored pair, 1-based inclusive, in display order (reverse: end, start). */
  a: number
  b: number
  reverse: boolean
  /** The u32 at +52 of the segment: 0 or `SEGMENT_EXTRA_INFO_MARK`. */
  extraInfoMark: number
}

export interface SbdRecordLayout {
  /** Where the qualifier text begins. */
  headLength: number
  segments: SbdRecordSegment[]
}

const u16 = (b: Uint8Array, at: number): number => (b[at] << 8) | b[at + 1]
const u32 = (b: Uint8Array, at: number): number =>
  ((b[at] << 24) | (b[at + 1] << 16) | (b[at + 2] << 8) | b[at + 3]) >>> 0

/**
 * The record's own statement of its structure, or null when its two statements contradict each
 * other (head length field against segment count) or the head would run past the record's end.
 * No corpus record returns null.
 */
export function readRecordLayout(rec: Uint8Array): SbdRecordLayout | null {
  if (rec.length < RECORD_BASE_BYTES) return null
  const count = u32(rec, SEGMENT_COUNT_AT)
  const headLength = u16(rec, HEAD_LENGTH_AT)
  if (headLength !== RECORD_BASE_BYTES + SEGMENT_BYTES * count || headLength > rec.length) return null
  const segments: SbdRecordSegment[] = []
  for (let s = 0; s < count; s++) {
    const at = RECORD_BASE_BYTES + SEGMENT_BYTES * s
    segments.push({
      a: u32(rec, at + SEG_A),
      b: u32(rec, at + SEG_B),
      reverse: u16(rec, at + SEG_DIRECTION) === 1,
      extraInfoMark: u32(rec, at + SEG_EXTRA),
    })
  }
  return { headLength, segments }
}

// ---------------------------------------------------------------------------------------------
// The whole record, as fields
// ---------------------------------------------------------------------------------------------
//
// Every byte of a record is one of: a constant, the name, the type, the head length, the segment
// count, a segment block, or the qualifier text. `buildRecord(readRecordFields(rec))` therefore
// gives the record back byte for byte, and it does for all 18 915 records of the corpus
// (dev/sbd-re/record-rebuild-from-fields-byte-identical-gate.mjs). That is what allows a record to
// be WRITTEN FROM NOTHING: no template record of another annotation is cloned any more.

const NAME_LEN_AT = 6
/** The name field holds a length byte and up to 255 bytes of text (+7 .. +261). */
export const RECORD_NAME_MAX_BYTES = 255
const TYPE_LEN_AT = 266
/** The type field holds a length byte and up to 59 bytes of text. */
export const RECORD_TYPE_MAX_BYTES = 59

export interface SbdRecordFields {
  /** The name's bytes as stored (UTF-8 where SeqBuilder wrote a non-ASCII letter). */
  name: Uint8Array
  /** The type's bytes (ASCII). */
  type: Uint8Array
  segments: SbdRecordSegment[]
  /** The qualifier text's bytes: `/key=value` entries, each ended by CR. */
  text: Uint8Array
}

/** A record taken apart, or null when the record contradicts itself. */
export function readRecordFields(rec: Uint8Array): SbdRecordFields | null {
  const layout = readRecordLayout(rec)
  if (!layout) return null
  return {
    name: rec.slice(NAME_LEN_AT + 1, NAME_LEN_AT + 1 + rec[NAME_LEN_AT]),
    type: rec.slice(TYPE_LEN_AT + 1, TYPE_LEN_AT + 1 + Math.min(rec[TYPE_LEN_AT], RECORD_TYPE_MAX_BYTES)),
    segments: layout.segments,
    text: rec.slice(layout.headLength),
  }
}

function putU32(b: Uint8Array, at: number, v: number): void {
  b[at] = (v >>> 24) & 0xff
  b[at + 1] = (v >>> 16) & 0xff
  b[at + 2] = (v >>> 8) & 0xff
  b[at + 3] = v & 0xff
}

/** A record from its fields. Throws when a field does not fit its slot. */
export function buildRecord(fields: SbdRecordFields): Uint8Array {
  if (fields.name.length > RECORD_NAME_MAX_BYTES) throw new Error(`sbd: a name of ${fields.name.length} bytes does not fit the ${RECORD_NAME_MAX_BYTES}-byte name field.`)
  if (fields.type.length > RECORD_TYPE_MAX_BYTES) throw new Error(`sbd: a type of ${fields.type.length} bytes does not fit the ${RECORD_TYPE_MAX_BYTES}-byte type field.`)
  const headLength = RECORD_BASE_BYTES + SEGMENT_BYTES * fields.segments.length
  if (headLength > 0xffff) throw new Error(`sbd: ${fields.segments.length} segments do not fit one record.`)
  const out = new Uint8Array(headLength + fields.text.length)
  out[1] = 0x65
  out[NAME_LEN_AT] = fields.name.length
  out.set(fields.name, NAME_LEN_AT + 1)
  out[HEAD_LENGTH_AT] = (headLength >>> 8) & 0xff
  out[HEAD_LENGTH_AT + 1] = headLength & 0xff
  out[TYPE_LEN_AT] = fields.type.length
  out.set(fields.type, TYPE_LEN_AT + 1)
  out[327] = 1
  out[331] = 1
  putU32(out, SEGMENT_COUNT_AT, fields.segments.length)
  fields.segments.forEach((seg, s) => {
    const at = RECORD_BASE_BYTES + SEGMENT_BYTES * s
    putU32(out, at + SEG_A, seg.a)
    putU32(out, at + SEG_B, seg.b)
    out[at + SEG_DIRECTION + 1] = seg.reverse ? 1 : 0
    out[at + SEG_DIRECTION + 3] = 1
    putU32(out, at + SEG_EXTRA, seg.extraInfoMark)
  })
  out.set(fields.text, headLength)
  return out
}
