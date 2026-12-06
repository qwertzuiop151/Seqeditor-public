// GenBank fidelity, the general solution: DO NOT RE-SERIALISE WHAT NOBODY TOUCHED.
//
// Every writer that rebuilds a file from the parsed object differs from the source, because the
// source states things the object does not model. Measured over the 188-file corpus with the
// current exporter: **0 files** came back identical after open+save with no change at all —
// 8633 feature lines, 1404 unquoted `/label`s, 1320 `/codon_start`s and 107 line-ending styles
// differed, and bio-parsers additionally invents a `/label` for every feature that had none
// (10 586 of them). Those are not bugs to file one by one; that is what re-serialising IS.
//
// So the file is not rebuilt. The ORIGINAL TEXT is kept, and only the parts that actually changed
// are rewritten:
//
//   * the header (LOCUS ... FEATURES) is copied verbatim — the LOCUS date, ACCESSION spacing,
//     COMMENT block and everything else survive because nothing regenerates them;
//   * each feature block is copied verbatim while its feature is unchanged, and re-serialised only
//     when the user edited it;
//   * the ORIGIN block is copied verbatim while the sequence is unchanged;
//   * the file's own line-ending style is restored.
//
// A feature is matched to its block by `locationKeyOf` — the same key `preserveLocations` uses,
// measured at 33 830 of 33 834 blocks (100.0%). "Unchanged" is decided by comparing against the
// source RE-PARSED at save time, so the comparison is between two objects of the same shape and
// cannot drift with the parser.
//
// WHAT THIS DELIBERATELY DOES NOT DO: it never guesses. A file we cannot align (no source text, a
// key that does not match, a sequence that changed) falls back to the full re-serialisation, which
// is exactly today's behaviour. Fidelity improves where it can be proven and nowhere else.
import { asOveArray } from '../ove/collections'
import { locationKeyOf, pragmaOfBlock, PRAGMA_BUCKETS } from './preserveLocations'
import { diffSequence } from './sbdDiffOps'

export interface SourceBlock {
  key: string
  text: string
}

/** CR, CRLF and LF, built from char codes so an editing pass cannot turn them into real breaks. */
const CR = String.fromCharCode(13)
const LF = String.fromCharCode(10)

export function lineEndingOf(text: string): string {
  return text.includes(CR + LF) ? CR + LF : LF
}

export function toLineEnding(text: string, ending: string): string {
  const normalised = text.split(CR + LF).join(LF).split(CR).join(LF)
  return ending === LF ? normalised : normalised.split(LF).join(ending)
}

/**
 * The three parts of a GenBank file: everything up to and including the FEATURES line, the feature
 * table, and ORIGIN onwards — as EXACT substrings of the input.
 *
 * Nothing is normalised here. Several real files mix line endings (pDC003_1.seq has 136 lone CRs
 * and a single CRLF; a generated fixture has CRLF everywhere but LF inside its COMMENT), and
 * rewriting them all to one style is itself a difference — it was the last reason 12 files still
 * came back changed. Slicing the original keeps whatever each line had.
 */
export function splitGenbank(text: string): { head: string; body: string; mid: string; tail: string } | null {
  const featuresAt = text.search(/^FEATURES\b/m)
  if (featuresAt < 0) return null
  const afterFeaturesLine = text.indexOf(LF, featuresAt)
  if (afterFeaturesLine < 0) return null
  const originAt = text.search(/^ORIGIN\b/m)
  if (originAt < 0 || originAt < afterFeaturesLine) return null
  // THE FEATURE TABLE ENDS AT THE FIRST TOP-LEVEL LINE, which is not always ORIGIN (correctness
  // review 11.11.2026). Older writers put `BASE COUNT ...` between the table and ORIGIN (pDC044.seq);
  // with the table cut at ORIGIN that line became the tail of the last feature block, and every
  // feature added to the document was written BEHIND it: a file Biopython refuses ("Sequence line
  // mal-formed"). Whatever stands between the table and ORIGIN is `mid` and is copied as it is.
  const rest = text.slice(afterFeaturesLine + 1, originAt)
  const topLevel = rest.search(/^\S/m)
  const bodyEnd = topLevel < 0 ? originAt : afterFeaturesLine + 1 + topLevel
  return {
    head: text.slice(0, afterFeaturesLine + 1),
    body: text.slice(afterFeaturesLine + 1, bodyEnd),
    mid: text.slice(bodyEnd, originAt),
    tail: text.slice(originAt),
  }
}

/** Lines WITH their own endings, so concatenating them reproduces the input byte for byte. */
function linesWithEndings(text: string): string[] {
  return text.match(/[^\r\n]*(?:\r\n|\r|\n|$)/g)?.filter((l, i, a) => l !== '' || i < a.length - 1) ?? []
}

/** Every feature block of a feature table, keyed the way preserveLocations keys them. Each block's
 *  text carries its own line endings, so an unchanged block is re-emitted exactly as it arrived. */
export function collectSourceBlocks(body: string): SourceBlock[] {
  const out: SourceBlock[] = []
  let current: string[] = []
  const flush = () => {
    if (!current.length) return
    const block = current.join('')
    current = []
    const m = /^\s{5}(\S+)\s+([\s\S]*?)(?=[\r\n]\s+\/|$)/.exec(block)
    if (!m) return
    const numbers = [...m[2].replace(/\s+/g, '').matchAll(/\d+/g)].map((x) => Number(x[0]))
    if (numbers.length < 1) return
    out.push({ key: locationKeyOf(m[1], numbers[0], numbers[numbers.length - 1], pragmaOfBlock(block)), text: block })
  }
  for (const line of linesWithEndings(body)) {
    if (/^\s{5}\S/.test(line)) flush()
    current.push(line)
  }
  flush()
  return out
}

interface FeatureLike {
  name?: string
  type?: string
  start?: number
  end?: number
  strand?: number
  arrowheadType?: unknown
  locations?: { start: number; end: number }[]
  notes?: Record<string, unknown>
  [key: string]: unknown
}

/** The spans of a join, null for a feature of one span (where `locations` is absent or repeats start and end). */
function innerSpans(f: FeatureLike): number[][] | null {
  return Array.isArray(f.locations) && f.locations.length > 1 ? f.locations.map((l) => [l.start, l.end]) : null
}

/** The fields that end up in the file. Two features agreeing here produce the same block. The spans
 *  of a join are among them (whole-app review 22.11.2026): an edited inner span changes neither start
 *  nor end, and the block was kept as the file had it. */
function fingerprint(f: FeatureLike): string {
  const notes: Record<string, unknown> = {}
  for (const k of Object.keys(f.notes || {}).sort()) notes[k] = (f.notes as Record<string, unknown>)[k]
  return JSON.stringify({
    name: f.name ?? '',
    type: (f.type ?? '').toLowerCase(),
    start: f.start,
    end: f.end,
    locations: innerSpans(f),
    strand: f.strand,
    arrowheadType: f.arrowheadType ?? null,
    notes,
  })
}

/** GenBank feature key + first/last coordinate, from a PARSED feature (1-based, as the text is).
 *  Tolerates an absent entry: deleting from an ARRAY of features leaves a hole, and the collection
 *  helper hands that hole straight on — found by the deletion test, which is where it would have
 *  hit a user first. */
function keyOfParsedFeature(f: FeatureLike | undefined | null, pragma = ''): string | null {
  if (!f || typeof f.start !== 'number' || typeof f.end !== 'number') return null
  const type = f.type || 'misc_feature'
  return locationKeyOf(type, f.start + 1, f.end + 1, pragma)
}

/** A document's annotation buckets, as far as this module reads them. */
export interface AnnotationBuckets {
  features?: unknown
  primers?: unknown
  [bucket: string]: unknown
}

/**
 * Every annotation the writer serialises, with its key, in the writer's order: features, primers,
 * then the pragma buckets (Parts and the j5 ones). Whole-app review 22.11.2026: only features and
 * primers were read here, so a Part of the file had "no annotation any more" and its block was
 * removed on every save, and a new Part was never written.
 */
export function annotationsOf(doc: AnnotationBuckets): { feature: FeatureLike; key: string | null }[] {
  // `.filter(Boolean)`: deleting from an array of features leaves a hole that surfaces as undefined.
  const out = [...asOveArray<FeatureLike>(doc.features), ...asOveArray<FeatureLike>(doc.primers)].filter(Boolean).map((feature) => ({ feature, key: keyOfParsedFeature(feature) }))
  for (const { bucket, pragma } of PRAGMA_BUCKETS)
    for (const feature of asOveArray<FeatureLike>(doc[bucket]).filter(Boolean)) out.push({ feature, key: keyOfParsedFeature(feature, pragma) })
  return out
}

/**
 * The bases stated by an ORIGIN block — the source's own sequence, read straight out of the text so
 * no second copy of it has to be carried around, and no hash can collide.
 */
export function sequenceOfOrigin(tail: string): string {
  const out: string[] = []
  for (const line of tail.split(LF).slice(1)) {
    if (/^\/\//.test(line.trim())) break
    out.push(line.replace(/[^A-Za-z]/g, ''))
  }
  // Case kept: the reader and the full rebuild keep the letter case of the bases, so a case change (OVE's Change Case in the selection
  // menu) is a change of the sequence. Compared lowercased, it was copied back as the old ORIGIN block (whole-app review, packet 3).
  return out.join('')
}

/**
 * The head of the source with the topology the document has now, where the user chose Linear for a file whose LOCUS says circular.
 * The other direction is not written: every file opens as a ring whatever its LOCUS says (io/openTopology.ts), so a ring on a
 * LOCUS that says linear is the open rule, not a choice, and an unchanged file must stay byte-identical. The token is replaced in
 * place, padded to its width, so the columns of the LOCUS line stay where they are (whole-app review, packet 3).
 */
export function headWithTopology(head: string, circular: boolean | undefined): string {
  if (circular !== false) return head
  return head.replace(/^(LOCUS[^\r\n]*?)\bcircular\b( ?)/m, (_m, before: string, space: string) => `${before}linear${space ? '   ' : ''}`)
}

/** What `saveKeepingSource` needs to know about the source's features: their fingerprints, keyed. */
export type SourceFingerprints = Record<string, string[]>

/**
 * Under this key `fingerprintsOf` also keeps the record's NAME and DESCRIPTION as they were at open time (whole-app review level C, c1-01):
 * the head of the file is copied as it is, so without them a name or description changed under Properties > General was never written while
 * the bases were unchanged. No annotation key can be this one: every key starts with the feature key (`locationKeyOf`), never a line break.
 */
const RECORD_KEY = `${LF}record`

interface RecordFields {
  name: string
  description: string
}

const recordFieldsOf = (doc: AnnotationBuckets): RecordFields => ({
  name: typeof doc.name === 'string' ? doc.name : '',
  description: typeof doc.description === 'string' ? doc.description : '',
})

/** The record's name and description as the file was opened, when the fingerprints were taken by this version (undefined otherwise). */
export function recordAtOpen(fingerprints: SourceFingerprints | undefined): RecordFields | undefined {
  const print = fingerprints?.[RECORD_KEY]?.[0]
  return print === undefined ? undefined : (JSON.parse(print) as RecordFields)
}

export function fingerprintsOf(parsed: AnnotationBuckets): SourceFingerprints {
  const out: SourceFingerprints = {}
  for (const { feature, key } of annotationsOf(parsed)) {
    if (!key) continue
    ;(out[key] ??= []).push(fingerprint(feature))
  }
  out[RECORD_KEY] = [JSON.stringify(recordFieldsOf(parsed))]
  return out
}

/** A line of the head, with its own line ending. */
const HEAD_LINE = '[^\\r\\n]*(?:\\r\\n|\\r|\\n)'

/**
 * The head with the record name and description the document has now, where either differs from what the file was opened with. The LOCUS
 * name and the DEFINITION are taken from the writer's own head (`written`), so they read exactly as a rebuilt file states them; the name
 * replaces the second token of the LOCUS line in place, padded so the columns behind it stay where they were, and the DEFINITION replaces
 * the file's DEFINITION line with its continuation lines (or stands under the LOCUS line where the file had none). Everything else of the
 * head stays byte for byte.
 */
function headWithRecord(head: string, opened: RecordFields | undefined, now: RecordFields, written: () => string, ending: string): string {
  if (!opened || (opened.name === now.name && opened.description === now.description)) return head
  const rebuilt = toLineEnding(written(), ending)
  let out = head
  if (opened.name !== now.name) {
    const name = /^LOCUS +(\S+)/m.exec(rebuilt)?.[1]
    if (name)
      out = out.replace(/^(LOCUS +)(\S+)( *)/m, (_m, before: string, token: string, gap: string) => {
        const width = token.length + gap.length
        return `${before}${name}${gap ? ' '.repeat(Math.max(1, width - name.length)) : ''}`
      })
  }
  if (opened.description !== now.description) {
    const definition = new RegExp(`^DEFINITION${HEAD_LINE}(?:[ \\t]${HEAD_LINE})*`, 'm')
    const block = definition.exec(rebuilt)?.[0] ?? ''
    if (definition.test(out)) out = out.replace(definition, () => block)
    else out = out.replace(new RegExp(`^LOCUS${HEAD_LINE}`, 'm'), (locus) => locus + block)
  }
  return out
}

/** Maps a 0-based position of the source's bases to where that base stands now; null for a base the edit replaced or removed. */
export type MovedPosition = (at: number) => number | null

/**
 * Where every base of `before` stands in `after`, for the ONE base edit between them (`diffSequence`): in front of the edit a base keeps its
 * place, behind it the base moves by the length the edit added or removed. A base inside the edited stretch keeps its place where the edit
 * kept the length (bases typed over), and has no place where it did not. Undefined when the sequences are the same.
 */
export function movedPositionsOf(before: string, after: string): MovedPosition | undefined {
  const edit = diffSequence(before, after)
  if (!edit) return undefined
  const from = edit.start - 1
  const behind = from + edit.deleted
  const shift = edit.inserted.length - edit.deleted
  return (at) => (at < from ? at : at >= behind ? at + shift : shift === 0 ? at : null)
}

/**
 * A remembered location string moved the way its annotation was pushed along by a base edit: every number is a 1-based position of the
 * source. Undefined when one of them lies in the edited stretch, or when the string names another record (`J00194.1:100..202`), whose
 * numbers are positions of THAT record.
 */
export function movedLocation(location: string, moved: MovedPosition): string | undefined {
  if (location.includes(':')) return undefined
  let lost = false
  const out = location.replace(/\d+/g, (n) => {
    const now = moved(Number(n) - 1)
    if (now === null) lost = true
    return String((now ?? 0) + 1)
  })
  return lost ? undefined : out
}

/** Which annotation of the source a current one is, and whether it still covers the bases it covered. */
export interface SourceSlot {
  /** The key the source annotation had (the key it has now, unless a base edit pushed it along). */
  key: string
  /** Its index among the source's annotations of that key, in file order. */
  slot: number
  /** Start, end and the spans of a join are what they were at open time, or what the base edit moved them to (the strand may differ). */
  sameSpan: boolean
  /** The annotation lies on the other strand than at open time. */
  flipped: boolean
  /** A base edit in front of it pushed the annotation along: its remembered location must be moved with it (`movedLocation`). */
  moved: boolean
}

/** A source annotation as it would stand now: the key and fingerprint it has after the base edit moved it, and which source slot it is. */
interface SourceAnnotationNow {
  print: string
  key: string
  slot: number
  moved: boolean
}

/**
 * The source's annotations by the key they have NOW. Without a base edit that is the source's own key; with one, start, end and the spans
 * of a join are moved as the edit moved their bases (whole-app review level C, c1-10: a feature pushed along by an edit in front of it had
 * a new key, was taken for a new annotation and lost its `<`, `>`, order() or a^b, while the features in front of the edit kept theirs). A
 * source annotation with a coordinate inside the edited stretch has no place now and is left out.
 */
function sourceAnnotationsNow(sourceFingerprints: SourceFingerprints, moved: MovedPosition | undefined): Map<string, SourceAnnotationNow[]> {
  const out = new Map<string, SourceAnnotationNow[]>()
  for (const [key, prints] of Object.entries(sourceFingerprints)) {
    if (key === RECORD_KEY) continue
    prints.forEach((print, slot) => {
      let nowKey = key
      let nowPrint = print
      let shifted = false
      if (moved) {
        const was = JSON.parse(print) as { start?: number; end?: number; locations?: number[][] | null }
        const at = (n: number | undefined) => (typeof n === 'number' ? moved(n) : null)
        const start = at(was.start)
        const end = at(was.end)
        const locations = was.locations ? was.locations.map(([s, e]) => [at(s), at(e)]) : null
        if (start === null || end === null || locations?.some(([s, e]) => s === null || e === null)) return
        // Pushed along, not stretched: every span moved as a whole. An edit inside a span (or between the two bases of a^b) changed what
        // the annotation covers, and its remembered string no longer describes it.
        const whole = (s: number, e: number, s0: number, e0: number) => s - s0 === e - e0
        if (locations ? locations.some(([s, e], i) => !whole(s!, e!, was.locations![i][0], was.locations![i][1])) : !whole(start, end, was.start!, was.end!)) return
        shifted = start !== was.start || end !== was.end
        if (shifted) {
          const [type, , , pragma] = key.split('\t')
          nowKey = locationKeyOf(type, start + 1, end + 1, pragma ?? '')
          nowPrint = JSON.stringify({ ...was, start, end, locations })
        }
      }
      const list = out.get(nowKey)
      const entry = { print: nowPrint, key, slot, moved: shifted }
      if (list) list.push(entry)
      else out.set(nowKey, [entry])
    })
  }
  return out
}

/**
 * For each current annotation of a key the source also has: WHICH of the source's annotations of
 * that key it is.
 *
 * Whole-app review 22.11.2026. "The n-th of its key now is the n-th of its key then" holds only
 * while nothing of that key was removed, and says nothing at all for a text that holds one feature
 * lifted out of the document. So an annotation that still has the fingerprint it had at open time
 * IS that source annotation; the changed ones then take the remaining places in order. An
 * annotation beyond what the source had of its key (a new one) has no slot.
 *
 * Without fingerprints (a document built by hand with remembered locations only) the order is all
 * there is, and the key alone guards the span.
 *
 * `moved` (the bases changed since open time): the source's annotations are compared where the base
 * edit put them (`sourceAnnotationsNow`), so an annotation pushed along by an edit in front of it is
 * still the source annotation it was.
 */
export function sourceSlotsOf(current: AnnotationBuckets, sourceFingerprints: SourceFingerprints | undefined, moved?: MovedPosition): Map<object, SourceSlot> {
  const byKey = new Map<string, FeatureLike[]>()
  for (const { feature, key } of annotationsOf(current)) {
    if (!key) continue
    const list = byKey.get(key)
    if (list) list.push(feature)
    else byKey.set(key, [feature])
  }
  const out = new Map<object, SourceSlot>()
  const sources = sourceFingerprints ? sourceAnnotationsNow(sourceFingerprints, moved) : undefined
  for (const [key, nows] of byKey) {
    if (!sources) {
      nows.forEach((f, slot) => out.set(f, { key, slot, sameSpan: true, flipped: false, moved: false }))
      continue
    }
    const olds = sources.get(key) ?? []
    const free = olds.map(() => true)
    const changed: FeatureLike[] = []
    for (const f of nows) {
      const print = fingerprint(f)
      const at = olds.findIndex((old, i) => free[i] && old.print === print)
      if (at < 0) {
        changed.push(f)
        continue
      }
      free[at] = false
      out.set(f, { key: olds[at].key, slot: olds[at].slot, sameSpan: true, flipped: false, moved: olds[at].moved })
    }
    let next = 0
    for (const f of changed) {
      while (next < olds.length && !free[next]) next++
      if (next >= olds.length) break
      // Start and end are in the key; what the key cannot see is compared with the annotation as it was.
      const old = olds[next++]
      const was = JSON.parse(old.print) as { strand?: number; locations?: number[][] | null }
      const sameSpan = JSON.stringify(was.locations ?? null) === JSON.stringify(innerSpans(f))
      out.set(f, { key: old.key, slot: old.slot, sameSpan, flipped: (was.strand === -1) !== (f.strand === -1), moved: old.moved })
    }
  }
  return out
}

export interface PreserveInput {
  /** The text the document was opened from. */
  source: string
  /** The document as it is now. */
  current: AnnotationBuckets & { sequence?: string; circular?: boolean }
  /** Fingerprints of the source's features, taken at open time (`fingerprintsOf`). */
  sourceFingerprints: SourceFingerprints
  /**
   * How the current document would be serialised if we had to rebuild it. With `only`, the document
   * holding ONLY those annotations (the same objects as in `current`, in their buckets):
   * that is how one feature's block is lifted out without mistaking it for another's (see below).
   */
  reserialise: (only?: ReadonlySet<object>) => string
}

export interface PreserveResult {
  text: string
  /** How many feature blocks were taken verbatim, and how many had to be rewritten. */
  verbatimBlocks: number
  rewrittenBlocks: number
  /** Why the whole file had to be rebuilt, when it did. */
  fellBack: string | null
}

/**
 * Save `current` while keeping every byte of `source` that the user did not change.
 *
 * The result is byte-identical to `source` when nothing changed at all — which is the acceptance
 * criterion for the SnapGene round trip, stated by the user as "open it, save it, and SnapGene must
 * still see the same file".
 */
export function saveKeepingSource(input: PreserveInput): PreserveResult {
  const { source, current, sourceFingerprints, reserialise } = input
  const ending = lineEndingOf(source)
  const fallback = (why: string): PreserveResult => ({
    text: toLineEnding(reserialise(), ending),
    verbatimBlocks: 0,
    rewrittenBlocks: 0,
    fellBack: why,
  })

  const parts = splitGenbank(source)
  if (!parts) return fallback('the source is not a GenBank file with FEATURES and ORIGIN')

  // The sequence itself decides whether the head and tail can stand. A changed sequence changes the
  // LOCUS length, the ORIGIN block and every coordinate — nothing about the old text still holds.
  // Read from the source's own ORIGIN rather than from a remembered copy: exact, and one fewer
  // thing that can go stale.
  const sourceSeq = sequenceOfOrigin(parts.tail)
  const currentSeq = (current.sequence as string) || ''
  if (sourceSeq !== currentSeq) return fallback('the sequence changed')

  const nowAll = annotationsOf(current)
  if (nowAll.some((a) => !a.key)) return fallback('a feature has no usable coordinates')

  // A key may occur more than once (two features of the same type over the same span). Which block
  // of the key is whose is decided by `sourceSlotsOf`, so a duplicate cannot silently take another's
  // block, also where one of them was removed.
  const nowAtSlot = new Map<string, FeatureLike>()
  for (const [feature, s] of sourceSlotsOf(current, sourceFingerprints)) nowAtSlot.set(`${s.key}${LF}${s.slot}`, feature as FeatureLike)

  // An EDITED or ADDED feature still gets a correct block: the writer stays the single authority on
  // what a block looks like, and this module decides only WHICH blocks have to come from it. The
  // features that need one are collected first (`pending`) and resolved after the walk, so an
  // unchanged document never pays for a serialisation it does not use.
  //
  // WHICH BLOCK IS WHOSE (correctness review 11.11.2026). The block used to be lifted out of ONE
  // serialisation of the whole document "by key, the next one not taken yet". A key is type +
  // location, and two annotations can share it: since 09.10.2026 every oligo NAME is its own primer
  // annotation, also where two bind the same site. The first annotation of the key was written from
  // the source, took no rebuilt block, and the NEW annotation was then handed the first rebuilt
  // block of that key: the existing one's. The save wrote the existing primer twice and the new one
  // not at all. Measured on the corpus after "Annotate primers" with the lab lists: 41 primers in
  // 18 files (pDC128: oJF1421 saved as a second oJF1402). The same happened to an EDITED annotation
  // behind an unchanged one of the same key. Now the writer is asked for a document that holds only
  // the features needing a block, at most ONE per key per round, so a key names exactly one block.
  const pending: { slot: number; feature: FeatureLike; key: string }[] = []

  // Walk the SOURCE, not the document. The file interleaves features and primers by position while
  // the document keeps them in two buckets, so emitting in document order reorders the whole table
  // even when every single block is byte-identical.
  const blocksSeen = new Map<string, number>()
  const placed = new Set<object>()
  const out: string[] = []
  let verbatim = 0
  let rewritten = 0

  for (const block of collectSourceBlocks(parts.body)) {
    const key = block.key
    const i = blocksSeen.get(key) || 0
    blocksSeen.set(key, i + 1)
    const now = nowAtSlot.get(`${key}${LF}${i}`)
    if (!now) continue // the feature this block described is gone
    placed.add(now)
    if (fingerprint(now) === sourceFingerprints[key]?.[i]) {
      out.push(block.text) // exact bytes, endings included
      verbatim++
      continue
    }
    pending.push({ slot: out.length, feature: now, key })
    out.push('')
    rewritten++
  }

  // Features the source had no block for at all — newly added ones. They go after the table; there
  // is no position in a file that never mentioned them, and inventing one would reorder the rest.
  for (const { feature, key } of nowAll) {
    if (placed.has(feature)) continue
    pending.push({ slot: out.length, feature, key: key! })
    out.push('')
    rewritten++
  }

  // Resolve the pending blocks: round r serialises the r-th pending feature of every key.
  const rounds: (typeof pending)[] = []
  const seenOfKey = new Map<string, number>()
  for (const p of pending) {
    const r = seenOfKey.get(p.key) || 0
    seenOfKey.set(p.key, r + 1)
    ;(rounds[r] ??= []).push(p)
  }
  for (const round of rounds) {
    const rebuilt = splitGenbank(reserialise(new Set<object>(round.map((p) => p.feature))))
    const blocks = new Map<string, string[]>()
    if (rebuilt) {
      for (const b of collectSourceBlocks(rebuilt.body)) {
        const list = blocks.get(b.key) || []
        list.push(b.text)
        blocks.set(b.key, list)
      }
    }
    for (const p of round) {
      const list = blocks.get(p.key)
      // exactly one: none means the writer dropped the feature, two that it did not serialise the subset it was asked for
      if (!list || list.length !== 1) return fallback('a changed or added feature has no block of its own in the re-serialised text')
      // ONE line ending after the block: the block carries its own, and adding a second put an EMPTY LINE into the feature table after every rewritten block
      out[p.slot] = toLineEnding(list[0], ending).replace(/(?:\r\n|\r|\n)+$/, '') + ending
    }
  }

  const body = out.join('')
  return {
    // the writer is asked for the head (a document without annotations) only where the name or the description changed
    text: headWithRecord(headWithTopology(parts.head, current.circular), recordAtOpen(sourceFingerprints), recordFieldsOf(current), () => reserialise(new Set<object>()), ending) + body + parts.mid + parts.tail,
    verbatimBlocks: verbatim,
    rewrittenBlocks: rewritten,
    fellBack: null,
  }
}
