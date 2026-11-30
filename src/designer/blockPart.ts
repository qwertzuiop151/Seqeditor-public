// The sequence a Designer block holds (issue #219, 29.11.2026): how it is made from what "Add to Custom cloning" takes from a map, how it is read back from a
// .seqdesign file, how it is used in the block's orientation, and the text that says what it is. Pure: no React, no DOM, no storage.
//
// The part model is the one of Custom cloning (`AssemblyPart`): a block holds the same bases, annotations and source construct, so that "Send to
// Custom cloning" hands over exactly what the map gave. Nothing here re-implements it: the reversed strand comes from `reversedPart` (bases, template and
// annotations mirrored together), the hash of a source from `sourceKey`. The construct a part was cut from (its PCR template) is written to a .seqdesign file ONCE per
// source, in a table of sources shared by all blocks, and a block refers to it by the key of the parts list (`sourceKey`) with the same three fields a stored part of
// the parts list holds (`tk` the key, `ts` the part's start in the source, `tc` its topology): a construct of several hundred kb cut into five blocks is in the file once.
import { reversedPart, sourceKey, type AssemblyPart, type AssemblyPartInput } from '../tools/cloning/assemblyParts'
import type { PartTemplate } from '../tools/cloning/cloningTypes'
import type { PartAnnotation } from '../tools/cloning/partAnnotations'
import type { BlockPart, DesignBox } from './designTypes'

/** The part a range of a map gave, as a block holds it (the part's own name is dropped: the block has its own; `feature` is the range's name where it had one). */
export function blockPartOf(input: AssemblyPartInput, feature?: string): BlockPart {
  const name = feature?.trim()
  return {
    sequence: input.sequence.toUpperCase(),
    source: input.source,
    ...(name ? { feature: name } : {}),
    ...(input.template ? { template: input.template } : {}),
    ...(input.annotations?.length ? { annotations: input.annotations } : {}),
  }
}

/**
 * The block's sequence as the DESIGN uses it: the part as the map showed it, or its reverse complement where the block's orientation is `reverse`
 * (orientation `none` and `forward` use the part as it is). The bases, the template and the annotations turn together; null for a block without a sequence.
 */
export function blockPartInDesign(box: DesignBox): (AssemblyPartInput & { annotations: PartAnnotation[] }) | null {
  const p = box.part
  if (!p) return null
  const base: AssemblyPart = { id: '', name: box.name, sequence: p.sequence, source: p.source, template: p.template, annotations: p.annotations }
  const used = box.direction === 'reverse' ? reversedPart(base) : base
  return {
    name: box.name,
    sequence: used.sequence,
    source: p.source,
    ...(used.template ? { template: used.template } : {}),
    annotations: used.annotations ?? [],
    ...(used.reversed ? { reversed: true } : {}),
    ...(box.unmarked ? { unmarked: true } : {}),
  }
}

/** The construct of a source as the part list words it ("pDC070: 120-980"): the text before the range. */
function constructOfSource(source: string): string {
  return source.replace(/: [\d,]+-[\d,]+$/, '')
}

/** The text under a block's name: the feature the sequence was taken from and its construct ("CaMV 35S promoter, pDC070"); a plain selection has no feature, so the construct and the range ("pDC070: 120-980"). */
export function blockSourceLine(part: BlockPart): string {
  return part.feature ? `${part.feature}, ${constructOfSource(part.source)}` : part.source
}

/** The block tooltip's line about its sequence: the real length (the block's width stays relative) and the source. */
export function blockSequenceTooltip(part: BlockPart): string {
  return `Sequence: ${part.sequence.length} bp from ${part.source}${part.feature ? ` (${part.feature})` : ''}`
}

/**
 * A short signature of a block's sequence for the unsaved-changes comparison: its length, a hash of the bases, its source and its annotations and template.
 * The comparison runs every 1.5 s over every open design (workspace), so it must not serialise a source construct of several hundred kb each time.
 */
export function blockPartSignature(part: BlockPart): string {
  const t = part.template
  return [
    sourceKey(part.sequence),
    part.source,
    part.feature ?? '',
    t ? `${sourceKey(t.sequence, t.circular)}@${t.start}` : '',
    JSON.stringify(part.annotations ?? []),
  ].join('|')
}

// --- the sources of a .seqdesign file: each construct once ---

/** A source construct as the file keeps it: the same entry the stored sources of the parts list hold (`assemblyParts`: its bases and whether it is circular). */
export interface StoredSource {
  sequence: string
  circular: boolean
}
/** The table of sources of a file: the key of `sourceKey` to the source, so that blocks cut from the same construct share one entry. */
export type StoredSources = Record<string, StoredSource>

/**
 * The part of a block as the file writes it: the template is not written inline but as a reference into `sources`, which receives the source here (once, however many blocks are cut from it):
 * `tk` the key, `ts` the part's start in the source, `tc` its topology, as a stored part of the parts list holds them. A part without a template has none of the three.
 */
export function blockPartToJson(part: BlockPart, sources: StoredSources): Record<string, unknown> {
  const { template, ...rest } = part
  if (!template) return rest
  const tk = sourceKey(template.sequence, template.circular)
  sources[tk] = { sequence: template.sequence, circular: template.circular }
  return { ...rest, tk, ts: template.start, tc: template.circular }
}

/** The table of sources of a file (an entry that is no run of letters with a topology is no source); empty for a file that has none. */
export function sourcesFromJson(raw: unknown): StoredSources {
  const out: StoredSources = {}
  if (!raw || typeof raw !== 'object') return out
  for (const [key, v] of Object.entries(raw as Record<string, unknown>)) {
    const s = v as Record<string, unknown> | null
    if (s && typeof s === 'object' && typeof s.sequence === 'string' && /^[A-Za-z]+$/.test(s.sequence) && typeof s.circular === 'boolean') out[key] = { sequence: s.sequence.toUpperCase(), circular: s.circular }
  }
  return out
}

// --- reading a block's sequence from a .seqdesign file ---

const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v)

/** The template a block's reference gives back from the table: the source, the part's start in it and, first, the part's own topology (as the parts list reads it); none where the key is not in the table or the start is not in the source. */
function templateFromReference(p: Record<string, unknown>, sources: StoredSources): PartTemplate | undefined {
  const src = typeof p.tk === 'string' ? sources[p.tk] : undefined
  if (!src || !isInt(p.ts) || p.ts < 0 || p.ts >= src.sequence.length) return undefined
  return { sequence: src.sequence, circular: typeof p.tc === 'boolean' ? p.tc : src.circular, start: p.ts }
}

function qualifiersFromJson(raw: unknown): Record<string, string[]> {
  const out: Record<string, string[]> = {}
  if (!raw || typeof raw !== 'object') return out
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (Array.isArray(v)) out[k] = v.filter((x) => typeof x === 'string')
  }
  return out
}

function locationsFromJson(raw: unknown, len: number): { start: number; end: number }[] | undefined {
  if (!Array.isArray(raw)) return undefined
  const ok = raw.filter((l): l is { start: number; end: number } => !!l && isInt(l.start) && isInt(l.end) && l.start >= 0 && l.start <= l.end && l.end < len)
  return ok.length === raw.length && ok.length > 1 ? ok : undefined
}

function annotationFromJson(raw: unknown, len: number): PartAnnotation | null {
  const a = raw as Record<string, unknown> | null
  if (!a || typeof a !== 'object' || typeof a.name !== 'string' || typeof a.type !== 'string') return null
  if (!isInt(a.start) || !isInt(a.end) || a.start < 0 || a.start > a.end || a.end >= len) return null
  const locations = locationsFromJson(a.locations, len)
  return {
    name: a.name,
    type: a.type,
    start: a.start,
    end: a.end,
    ...(locations ? { locations } : {}),
    strand: a.strand === -1 ? -1 : 1,
    qualifiers: qualifiersFromJson(a.qualifiers),
    ...(typeof a.arrowheadType === 'string' ? { arrowheadType: a.arrowheadType } : {}),
    ...(a.clipped === true ? { clipped: true } : {}),
    ...(a.clippedStart === true ? { clippedStart: true } : {}),
    ...(a.clippedEnd === true ? { clippedEnd: true } : {}),
    ...(isInt(a.fullLength) ? { fullLength: a.fullLength } : {}),
  }
}

/** The sequence a block of a .seqdesign file holds (`sources`: the table of the file its template refers to); undefined for a block without one (a stored sequence that is no run of letters is no sequence). */
export function blockPartFromJson(raw: unknown, sources: StoredSources = {}): BlockPart | undefined {
  const p = raw as Record<string, unknown> | null
  if (!p || typeof p !== 'object' || typeof p.sequence !== 'string' || !/^[A-Za-z]+$/.test(p.sequence)) return undefined
  const sequence = p.sequence.toUpperCase()
  const template = templateFromReference(p, sources)
  const annotations = Array.isArray(p.annotations) ? p.annotations.map((a) => annotationFromJson(a, sequence.length)).filter((a): a is PartAnnotation => a !== null) : []
  return {
    sequence,
    source: typeof p.source === 'string' ? p.source : '',
    ...(typeof p.feature === 'string' && p.feature ? { feature: p.feature } : {}),
    ...(template ? { template } : {}),
    ...(annotations.length ? { annotations } : {}),
  }
}
