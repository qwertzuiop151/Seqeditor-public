// Write ANY construct as a `.sbd`, for a document that never was one (issue #136).
//
// The container, the block trees and the annotation records of the format are written from their
// parts (`sbdContainer.ts`, `sbdBlockTree.ts`, `sbdRecordLayout.ts`). What is NOT written from
// nothing is the view state: fonts, window layout, enzyme lists, type palette, some 250 kB of
// settings SeqBuilder expects to find. Those are taken from a SEED shipped with the app
// (`electron/sbd-seed.sbd`: pUC19 without annotations, written on 2026-11-27 by this route from a
// SeqBuilder-saved file, whose view state it carries unchanged; dev/sbd-re/sbd-seed-from-pUC19.mjs),
// and the seed is turned into the target as a document of parts (`sbdDocument.ts`): its annotations
// are removed, its sequence is replaced, the target's annotations are added, the topology is stated.
//
// WHAT CHANGED ON 2026-11-22, each a limit this module used to state as one of the format:
//   - a JOIN is written with all its segments (it was flattened to its outer span);
//   - a ONE-BASE annotation keeps its direction (the record has a direction field);
//   - any number of annotations (object ids are 32-bit; the limit of 185 was a one-byte reading);
//   - a construct WITHOUT annotations (the seed's last annotation can be removed);
//   - N and the IUPAC ambiguity letters (the sequence section is plain text; the corpus holds N);
//   - names outside latin-1 are stored as UTF-8, as SeqBuilder itself stores a non-ASCII name
//     ("lacZα" was respelled "lacZalpha").
// What remains said out loud (`caveats`): a type the seed's palette does not know is written as
// misc_feature, and a name longer than the name field is shortened.
//
// WHICH FILE IT IS (2026-11-27): the name, the saved path and the GenBank header are stated for the
// file being written (`path`, `headerText`), as SeqBuilder states them on every save. Taken from the
// seed, every new file said the seed's name, the seed's path and the seed's header, and the header
// came back on opening as the DEFINITION and references of a construct the file does not hold.
import { parseSbdBinary } from './sbdBinary'
import {
  openSbdDocument,
  sbdDocumentBytes,
  documentSequence,
  recordSections,
  editBases,
  deleteAnnotation,
  addAnnotations,
  setDocumentTopology,
  setDocumentIdentity,
  setDocumentHeaderText,
  type SbdObjectStyle,
} from './sbdDocument'
import { splitPath } from './splitPath'

/** The resource name field of the root directory: a length byte and at most 39 bytes of name. */
const RESOURCE_NAME_MAX_BYTES = 39
import { buildRecord, RECORD_NAME_MAX_BYTES } from './sbdRecordLayout'
import { segmentsOf } from './sbdApplyOps'
import { readTypeColors } from './sbdColors'
import { formatQualifierTail, qualifiersForAnnotation } from './sbdQualifiers'

/** One annotation of the construct to write. Coordinates are 0-based inclusive, as OVE holds them. */
export interface SbdCreateAnnotation {
  /** The document's id of the annotation; returned in `slotById` so that a later save finds its record. */
  id?: string
  name?: string
  type?: string
  start: number
  end: number
  forward?: boolean
  strand?: number
  /** Every segment of a join, in order. */
  locations?: { start: number; end: number }[]
  notes?: Record<string, unknown> | null
}

export interface SbdCreateInput {
  sequence: string
  circular?: boolean
  features?: SbdCreateAnnotation[]
  primers?: SbdCreateAnnotation[]
  /**
   * The path the file is written to. Stored as the saved path, and its file name without the
   * extension as the sequence's name. Without one (a caller that writes no file) both say "Untitled".
   */
  path?: string
  /** The GenBank header of the construct's source file (`genbankHeaderOf`); without one the file states none. */
  headerText?: string
}

export interface SbdCreateResult {
  buffer: Uint8Array
  /** Annotations written. */
  wrote: number
  /** What the file states differently from the construct, in the user's words. */
  caveats: string[]
  /** The slot of each annotation that came with an id, for the save path's next write. */
  slotById: Map<string, number>
}

/** The letters a nucleotide sequence may hold: the four bases, N, and the IUPAC ambiguity codes. */
const STORABLE_BASES = /^[ACGTNRYKMSWBDHVU]*$/i

const ab = (b: Uint8Array): ArrayBuffer => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer

const isForward = (a: SbdCreateAnnotation): boolean =>
  a.forward !== undefined ? !!a.forward : a.strand !== undefined ? a.strand !== -1 : true

function hexRgb(hex: string): [number, number, number] {
  const h = hex.replace(/^#/, '').padEnd(6, '0')
  return [parseInt(h.slice(0, 2), 16) || 0, parseInt(h.slice(2, 4), 16) || 0, parseInt(h.slice(4, 6), 16) || 0]
}

/** The longest prefix of `text` whose UTF-8 form fits `max` bytes (never cut inside a character). */
function fitUtf8(text: string, max: number): Uint8Array {
  const enc = new TextEncoder()
  let chars = [...text]
  let out = enc.encode(text)
  while (out.length > max) {
    chars = chars.slice(0, -1)
    out = enc.encode(chars.join(''))
  }
  return out
}

const latin1Bytes = (text: string): Uint8Array => Uint8Array.from(text, (c) => c.charCodeAt(0) & 0xff)

/**
 * The header of a GenBank text as SeqBuilder keeps the header of a file it imported (`UVTX`): every
 * line from LOCUS up to the line before FEATURES (or ORIGIN), each ended by CR LF. Undefined when
 * the text has no LOCUS line.
 */
export function genbankHeaderOf(text: string | undefined): string | undefined {
  if (typeof text !== 'string') return undefined
  const lines = text.split(/\r?\n/)
  const start = lines.findIndex((l) => l.startsWith('LOCUS'))
  if (start < 0) return undefined
  let end = lines.findIndex((l, i) => i > start && /^(FEATURES|ORIGIN|\/\/)/.test(l))
  if (end < 0) end = lines.length
  while (end > start + 1 && !lines[end - 1].trim()) end--
  return lines.slice(start, end).map((l) => `${l}\r\n`).join('')
}

/** The file's name without its extension: what SeqBuilder states as the sequence's name. */
function nameOfPath(path: string): string {
  return splitPath(path)[1].replace(/\.sbd$/i, '')
}

export function createSbdFromSeed(seed: Uint8Array, input: SbdCreateInput): SbdCreateResult {
  // written in the case the construct has (the reader hands it back as stored)
  const sequence = input.sequence ?? ''
  if (!sequence) throw new Error('There is no sequence to write.')
  if (!STORABLE_BASES.test(sequence)) {
    const odd = [...new Set(sequence.replace(/[ACGTNRYKMSWBDHVU]/gi, ''))].slice(0, 6).join(', ')
    throw new Error(`This sequence contains ${odd}, which is not a nucleotide letter. Save it as GenBank instead, which keeps every character.`)
  }

  let doc
  try {
    doc = openSbdDocument(seed)
  } catch {
    throw new Error('The bundled .sbd seed is not readable; the app is not installed correctly.')
  }

  // How SeqBuilder draws each type by default: the seed's own type palette (a fixed SeqBuilder
  // list, 102 types in 520 of 578 corpus files). Every annotation gets the record of its type, so a
  // type looks the same on every construct.
  const styles = new Map<string, SbdObjectStyle>()
  for (const [type, e] of readTypeColors(ab(seed))) {
    styles.set(type, { fill: hexRgb(e.fill), outline: hexRgb(e.outline), outlineOn: e.outlineOn, shape: 6 })
  }

  for (let slot = recordSections(doc).length - 1; slot >= 0; slot--) deleteAnnotation(doc, slot)
  editBases(doc, { start: 1, deleted: documentSequence(doc).length, inserted: sequence })
  setDocumentTopology(doc, !!input.circular)
  // names and paths as UTF-8, as the annotation names are (SeqBuilder stores a non-ASCII name so)
  const utf8 = new TextEncoder()
  const savedPath = input.path?.trim() || 'Untitled.sbd'
  const fileName = nameOfPath(savedPath) || 'Untitled'
  setDocumentIdentity(doc, utf8.encode(fileName), fitUtf8(fileName, RESOURCE_NAME_MAX_BYTES), utf8.encode(savedPath))
  setDocumentHeaderText(doc, input.headerText ? utf8.encode(input.headerText) : null)

  const caveats: string[] = []
  const downgraded = new Set<string>()
  const shortened: string[] = []
  const annotations = [...(input.features ?? []), ...(input.primers ?? [])]
    .filter((a) => Number.isFinite(a.start) && Number.isFinite(a.end) && a.start >= 0)
    .sort((a, b) => a.start - b.start || a.end - b.end)

  const items = annotations.map((a) => {
    const rawName = String(a.name ?? '').trim() || 'feature'
    const name = fitUtf8(rawName, RECORD_NAME_MAX_BYTES)
    if (name.length < new TextEncoder().encode(rawName).length) shortened.push(rawName)
    const type = a.type && styles.has(a.type) ? a.type : 'misc_feature'
    if (type !== (a.type ?? type)) downgraded.add(String(a.type))
    const record = buildRecord({
      name,
      type: latin1Bytes(type),
      segments: segmentsOf({ start: a.start, end: a.end, forward: isForward(a), locations: a.locations }, sequence.length).map((s) => ({ ...s, extraInfoMark: 0 })),
      text: latin1Bytes(formatQualifierTail(qualifiersForAnnotation({ name: rawName, notes: a.notes ?? null }))),
    })
    return { record, style: styles.get(type) }
  })
  const made = addAnnotations(doc, items)

  let buffer: Uint8Array
  try {
    buffer = sbdDocumentBytes(doc)
  } catch (err) {
    throw new Error(`The .sbd could not be built: ${(err as Error).message}`)
  }

  // Read the result back with the app's own reader before handing it out: the sequence and the
  // number of annotations must be what was asked for.
  const back = parseSbdBinary(ab(buffer), 'created.sbd')
  const readBack = back.features.length + back.primers.length
  if (back.sequence !== sequence) throw new Error('The .sbd could not be built: the sequence did not survive.')
  if (readBack !== annotations.length) throw new Error(`The .sbd could not be built: ${annotations.length} annotations written, ${readBack} read back.`)

  if (downgraded.size) caveats.push(`Written as misc_feature, a type SeqBuilder does not know: ${[...downgraded].join(', ')}.`)
  if (shortened.length) caveats.push(`${shortened.length} name${shortened.length === 1 ? '' : 's'} shortened to ${RECORD_NAME_MAX_BYTES} bytes.`)

  const slotById = new Map<string, number>()
  annotations.forEach((a, i) => {
    if (a.id) slotById.set(a.id, made[i].slot)
  })
  return { buffer, wrote: annotations.length, caveats, slotById }
}
