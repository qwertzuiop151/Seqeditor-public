// The input of the OGDRAW port, and the small part of BioPerl's sequence model that OGDRAW's drawing code relies on.
//
// OGDRAW reads its annotation through BioPerl (Bio::SeqIO genbank). Its drawing depends on details of that model: the order of the parts
// of a join (complement(join(A,B)) keeps A,B; join(complement(B),complement(A)) is stored reversed as A,B), the start and end of a join
// (the FIRST part's start and the LAST part's end, so a join across the origin has start > end), and the strand of a join (undefined when
// its parts disagree, which makes OGDRAW skip the feature). This file reproduces exactly those rules (Bio::Factory::FTLocationFactory
// from_string, Bio::Location::Split start/end/strand, BioPerl 1.7.8) on the app's own annotation model, not with a second GenBank reader:
// the features come from `MapInput` (tools/linearmap/linearMap.ts, both OVE buckets, joins with their parts), and where the app remembered
// a location string the parser could not model (`originalLocations`, io/preserveLocations.ts: joins, mixed strands, unsure ends) that
// string gives the parts their own strands and BioPerl's order.
import { mapInputFromSequenceData, type MapFeature, type MapInput } from '../linearmap/linearMap'
import { extractFeatureName } from './ogdrawClasses'

/** One part of a location, 1-based inclusive; strand 1, -1, or undefined (BioPerl: not stated). */
export interface OgdrawPart { start: number; end: number; strand: number | undefined }

/** One annotation as OGDRAW reads it. */
export interface OgdrawFeature {
  /** The GenBank feature key (BioPerl primary_tag). */
  type: string
  /** The parts in BioPerl's stored order. */
  parts: OgdrawPart[]
  /** The location is a join/order (BioPerl Bio::Location::Split), even with one part. */
  split: boolean
  /** The qualifiers OGDRAW reads for the name (gene, label, note, locus_tag, product); values as in the file. */
  qualifiers: Record<string, string[]>
  /** MapFeature.index of the annotation (what the window's choice refers to). */
  index?: number
}

/** Everything OGDRAW reads from a GenBank record. */
export interface OgdrawRecord {
  length: number
  sequence: string
  circular: boolean
  /** DEFINITION line (BioPerl desc): the centre text of a map whose organelle is unknown. */
  definition: string
  /** BioPerl's species->binomial('FULL') (bioperlBinomialFromHeader); null when the record names none ("unknown organism"). */
  organism: string | null
  /** LOCUS name (BioPerl display_id): the second centre line of an unknown-organelle LINEAR map. */
  locusName: string
  features: OgdrawFeature[]
}

// ---------------------------------------------------------------------------------------------------------------------------------
// BioPerl location semantics
// ---------------------------------------------------------------------------------------------------------------------------------

/** Bio::Location::Split::strand (getter): the common strand of all parts, undefined as soon as one is missing or differs. */
export function splitStrand(parts: OgdrawPart[]): number | undefined {
  let strand: number | undefined
  for (const p of parts) {
    const l = p.strand
    if (!l || (strand && strand !== l)) return undefined
    if (!strand) strand = l
  }
  return strand
}

/** A location in BioPerl's model. */
export interface BpLocation { split: boolean; parts: OgdrawPart[] }

export const bpStart = (l: BpLocation): number => l.parts[0].start
export const bpEnd = (l: BpLocation): number => l.parts[l.parts.length - 1].end
export const bpStrand = (l: BpLocation): number | undefined => (l.split ? splitStrand(l.parts) : l.parts[0].strand)

/** Index of the parenthesis that closes the one at `open`. */
function closing(s: string, open: number): number {
  let depth = 0
  for (let i = open; i < s.length; i++) {
    if (s[i] === '(') depth++
    else if (s[i] === ')' && --depth === 0) return i
  }
  return -1
}

/** Split at commas that are not inside parentheses. */
function topLevelItems(s: string): string[] {
  const out: string[] = []
  let depth = 0, from = 0
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '(') depth++
    else if (s[i] === ')') depth--
    else if (s[i] === ',' && depth === 0) { out.push(s.slice(from, i)); from = i + 1 }
  }
  out.push(s.slice(from))
  return out.filter((x) => x.length > 0)
}

/** FTLocationFactory _parse_location: one span ("a..b", "<a..>b", "a", "a^b", "a.b", "acc:a..b"). */
function parseSpan(raw: string): OgdrawPart {
  let s = raw.replace(/\((\d+\.\d+)\)/g, '[$1]')
  const colon = /^(\S+):(.*)$/.exec(s)
  if (colon) s = colon[2]
  let [a, b] = s.split('..')
  if (b === undefined) {
    const m = /(\d+)([.^])(\d+)/.exec(s)
    if (m) { a = m[1]; b = m[3] } else b = a
  }
  const num = (x: string) => Number(/(\d+)/.exec(x)?.[1] ?? 0)
  let start = num(a), end = num(b), strand = 1
  if (start > end) { [start, end] = [end, start]; strand = -1 }
  return { start, end, strand }
}

/**
 * A GenBank location string in BioPerl's model (FTLocationFactory from_string for the forms GenBank uses): complement(...) sets every
 * part to -1 and keeps their order; join/order of spans keeps the written order unless EVERY span is complement(), then it is reversed.
 */
export function parseGenbankLocation(text: string): BpLocation {
  const s = text.replace(/\s+/g, '')
  const op = /^(complement|join|order|bond)\(/.exec(s)
  if (op && closing(s, op[0].length - 1) === s.length - 1) {
    const inner = s.slice(op[0].length, -1)
    if (op[1] === 'complement') {
      const loc = parseGenbankLocation(inner)
      return { split: loc.split, parts: loc.parts.map((p) => ({ ...p, strand: -1 })) }
    }
    const items = topLevelItems(inner)
    if (!/(?:join|order|bond)/.test(inner)) {
      const parts = items.map((it) => (/\(/.test(it) ? { ...parseSpan(/\((.*)\)/.exec(it)![1]), strand: -1 } : parseSpan(it)))
      // the strands as FTLocationFactory notes them: -1 for a complement() item, +1 for every other (also a reversed "b..a")
      const noted = items.map((it) => (/\(/.test(it) ? -1 : 1))
      return { split: true, parts: noted.every((x) => x === -1) ? parts.reverse() : parts }
    }
    // nested joins (rare): every item read on its own, parts flattened in written order
    return { split: true, parts: items.flatMap((it) => parseGenbankLocation(it).parts) }
  }
  return { split: false, parts: [parseSpan(s)] }
}

// ---------------------------------------------------------------------------------------------------------------------------------
// From the app's annotation model
// ---------------------------------------------------------------------------------------------------------------------------------

/** The name bio-parsers gives a feature when no /label is stated (its postProcessGenbankFeature after label and gene). */
function parserFallbackName(q: Record<string, string[]>): string {
  for (const k of ['ApEinfo_label', 'name', 'product', 'region_name', 'organism', 'locus_tag']) if (q[k]?.length) return String(q[k][0])
  if (q.note?.length) return String(q.note[0]).substr(0, 100)
  return 'Untitled Feature'
}

/**
 * The qualifiers OGDRAW reads, from a MapFeature. The app's reader consumes /label as the feature's name and leaves it out of the
 * qualifiers (bio-parsers postProcessGenbankFeature); a name that no other qualifier explains was therefore a /label.
 */
function ogdrawQualifiers(f: MapFeature): Record<string, string[]> {
  const q: Record<string, string[]> = {}
  for (const [k, v] of Object.entries(f.qualifiers)) q[k] = v.map(String)
  if (!q.label && !q.gene && f.label && f.label !== f.type && f.label !== parserFallbackName(q)) q.label = [f.label]
  return q
}

/** The location of a MapFeature as BioPerl would hold it when no original string is known. */
function locationOfParts(f: MapFeature): BpLocation {
  return { split: f.parts.length > 1, parts: f.parts.map((p) => ({ start: p.start, end: p.end, strand: p.strand })) }
}

/**
 * The remembered location strings of a document (io/preserveLocations.ts, `originalLocations`), indexed by feature key and the start/end
 * BioPerl gives them; each list in file order.
 */
function rememberedByStartEnd(original: Record<string, string[]> | undefined): Map<string, BpLocation[]> {
  const out = new Map<string, BpLocation[]>()
  for (const [key, list] of Object.entries(original ?? {})) {
    const [type, , , pragma] = key.split('\t')
    if (pragma) continue
    for (const text of list) {
      const loc = parseGenbankLocation(text)
      const k = `${type}\t${bpStart(loc)}\t${bpEnd(loc)}`
      ;(out.get(k) ?? out.set(k, []).get(k)!).push(loc)
    }
  }
  return out
}

/** The header fields the centre text uses. */
export interface OgdrawHeader { circular: boolean; definition: string; organism: string | null; locusName: string }

/**
 * OGDRAW's input from the app's annotation model. `originalLocations` (the document's remembered location strings) gives joins their
 * per-part strands and BioPerl's part order; without it every part has the feature's strand.
 */
export function ogdrawRecordFromMapInput(map: MapInput, header: OgdrawHeader, originalLocations?: Record<string, string[]>): OgdrawRecord {
  const remembered = rememberedByStartEnd(originalLocations)
  const taken = new Map<string, number>()
  const features: OgdrawFeature[] = []
  for (const f of map.features) {
    let loc = locationOfParts(f)
    // the remembered string of the same key, start and end, in file order
    const startEnd = f.source && !f.source.partial ? [f.source.start, f.source.end] : [bpStart(loc), bpEnd(loc)]
    const k = `${f.type.toLowerCase()}\t${startEnd[0]}\t${startEnd[1]}`
    const list = remembered.get(k)
    if (list) {
      const i = taken.get(k) ?? 0
      if (i < list.length) { loc = list[i]; taken.set(k, i + 1) }
    }
    features.push({ type: f.type, parts: loc.parts, split: loc.split, qualifiers: ogdrawQualifiers(f), index: f.index })
  }
  return { length: map.length, sequence: map.sequence, ...header, features }
}

interface SequenceDataLike {
  sequence?: string
  circular?: boolean
  name?: string
  definition?: string
  description?: string
  extraLines?: string[]
  originalLocations?: Record<string, string[]>
  features?: unknown
  primers?: unknown
}

/**
 * The organism name OGDRAW puts in the centre: BioPerl's species->binomial('FULL') of the record (Bio::SeqIO::genbank
 * _read_GenBank_Species, Bio::Species species/genus/sub_species/binomial, BioPerl 1.7.8), from the SOURCE/ORGANISM header lines the app's
 * reader keeps. Null where BioPerl has no species object (no ORGANISM name, or a SOURCE such as "unknown"): OGDRAW then writes
 * "unknown organism". For an ordinary "Genus species" this is the ORGANISM line; the rules matter for odd names ("synthetic construct"
 * becomes "artificial sequences synthetic construct", the last classification level standing in for the genus).
 */
export function bioperlBinomialFromHeader(lines: string[] | undefined): string | null {
  const SOURCE_TAGS = new Set(['SOURCE', 'ORGANISM', 'CLASSIFICATION'])
  const ann: Record<string, string> = {}
  let tag: string | undefined
  let started = false
  for (const raw of lines ?? []) {
    const line = raw.replace(/<[^>]+>/g, '').replace(/\r?\n$/, '')
    const m = /^(?:\s{0,2})(\w+)\s+(.+)?$/.exec(line)
    let data: string
    if (m) {
      if (!SOURCE_TAGS.has(m[1])) { if (started) break; tag = undefined; continue }
      tag = m[1]; data = m[2] || ''; started = true
    } else {
      if (!tag) continue
      data = line.replace(/^\s+/, '')
      if (tag !== 'CLASSIFICATION' && tag === 'ORGANISM' && /(?<!\bstr|\bvar)[;.]+(?!\d)/.test(line)) tag = 'CLASSIFICATION'
    }
    ann[tag] = tag in ann ? `${ann[tag]} ${data}` : data
  }
  const sl = ann.SOURCE, classLines = ann.CLASSIFICATION, sciName = ann.ORGANISM
  if (!sciName) return null
  const UNKNOWN = ['other', 'unknown organism', 'not specified', 'not shown', 'Unspecified', 'Unknown', 'None', 'unclassified', 'unidentified organism', 'not supplied']
  if (UNKNOWN.includes(sl ?? '')) return null
  const cls = (classLines ?? '').split(/(?<!subgen)[;.]+/).map((c) => c.trim().replace(/\s{2,}/g, ' '))
  // Bio::Species species(): the scientific name split into genus, species and sub-species (the Perl's own word rules)
  const root = classLines !== undefined ? cls[0] : sciName
  let species: string | undefined, genus: string | undefined, subSpecies: string | undefined
  const fl = sciName.split(' ').filter((x) => x.length)
  if (fl.length > 1 && root !== 'Viruses') {
    if (/^[A-Z]/.test(fl[0])) genus = fl.shift()
    if (fl.length) {
      let sp = ''
      while (fl.length) { const fld = fl.shift()!; sp += `${fld} `; if (/(sp\.|var\.)/.test(fld)) break }
      species = sp.slice(0, -1)
      if (fl.length) subSpecies = fl.join(' ')
    } else species = 'sp.'
    let unconv = false
    for (const u of ['unknown', 'unclassified', 'uncultured', 'unidentified']) {
      if (genus && new RegExp(u, 'i').test(genus)) { species = `${genus} ${species}`; genus = undefined; unconv = true; break }
      if (new RegExp(u, 'i').test(species!)) { unconv = true; break }
    }
    if (!unconv && !subSpecies) { const two = /^(\w+)\s(\w+)$/.exec(species!); if (two) { species = two[1]; subSpecies = two[2] } }
  } else species = sciName
  // genus(): the taxon's ancestor, i.e. the last classification level, when the name gave none
  if (genus === undefined) { const last = cls.filter((c) => c.length); genus = classLines !== undefined && last.length ? last[last.length - 1] : undefined }
  const g = genus ?? ''
  let sp = species ?? 'sp.'
  try { sp = sp.replace(new RegExp(`${g}\\s+`), '') } catch { /* a genus that is no valid pattern: Perl would die; keep */ }
  let bi = `${g} ${sp}`
  if (subSpecies) {
    let ssp = subSpecies
    try { ssp = ssp.replace(new RegExp(`${bi}\\s+`), '').replace(new RegExp(`${sp}\\s+`), '') } catch { /* see above */ }
    bi += ` ${ssp}`
  }
  return bi
}

/** OGDRAW's input from an open document (OVE sequence data as the app's reader produces it). */
export function ogdrawRecordFromSequenceData(sd: SequenceDataLike, organism?: string | null): OgdrawRecord {
  const map = mapInputFromSequenceData(sd as Parameters<typeof mapInputFromSequenceData>[0])
  return ogdrawRecordFromMapInput(map, {
    circular: !!sd.circular,
    definition: String(sd.definition ?? sd.description ?? ''),
    organism: organism !== undefined ? organism : bioperlBinomialFromHeader(sd.extraLines),
    locusName: String(sd.name ?? ''),
  }, sd.originalLocations)
}

/**
 * Plasmid mode ("draw all chosen"): the record reduced to the chosen annotations (MapFeature indices; omitted = all), and where a gene
 * and its CDS (or exon) are both chosen, the CDS/exon is left out so the gene is drawn once, with the gene's span as OGDRAW would draw it
 * (same name by OGDRAW's naming rule, same strand, overlapping).
 */
export function plasmidModeRecord(record: OgdrawRecord, chosen?: readonly number[]): OgdrawRecord {
  const pick = chosen ? new Set(chosen) : null
  const feats = pick ? record.features.filter((f) => f.index !== undefined && pick.has(f.index)) : record.features
  const strandOf = (f: OgdrawFeature) => (f.split ? splitStrand(f.parts) : f.parts[0]?.strand)
  const overlaps = (a: OgdrawFeature, b: OgdrawFeature) => a.parts.some((p) => b.parts.some((q) => p.start <= q.end && q.start <= p.end))
  const genes = feats.filter((f) => f.type === 'gene')
  const kept = feats.filter((f) => {
    if (!/^(CDS|exon)$/i.test(f.type)) return true
    const n = extractFeatureName(f.type, f.qualifiers)
    return !genes.some((g) => extractFeatureName(g.type, g.qualifiers) === n && strandOf(g) === strandOf(f) && overlaps(g, f))
  })
  return { ...record, features: kept }
}
