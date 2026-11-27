// The `.sbd` CONTAINER: the three-level structure every SeqBuilder file is built on.
//
// A `.sbd` is a "Data Manager" resource file. Nothing in it is found by scanning for a signature:
// the file states where everything is, from the first 48 bytes on.
//
//   head (48 bytes)   twelve u32 BE: 1, 0xcc, 0, 28, 3, 0, 0, then a TRAILER
//                     (0xcc, n, n, 0, offset of the root directory)
//   root directory    the LAST 64 * n bytes of the file, one entry per resource:
//                     u32 index (1-based), u32 1, 8-byte tag, u32 0, u32 offset of the resource's
//                     table trailer, then a 40-byte name field (length byte + text, zero-padded)
//   table trailer     20 bytes directly behind a table: 0xcc, count, count, 0, offset of the table
//   table             `count` entries of 32 bytes: 4-byte tag, id, 0, length, length, stamp, 0, offset
//   sections          the bytes each entry points at
//
// Two resources in every file: `DMGRDATA` ("Data Manager") with one section `UVVR`, the producer
// string ("Written by SeqBuilder Pro version 17.5.0.48"), and the sequence resource — `ESEQDNAS` for
// DNA, `ESEQPROS` for a protein — whose sections are, in this order, `UVSQ` (the residues), `UVTX`
// (header text), `UVSI` (sequence info), one `UVFT` per annotation, one `FXIF` per annotation,
// optionally `UVTR` (translations), `UVCB`, `UVTL` (all view state).
//
// MEASURED, not inferred (dev/sbd-re/container-model-corpus-census.py, 2026-11-22): 572 of 572
// corpus files hold this model with EVERY byte inside exactly one region (no gap, no overlap), the
// regions in one canonical physical order (head, sections in table order, tables in resource order,
// root), all reserved fields zero and one stamp per table. The other 6 files of the list are empty
// stubs of a few bytes. So a file can be taken apart into its sections and put together again byte
// for byte (`buildSbdContainer`, gate dev/sbd-re/container-roundtrip-byte-identical-gate.mjs), which
// is what makes every pointer in the file a CONSEQUENCE of the layout instead of a field to repair.
//
// Dependency-free and byte-level on purpose.

const HEAD_BYTES = 48
const ROOT_ENTRY_BYTES = 64
const TRAILER_BYTES = 20
const TABLE_ENTRY_BYTES = 32
const MARK = 0xcc
const NAME_FIELD_BYTES = 40
/** head[0..6], constant over the corpus. */
const HEAD_CONSTANTS = [1, MARK, 0, 28, 3, 0, 0] as const

export const DATA_MANAGER_TAG = 'DMGRDATA'
export const DNA_RESOURCE_TAG = 'ESEQDNAS'
export const PROTEIN_RESOURCE_TAG = 'ESEQPROS'

/** One section as the file holds it. `offset`/`length` address the bytes it was read from. */
export interface SbdSection {
  tag: string
  id: number
  /** Save time, seconds since 1970; one value per table. */
  stamp: number
  offset: number
  length: number
}

export interface SbdResource {
  /** `DMGRDATA`, `ESEQDNAS` or `ESEQPROS`. */
  tag: string
  /** The 40-byte name field exactly as stored (length byte + text + padding). */
  nameField: Uint8Array
  name: string
  sections: SbdSection[]
}

export interface SbdContainer {
  resources: SbdResource[]
}

const u32 = (b: Uint8Array, at: number): number =>
  ((b[at] << 24) | (b[at + 1] << 16) | (b[at + 2] << 8) | b[at + 3]) >>> 0

function putU32(b: Uint8Array, at: number, v: number): void {
  b[at] = (v >>> 24) & 0xff
  b[at + 1] = (v >>> 16) & 0xff
  b[at + 2] = (v >>> 8) & 0xff
  b[at + 3] = v & 0xff
}

function latin1(b: Uint8Array): string {
  let s = ''
  for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i])
  return s
}

/**
 * Read the container, collecting every way the file departs from the model.
 *
 * `container` is null when the file is not a container at all (too short, no trailer mark in the
 * head, a root directory that does not end the file). Otherwise it is returned even with problems,
 * so a reader can still take what is there while a writer refuses (`problems.length > 0`).
 */
export function inspectSbdContainer(bytes: Uint8Array): { container: SbdContainer | null; problems: string[] } {
  const problems: string[] = []
  if (bytes.length < HEAD_BYTES + ROOT_ENTRY_BYTES) return { container: null, problems: ['shorter than a container head'] }
  if (u32(bytes, 28) !== MARK) return { container: null, problems: ['no directory mark in the head'] }
  for (let i = 0; i < HEAD_CONSTANTS.length; i++) {
    if (u32(bytes, 4 * i) !== HEAD_CONSTANTS[i]) problems.push(`head field ${i} is ${u32(bytes, 4 * i)}, expected ${HEAD_CONSTANTS[i]}`)
  }
  const count = u32(bytes, 32)
  const rootAt = u32(bytes, 44)
  if (u32(bytes, 36) !== count) problems.push('the two resource counts differ')
  if (count === 0 || count > 16 || rootAt + ROOT_ENTRY_BYTES * count !== bytes.length) {
    return { container: null, problems: ['the root directory does not end the file'] }
  }

  const regions: Array<[number, number, string]> = [
    [0, HEAD_BYTES, 'head'],
    [rootAt, bytes.length, 'root directory'],
  ]
  const resources: SbdResource[] = []
  for (let r = 0; r < count; r++) {
    const at = rootAt + ROOT_ENTRY_BYTES * r
    const tag = latin1(bytes.subarray(at + 8, at + 16))
    if (u32(bytes, at) !== r + 1) problems.push(`resource ${r}: index ${u32(bytes, at)}`)
    if (u32(bytes, at + 4) !== 1 || u32(bytes, at + 16) !== 0) problems.push(`resource ${tag}: unexpected constant`)
    const trailer = u32(bytes, at + 20)
    const nameField = bytes.slice(at + 24, at + 24 + NAME_FIELD_BYTES)
    const name = latin1(nameField.subarray(1, 1 + Math.min(nameField[0], NAME_FIELD_BYTES - 1)))
    const sections: SbdSection[] = []
    if (trailer + TRAILER_BYTES > bytes.length || u32(bytes, trailer) !== MARK) {
      problems.push(`resource ${tag}: no table trailer at ${trailer}`)
      resources.push({ tag, nameField, name, sections })
      continue
    }
    const n = u32(bytes, trailer + 4)
    const table = u32(bytes, trailer + 16)
    if (u32(bytes, trailer + 8) !== n || u32(bytes, trailer + 12) !== 0) problems.push(`resource ${tag}: trailer fields`)
    if (table + TABLE_ENTRY_BYTES * n !== trailer) {
      problems.push(`resource ${tag}: the table does not end at its trailer`)
      resources.push({ tag, nameField, name, sections })
      continue
    }
    regions.push([table, trailer + TRAILER_BYTES, `table ${tag}`])
    for (let i = 0; i < n; i++) {
      const e = table + TABLE_ENTRY_BYTES * i
      const section: SbdSection = {
        tag: latin1(bytes.subarray(e, e + 4)),
        id: u32(bytes, e + 4),
        length: u32(bytes, e + 12),
        stamp: u32(bytes, e + 20),
        offset: u32(bytes, e + 28),
      }
      if (u32(bytes, e + 8) !== 0 || u32(bytes, e + 24) !== 0) problems.push(`${tag}/${section.tag}: reserved field not zero`)
      if (u32(bytes, e + 16) !== section.length) problems.push(`${tag}/${section.tag}: the two length copies differ`)
      if (section.offset + section.length > bytes.length) problems.push(`${tag}/${section.tag}: runs past the end of the file`)
      regions.push([section.offset, section.offset + section.length, `section ${section.tag}`])
      sections.push(section)
    }
    resources.push({ tag, nameField, name, sections })
  }

  // Every byte in exactly one region: the file's own redundancy, and the reason no reference file
  // is needed to tell a consistent file from an inconsistent one.
  regions.sort((a, b) => a[0] - b[0] || a[1] - b[1])
  let at = 0
  for (const [a, b, what] of regions) {
    if (a > at) problems.push(`${a - at} bytes at ${at} belong to nothing (before ${what})`)
    else if (a < at) problems.push(`${what} overlaps the region before it at ${a}`)
    at = Math.max(at, b)
  }
  if (at !== bytes.length) problems.push(`the regions end at ${at}, the file at ${bytes.length}`)
  return { container: { resources }, problems }
}

/** The container, or null when the file is not one. Problems are not reported here. */
export function readSbdContainer(bytes: Uint8Array): SbdContainer | null {
  return inspectSbdContainer(bytes).container
}

/** Every way the file departs from the container model; empty for every real SeqBuilder file. */
export function checkSbdContainer(bytes: Uint8Array): string[] {
  return inspectSbdContainer(bytes).problems
}

/** The resource holding the sequence (`ESEQDNAS` or `ESEQPROS`), or null. */
export function sequenceResource(container: SbdContainer): SbdResource | null {
  return container.resources.find((r) => r.tag !== DATA_MANAGER_TAG) ?? null
}

/** The bytes of a section. A view, not a copy. */
export function sectionBytes(bytes: Uint8Array, section: SbdSection): Uint8Array {
  return bytes.subarray(section.offset, section.offset + section.length)
}

/** A section to be written: its identity and its content. */
export interface SbdSectionToWrite {
  tag: string
  id: number
  stamp: number
  payload: Uint8Array
}

export interface SbdResourceToWrite {
  tag: string
  /** The 40-byte name field; taken over from the file that was read, or built by `nameFieldOf`. */
  nameField: Uint8Array
  sections: SbdSectionToWrite[]
}

/** A 40-byte name field: length byte, latin-1 text (at most 39 bytes), zero padding. */
export function nameFieldOf(name: string): Uint8Array {
  const field = new Uint8Array(NAME_FIELD_BYTES)
  const n = Math.min(name.length, NAME_FIELD_BYTES - 1)
  field[0] = n
  for (let i = 0; i < n; i++) field[1 + i] = name.charCodeAt(i) & 0xff
  return field
}

/** Take a file apart into what `buildSbdContainer` takes: the same content, as independent parts. */
export function partsOfSbdContainer(bytes: Uint8Array, container: SbdContainer): SbdResourceToWrite[] {
  return container.resources.map((r) => ({
    tag: r.tag,
    nameField: r.nameField,
    sections: r.sections.map((s) => ({ tag: s.tag, id: s.id, stamp: s.stamp, payload: sectionBytes(bytes, s) })),
  }))
}

/**
 * Write a container from its parts, in the one physical order every SeqBuilder file uses: head,
 * every section in table order (resource by resource), every table with its trailer, root directory.
 *
 * Every offset, count and length in the result is computed here from the parts. That is the point:
 * a caller changes a section's content, and nothing else has to be kept in step by hand.
 */
export function buildSbdContainer(resources: readonly SbdResourceToWrite[]): Uint8Array {
  let payloadBytes = 0
  let tableBytes = 0
  for (const r of resources) {
    for (const s of r.sections) payloadBytes += s.payload.length
    tableBytes += TABLE_ENTRY_BYTES * r.sections.length + TRAILER_BYTES
  }
  const rootAt = HEAD_BYTES + payloadBytes + tableBytes
  const out = new Uint8Array(rootAt + ROOT_ENTRY_BYTES * resources.length)

  HEAD_CONSTANTS.forEach((v, i) => putU32(out, 4 * i, v))
  putU32(out, 28, MARK)
  putU32(out, 32, resources.length)
  putU32(out, 36, resources.length)
  putU32(out, 44, rootAt)

  let at = HEAD_BYTES
  const offsets: number[][] = []
  for (const r of resources) {
    const own: number[] = []
    for (const s of r.sections) {
      own.push(at)
      out.set(s.payload, at)
      at += s.payload.length
    }
    offsets.push(own)
  }

  resources.forEach((r, ri) => {
    const table = at
    r.sections.forEach((s, si) => {
      if (s.tag.length !== 4) throw new Error(`sbd: section tag "${s.tag}" is not four characters`)
      for (let k = 0; k < 4; k++) out[at + k] = s.tag.charCodeAt(k)
      putU32(out, at + 4, s.id)
      putU32(out, at + 12, s.payload.length)
      putU32(out, at + 16, s.payload.length)
      putU32(out, at + 20, s.stamp)
      putU32(out, at + 28, offsets[ri][si])
      at += TABLE_ENTRY_BYTES
    })
    const trailer = at
    putU32(out, at, MARK)
    putU32(out, at + 4, r.sections.length)
    putU32(out, at + 8, r.sections.length)
    putU32(out, at + 16, table)
    at += TRAILER_BYTES

    const root = rootAt + ROOT_ENTRY_BYTES * ri
    if (r.tag.length !== 8) throw new Error(`sbd: resource tag "${r.tag}" is not eight characters`)
    if (r.nameField.length !== NAME_FIELD_BYTES) throw new Error('sbd: a resource name field is 40 bytes')
    putU32(out, root, ri + 1)
    putU32(out, root + 4, 1)
    for (let k = 0; k < 8; k++) out[root + 8 + k] = r.tag.charCodeAt(k)
    putU32(out, root + 20, trailer)
    out.set(r.nameField, root + 24)
  })
  return out
}
