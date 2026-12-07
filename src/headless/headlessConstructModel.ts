// The construct as the harness states it in JSON (coordinates 1-based and inclusive, a feature that crosses the origin has end below start), the way a request names a construct (a file,
// the text of a file, or bases with annotations), and the conversion between that form and the record the app's readers and writers hold (0-based, notes). The app's own reader reads
// every file (`parseSequenceFile`), so a file gives here exactly the construct the app opens: the same format rules, the same ring rule, the same names of annotations.
import { basename, extname } from 'node:path'
import { BadRequestError, NoResultError, type Shape } from './headlessContract'
import { bytesOfFile, fileObjectOf } from './headlessEnvironment'

/** An annotation as a request or an answer states it. `start` and `end` are 1-based and inclusive; `end` below `start` means that the annotation crosses the origin of a ring. */
export interface FeatureJson {
  name: string
  type: string
  start: number
  end: number
  strand: number
  locations?: { start: number; end: number }[]
  qualifiers: Record<string, string[]>
}

export interface ConstructJson {
  name: string
  circular: boolean
  length: number
  description?: string
  accession?: string
  features: FeatureJson[]
  primers: FeatureJson[]
  sequence?: string
}

/** The record the app's readers produce and its writers take (OVE's sequence data): 0-based inclusive coordinates, qualifiers in `notes`. */
export interface SequenceDataLike {
  name?: string
  sequence?: string
  circular?: boolean
  description?: string
  accession?: string
  features?: unknown
  primers?: unknown
  [key: string]: unknown
}

export const FEATURE_SHAPE: Shape = {
  name: 'string',
  type: 'string',
  start: 'integer',
  end: 'integer',
  strand: 'integer',
  'locations?': [{ start: 'integer', end: 'integer' }],
  qualifiers: { '*': ['string'] },
}

export const CONSTRUCT_JSON_SHAPE: Shape = {
  name: 'string',
  circular: 'boolean',
  length: 'integer',
  'description?': 'string',
  'accession?': 'string',
  features: [FEATURE_SHAPE],
  primers: [FEATURE_SHAPE],
  'sequence?': 'string',
}

/** An annotation in a request: only the name, the range and the strand are needed. */
export const FEATURE_INPUT_SHAPE: Shape = {
  name: 'string',
  'type?': 'string',
  start: 'integer',
  end: 'integer',
  'strand?': 'integer',
  'locations?': [{ start: 'integer', end: 'integer' }],
  'qualifiers?': { '*': ['string'] },
}

/**
 * How a request names a construct: give exactly one of `file` (a path), `text` (the text of a file, with `fileName` so that its format is known) or `sequence` (bases, with optional
 * name and annotations). `circular` states the topology; without it a file opens as the app opens it (a ring, whatever the file says; a `.sbd` keeps its own statement) and a sequence is a ring.
 */
export const CONSTRUCT_REF_SHAPE: Shape = {
  'file?': 'string',
  'text?': 'string',
  'fileName?': 'string',
  'sequence?': 'string',
  'name?': 'string',
  'circular?': 'boolean',
  'features?': [FEATURE_INPUT_SHAPE],
  'primers?': [FEATURE_INPUT_SHAPE],
}

type AnnotationLike = { name?: unknown; type?: unknown; start?: unknown; end?: unknown; strand?: unknown; forward?: unknown; locations?: unknown; notes?: unknown }

function qualifiersOf(notes: unknown): Record<string, string[]> {
  const out: Record<string, string[]> = {}
  if (!notes || typeof notes !== 'object') return out
  for (const [k, v] of Object.entries(notes as Record<string, unknown>)) {
    const values = (Array.isArray(v) ? v : [v]).filter((x) => x != null).map((x) => String(x))
    if (values.length) out[k] = values
  }
  return out
}

function listOf(bucket: unknown): AnnotationLike[] {
  if (Array.isArray(bucket)) return bucket as AnnotationLike[]
  if (bucket && typeof bucket === 'object') return Object.values(bucket as Record<string, AnnotationLike>)
  return []
}

function featureJsonOf(a: AnnotationLike, fallbackType: string): FeatureJson | null {
  const start = Number(a.start)
  const end = Number(a.end)
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null
  const segments = Array.isArray(a.locations)
    ? (a.locations as { start?: unknown; end?: unknown }[]).map((l) => ({ start: Number(l.start) + 1, end: Number(l.end) + 1 })).filter((l) => Number.isFinite(l.start) && Number.isFinite(l.end))
    : []
  return {
    name: String(a.name ?? ''),
    type: String(a.type ?? fallbackType),
    start: start + 1,
    end: end + 1,
    strand: a.strand === -1 || a.forward === false ? -1 : 1,
    ...(segments.length >= 2 ? { locations: segments } : {}),
    qualifiers: qualifiersOf(a.notes),
  }
}

/** The construct as JSON from the record of the app's reader. */
export function constructJsonOf(sd: SequenceDataLike, opts: { withSequence?: boolean } = {}): ConstructJson {
  const sequence = String(sd.sequence ?? '')
  const features = listOf(sd.features).flatMap((a) => featureJsonOf(a, 'misc_feature') ?? [])
  const primers = listOf(sd.primers).flatMap((a) => featureJsonOf(a, 'primer_bind') ?? [])
  return {
    name: String(sd.name ?? ''),
    circular: !!sd.circular,
    length: sequence.length,
    ...(sd.description ? { description: String(sd.description) } : {}),
    ...(sd.accession ? { accession: String(sd.accession) } : {}),
    features,
    primers,
    ...(opts.withSequence ? { sequence } : {}),
  }
}

type FeatureInput = { name: string; type?: string; start: number; end: number; strand?: number; locations?: { start: number; end: number }[]; qualifiers?: Record<string, string[]> }

function annotationOf(f: FeatureInput, length: number, where: string, i: number): Record<string, unknown> {
  if (f.start < 1 || f.end < 1 || f.start > length || f.end > length) throw new BadRequestError(`${where}[${i}] "${f.name}": the range ${f.start}..${f.end} lies outside the sequence (1..${length})`)
  const strand = f.strand === -1 ? -1 : 1
  return {
    name: f.name,
    type: f.type ?? 'misc_feature',
    start: f.start - 1,
    end: f.end - 1,
    strand,
    forward: strand === 1,
    ...(f.locations && f.locations.length >= 2 ? { locations: f.locations.map((l) => ({ start: l.start - 1, end: l.end - 1 })) } : {}),
    notes: f.qualifiers ?? {},
  }
}

/** The record the app's writers take, from a construct as a request states it (bases with annotations). */
export function sequenceDataOfInput(input: { name?: string; sequence: string; circular: boolean; features?: FeatureInput[]; primers?: FeatureInput[] }): SequenceDataLike {
  const n = input.sequence.length
  return {
    name: input.name ?? 'construct',
    sequence: input.sequence,
    circular: input.circular,
    features: (input.features ?? []).map((f, i) => annotationOf(f, n, 'features', i)),
    primers: (input.primers ?? []).map((f, i) => annotationOf({ ...f, type: f.type ?? 'primer_bind' }, n, 'primers', i)),
  }
}

export interface ConstructRef {
  file?: string
  text?: string
  fileName?: string
  sequence?: string
  name?: string
  circular?: boolean
  features?: FeatureInput[]
  primers?: FeatureInput[]
}

export interface LoadedConstruct {
  /** The name the construct goes by: the request's, else the record's, else the file's name. */
  name: string
  /** The bases as the record holds them (the case of the file is kept). */
  sequence: string
  circular: boolean
  sequenceData: SequenceDataLike
  source: { kind: 'file' | 'text' | 'sequence'; file?: string; format: string; circularBy: 'open rule' | 'file' | 'request' }
  /** Notices of the reader (annotations that lay outside the sequence and were moved into it). */
  warnings: string[]
  /** true for a construct read from a file or text (its record carries the source text, so that a write keeps it). */
  fromSource: boolean
}

const IUPAC_BASES = /^[ACGTUNRYSWKMBDHV]+$/i

/** Reads the construct a request names, with the app's reader. */
export async function loadConstruct(ref: ConstructRef, where = 'construct'): Promise<LoadedConstruct> {
  const given = [ref.file !== undefined, ref.text !== undefined, ref.sequence !== undefined].filter(Boolean).length
  if (given !== 1) throw new BadRequestError(`${where}: give exactly one of "file", "text" (with "fileName") or "sequence"`)
  if (ref.sequence !== undefined) {
    const sequence = ref.sequence.replace(/\s+/g, '')
    if (!sequence) throw new BadRequestError(`${where}.sequence is empty`)
    const bad = [...sequence].find((c) => !IUPAC_BASES.test(c))
    if (bad !== undefined) throw new BadRequestError(`${where}.sequence holds "${bad}", which is no base (A C G T U and the IUPAC codes are read)`)
    const circular = ref.circular ?? true
    const sequenceData = sequenceDataOfInput({ name: ref.name, sequence, circular, features: ref.features, primers: ref.primers })
    return { name: ref.name ?? 'construct', sequence, circular, sequenceData, source: { kind: 'sequence', format: 'sequence', circularBy: 'request' }, warnings: [], fromSource: false }
  }
  if (ref.features || ref.primers) throw new BadRequestError(`${where}: "features" and "primers" go with "sequence"; a file or a text carries its own annotations`)
  const { parseSequenceFile, annotationsMovedOnOpen, annotationsMovedMessage } = await import('../io/parseSequenceFile')
  let file: File
  let fileName: string
  if (ref.file !== undefined) {
    fileName = basename(ref.file)
    file = fileObjectOf(ref.file)
  } else {
    if (!ref.fileName) throw new BadRequestError(`${where}: "text" needs "fileName" (its extension says the format)`)
    fileName = ref.fileName
    file = new File([ref.text as string], ref.fileName)
  }
  const ext = extname(fileName).slice(1).toLowerCase()
  let parsed: SequenceDataLike
  try {
    parsed = (await parseSequenceFile(file)) as SequenceDataLike
  } catch (e) {
    throw new NoResultError('not-a-construct', `${fileName}: ${e instanceof Error ? e.message : String(e)}`)
  }
  const overridden = ref.circular !== undefined
  if (overridden) parsed.circular = ref.circular
  const warnings: string[] = []
  const moved = annotationsMovedOnOpen(parsed)
  if (moved.length) warnings.push(annotationsMovedMessage(moved, String(parsed.sequence ?? '').length))
  const circularBy = overridden ? 'request' : ext === 'sbd' || ext === 'fastq' || ext === 'fq' ? 'file' : 'open rule'
  return {
    name: ref.name ?? (parsed.name ? String(parsed.name) : fileName.replace(/\.[^.]+$/, '')),
    sequence: String(parsed.sequence ?? ''),
    circular: !!parsed.circular,
    sequenceData: parsed,
    source: { kind: ref.file !== undefined ? 'file' : 'text', ...(ref.file !== undefined ? { file: ref.file } : {}), format: ext || 'unknown', circularBy },
    warnings,
    fromSource: true,
  }
}

/** The bytes of a file as text (for operations that read plain text lists: primers, oligos). */
export function textOfFile(p: string): string {
  return Buffer.from(bytesOfFile(p)).toString('utf8')
}
