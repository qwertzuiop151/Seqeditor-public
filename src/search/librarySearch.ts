// issue #46 — Library search: search the CONTENT of every sequence file in the chosen folders, not just
// their names (that's Quick-open's job). Three dimensions, chosen with the user 2026-07-23:
//   1. FEATURES   — "which plasmid had that terminator?" (name + type + qualifier values)
//   2. SEQUENCE   — a DNA motif / oligo, both strands (revcomp), IUPAC ambiguity, origin-spanning
//   3. PROTEIN    — a peptide motif in the 6-frame translation, so a His-tag is found regardless
//                   of the codons used (a DNA search would miss it)
// Plus an optional LENGTH filter that narrows any of them.
//
// DATA MODEL DECISION (user, explicit): the record is modelled on what GENBANK/GBK offers — the
// full qualifier set, definition/accession/date/organism, comments. The `.sbd` reader is NOT the
// ceiling: it currently fills a subset and will be extended to parity later, so a field is never
// dropped here just because `.sbd` can't supply it yet. Missing values stay undefined and are
// reported honestly rather than silently narrowing the feature.
//
// Everything in this file is PURE and unit-tested; the folder walking / file reading glue lives in
// io/quickOpen.ts and the UI in LibrarySearchView.tsx.
import { translate } from '../tools/codon/geneticCode'
import { revComp } from '../util/dna'
import { joinedSegmentsOf } from '../util/featureSpans'
import { IUPAC_BASES } from '../util/iupac'

// --- record model (GenBank-grade) ---

export interface SearchFeature {
  name: string
  type: string
  /** 0-based inclusive, OVE convention. `end < start` ⇒ the feature spans the origin. */
  start: number
  end: number
  /** A joined feature (the exons of a CDS, `join(...)`): its segments as the file lists them, 0-based inclusive; `start` and `end` run from the first base of the first to the last base of the last. Absent for an ordinary range. Kept so that a product built from the plasmid (Golden Gate) carries the exons and not the stretch with its introns. */
  locations?: { start: number; end: number }[]
  strand: 1 | -1
  /** ALL qualifiers, generically (key → values). GenBank puts label/gene/product/note here. */
  qualifiers: Record<string, string[]>
  /** `BOTH` or `NONE`: how the parser keeps a /direction that is not LEFT or RIGHT (an arrow with two heads or none). Kept so that a copy of the feature draws the same. */
  arrowheadType?: string
}

export interface SearchRecord {
  /** Identity within the picked folders — how the UI re-opens the hit. */
  folderIdx: number
  folderName: string
  rel: string
  /** Just the filename, for display. */
  displayName: string
  // --- GenBank-grade metadata (undefined where the file format doesn't carry it) ---
  name?: string
  definition?: string
  description?: string
  accession?: string
  version?: string
  date?: string
  organism?: string
  comments: string[]
  circular: boolean
  length: number
  sequence: string
  features: SearchFeature[]
}

/**
 * The key of a file of the picked folders: the NUMBER of its folder in the folder set and its path inside that folder ("2:parts/pGGA000.gb"). The one place that
 * spells it: the key of a result or list row, the set of plasmids that carry a name, the id the Golden Gate window gives a plasmid (`recordId`) and the fallback identity
 * the library search hands on for a hit that has no path (io/openIdentity.ts) are all made with it. It names the folder by its number, so it means the same file only
 * while the folder set is the one it was made from.
 */
export const idOfFile = (folderIdx: number, rel: string): string => `${folderIdx}:${rel}`

/** The folder number and the path an id was made of (the first colon ends the number, a path may hold more), or null for a string that is no id. */
export function fileOfId(id: string): { folderIdx: number; rel: string } | null {
  const at = id.indexOf(':')
  const folderIdx = at > 0 && /^\d+$/.test(id.slice(0, at)) ? Number(id.slice(0, at)) : NaN
  return Number.isInteger(folderIdx) ? { folderIdx, rel: id.slice(at + 1) } : null
}

export type SearchMode = 'feature' | 'sequence' | 'protein'

export interface SearchQuery {
  mode: SearchMode
  /** What to look for. Interpretation depends on mode. */
  text: string
  /** FEATURE mode only: restrict to this feature type (case-insensitive, '' = any). */
  featureType?: string
  /** Optional length filter (bp), applied in every mode. */
  minLength?: number
  maxLength?: number
}

/** One hit inside one file. */
export interface SearchHit {
  /** 1-based inclusive position in the file's sequence (protein hits: the DNA position). */
  start: number
  end: number
  /** true = plus strand / forward frame. */
  forward: boolean
  /** Human-readable label of what matched. */
  label: string
  /** Extra context: feature type, reading frame, matched text … */
  detail?: string
  /** Feature hits only: how well the hit answers the query (`featureHitRank`, lower = better); the list puts the best first. */
  rank?: number
}

export interface FileHits {
  record: SearchRecord
  hits: SearchHit[]
}

// --- sequence utilities (IUPAC-aware) ---

// This file's IUPAC table WAS the only complete one in the codebase; it now lives in
// src/util/iupac.ts and every reverse complement in the app comes from src/util/dna.ts.
// Imported (used below) AND re-exported, so existing importers of `librarySearch.revComp` keep
// working while there is only one implementation.
export { revComp }

/**
 * Turn pasted text into a searchable sequence: drop FASTA header/comment lines, then whitespace and
 * the position numbers a GenBank ORIGIN block carries.
 *
 * NOT the cause of issue #58, despite what this comment claimed on 2026-07-27. The FASTA-header
 * case is real and worth handling, but it was found by probing, not reported — the user pastes
 * PLAIN TEXT, and said so. Writing it up as the reported bug was an invention, and it would have closed a
 * ticket whose actual fault is still unknown. #58 stays open. What IS measured: against pDC128,
 * exact plain substrings of 10, 25, 100, 500, 1500, 3000 and 4400 bp all match, as do a pasted
 * GenBank ORIGIN block and an origin-spanning query — so plain long text is not failing HERE, and
 * the fault lies somewhere this module cannot see.
 *
 * A `>` or `;` at the start of a line is a FASTA header or comment BY DEFINITION, so removing it is
 * not a guess. Everything else is left in place on purpose: silently deleting characters we do not
 * recognise is how a degenerate base once vanished from a query and the remainder was reported as a
 * full match. Anything unusable survives to here so isNucleotideQuery can NAME it.
 */
export function cleanSequenceInput(s: string): string {
  return s
    .replace(/^[>;].*$/gm, '')
    .replace(/[\s\d]/g, '')
    .toUpperCase()
}

/** True when every character is a usable IUPAC nucleotide code. */
export function isNucleotideQuery(s: string): boolean {
  const q = cleanSequenceInput(s)
  return q.length > 0 && [...q].every((c) => c in IUPAC_BASES)
}

/**
 * The distinct characters in a sequence query that are no nucleotide code at all, in the order they
 * appear. Empty when the query is usable. Used to say WHICH character is the problem — a warning
 * that echoes a 600-base paste back at the user names nothing.
 */
export function nonNucleotideChars(s: string): string[] {
  const seen = new Set<string>()
  for (const c of cleanSequenceInput(s)) if (!(c in IUPAC_BASES)) seen.add(c)
  return [...seen]
}

/**
 * Per query code, every letter of a sequence it covers: the concrete bases it stands for AND the codes of the subject whose bases are
 * all among them (N covers every letter, R covers A, G and R; A covers only A). The class used to hold the concrete bases only, so the
 * literal N of a file (a Designer skeleton, an .ab1 call) never matched an N of the query, and a verbatim substring was reported as no
 * match (whole-app review, packet 3). A concrete query base still does not match an ambiguity code of the file.
 */
const COVERED: Record<string, string> = Object.fromEntries(
  Object.entries(IUPAC_BASES).map(([code, bases]) => [code, Object.keys(IUPAC_BASES).filter((other) => [...IUPAC_BASES[other]].every((b) => bases.includes(b))).join('')]),
)

/** Build a regex character class per IUPAC code, so an ambiguous query matches the bases and codes it covers. */
function iupacPattern(query: string): RegExp {
  const body = [...query]
    .map((c) => {
      const set = COVERED[c]
      if (!set) return c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      return set.length === 1 ? set : `[${set}]`
    })
    .join('')
  return new RegExp(body, 'g')
}

/**
 * All match start indices (0-based) of `query` in `text`, INCLUDING overlapping ones, up to `cap`.
 * (Overlapping matters: a repeat should report every occurrence, cf. the oligo-dT decision.)
 * The cap stops collection EARLY so a low-information query — e.g. a single base, which matches ~¼
 * of every plasmid — can't build a multi-hundred-thousand array and freeze the UI.
 */
function findAll(text: string, pattern: RegExp, cap = Infinity): number[] {
  const out: number[] = []
  const re = new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : pattern.flags + 'g')
  let m: RegExpExecArray | null
  while (out.length < cap && (m = re.exec(text))) {
    out.push(m.index)
    re.lastIndex = m.index + 1 // overlapping
  }
  return out
}

// --- the three searches ---

/**
 * A length bound (bp) as typed into the field: digits, also grouped in threes by a comma, a dot, an apostrophe or a space ('5,000', as
 * the app itself shows lengths, or '5.000'). undefined for an empty field, NaN for anything else. `Number('5,000')` is NaN, which no
 * record fails, so the bound was ignored; `Number('5.000')` is 5 (whole-app review, packet 3). A length in bp has no fraction, so a
 * dot followed by three digits is a group separator, never a decimal point.
 */
export function parseLengthBound(text: string): number | undefined {
  const t = text.trim()
  if (!t) return undefined
  if (/^\d+$/.test(t) || /^\d{1,3}(?:([,.' ])\d{3})(?:\1\d{3})*$/.test(t)) return Number(t.replace(/[,.' ]/g, ''))
  return NaN
}

/** Class, tooltip and ARIA state of a Length (bp) field: marked when its text is not a number of base pairs (the bound is then not applied). */
export function lengthFieldProps(text: string): { className: string; title?: string; 'aria-invalid'?: true } {
  return Number.isNaN(parseLengthBound(text))
    ? { className: 'bp3-input bp3-small bp3-intent-danger', title: 'Not a number of base pairs.', 'aria-invalid': true }
    : { className: 'bp3-input bp3-small' }
}

/**
 * The feature type the query filters by: the chosen one while the index holds it, otherwise none. A type that left the index (its
 * folder was removed) made the select show 'all types' while the query kept filtering by the old type and found nothing (whole-app
 * review, packet 3); what is shown and what is applied are now the same.
 */
export function effectiveFeatureType(chosen: string, typesInIndex: readonly string[]): string {
  return chosen && typesInIndex.includes(chosen) ? chosen : ''
}

function matchesLength(rec: SearchRecord, q: SearchQuery): boolean {
  if (q.minLength != null && rec.length < q.minLength) return false
  if (q.maxLength != null && rec.length > q.maxLength) return false
  return true
}

/** Every searchable text of a feature: its name plus all qualifier values (label/gene/product/note…). */
export function featureHaystack(f: SearchFeature): string[] {
  const out = [f.name]
  for (const [key, values] of Object.entries(f.qualifiers)) {
    // A feature query reads what DESCRIBES a feature, never a sequence: bases and residues have their own modes (Sequence / oligo, Protein motif).
    // /translation met every CDS whose protein holds G-F-P for "gfp" (28.11.2026: 567 rows buried the real GFP); /primer and even /label carry
    // primer bases in the lab's files (28 and 2 files). So the key /translation and every value that IS a sequence stay out, in whatever field.
    if (SEQUENCE_QUALIFIERS.has(key.toLowerCase())) continue
    out.push(...values.filter((v) => !isSequenceValue(v)))
  }
  return out.filter(Boolean)
}

/** Qualifiers whose value is a sequence, never searched as text. */
const SEQUENCE_QUALIFIERS = new Set(['translation'])

/** A qualifier value that is a sequence and no description: at least 15 bases (A C G T U N), or at least 30 capital letters, without spaces. */
export function isSequenceValue(value: string): boolean {
  const v = String(value ?? '').trim()
  return /^[ACGTUNacgtun]{15,}$/.test(v) || /^[A-Z*]{30,}$/.test(v)
}

/**
 * How well a feature hit answers a name query, lower = better: 0 the name IS the query, 1 a word of the name starts with it,
 * 2 the name contains it, 3 only another field (note, gene, product …) matched. The result list puts the best first.
 */
export function featureHitRank(name: string, needle: string): number {
  const n = (name || '').toLowerCase()
  const q = needle.trim().toLowerCase()
  if (!q) return 0
  if (n === q) return 0
  const words = q.split(/\s+/).filter(Boolean)
  if (words.every((w) => new RegExp(`(^|[^a-z0-9])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(n))) return 1
  if (words.every((w) => n.includes(w))) return 2
  return 3
}

/**
 * issue #60 — smarter (not 1:1) feature matching. A SINGLE-word query is a plain substring, as before.
 * A MULTI-word query matches when EVERY word appears somewhere across the feature's fields (name +
 * qualifiers), in any order — so "At cox t1 element" finds a feature however the pieces are split
 * across its label/gene/note. Returns the field to DISPLAY (the one covering the most words), or
 * undefined for no match. Exported for direct unit testing.
 */
/**
 * The part of a long field that holds the match, so the row SHOWS why it is a hit. A search for
 * "NOS" listed NES first, and the reason — "…Rubiano Castellanos" at the end of its note — was cut off
 * in the cell (newcomer audit 2026-10-10). Short fields are returned whole; a long one is cut to the
 * first matching term with some context either side.
 */
export function snippetAround(text: string, needle: string, radius = 28): string {
  if (text.length <= radius * 2 + 10) return text
  const lower = text.toLowerCase()
  const term = needle.trim().toLowerCase().split(/\s+/).find((t) => t && lower.includes(t))
  if (!term) return text
  const at = lower.indexOf(term)
  const from = Math.max(0, at - radius)
  const to = Math.min(text.length, at + term.length + radius)
  return (from > 0 ? '…' : '') + text.slice(from, to) + (to < text.length ? '…' : '')
}

export function matchFeatureField(hay: string[], needle: string): string | undefined {
  const n = needle.trim().toLowerCase()
  if (!n || hay.length === 0) return undefined
  const tokens = n.split(/\s+/).filter(Boolean)
  if (tokens.length <= 1) return hay.find((h) => h.toLowerCase().includes(n))
  const joined = hay.map((h) => h.toLowerCase()).join('\n') // \n so a token can't span two fields
  if (!tokens.every((t) => joined.includes(t))) return undefined
  let best = hay[0]
  let bestCount = -1
  for (const h of hay) {
    const l = h.toLowerCase()
    const c = tokens.filter((t) => l.includes(t)).length
    if (c > bestCount) {
      bestCount = c
      best = h
    }
  }
  return best
}

/**
 * The terms of a feature query. A "+" separates features that must all be present in ONE construct: "GFP + NOS terminator" finds the constructs
 * that have a feature matching "GFP" and a feature matching "NOS terminator" (the same one or two different ones). Words without a "+" between
 * them still mean one feature that has all of them. Empty terms (a trailing "+" while typing) are ignored. The one place where a query is split on
 * "+": the search field of the Golden Gate window (`fragmentMatcher`) reads its terms from here too.
 */
export function featureTerms(text: string): string[] {
  return text.split('+').map((t) => t.trim()).filter(Boolean)
}

/** Does this query ask for several features at once (a "+" with a term on each side)? */
export const isCombinedFeatureQuery = (text: string): boolean => featureTerms(text).length > 1

/** The example of such a query that the search fields show (the library search and the Golden Gate window split theirs with `featureTerms` alike). */
export const COMBINED_FEATURE_EXAMPLE = 'GFP + NOS terminator'

function featureHit(f: SearchFeature, where: string, needle: string): SearchHit {
  return {
    start: f.start + 1,
    end: f.end + 1,
    forward: f.strand === 1,
    label: f.name || where,
    detail: f.type + (where.toLowerCase() !== (f.name || '').toLowerCase() ? ` · ${snippetAround(where, needle)}` : ''),
    rank: featureHitRank(f.name, needle),
  }
}

function searchFeatures(rec: SearchRecord, q: SearchQuery, limit: number): SearchHit[] {
  const wantType = (q.featureType ?? '').trim().toLowerCase()
  const terms = featureTerms(q.text)
  if (q.text.includes('+') && terms.length === 0) return []
  const hits: SearchHit[] = []
  if (terms.length > 1) {
    // every term needs a feature of its own kind in this construct; the hits are all the features that met a term, in map order
    const perTerm = terms.map((term) => {
      const needle = term.toLowerCase()
      const found: { f: SearchFeature; where: string; needle: string }[] = []
      for (const f of rec.features) {
        if (wantType && f.type.toLowerCase() !== wantType) continue
        const where = matchFeatureField(featureHaystack(f), needle)
        if (where) found.push({ f, where, needle })
      }
      return found
    })
    if (perTerm.some((found) => found.length === 0)) return []
    const seen = new Set<SearchFeature>()
    for (const found of perTerm) {
      for (const m of found) {
        if (seen.has(m.f)) continue
        seen.add(m.f)
        hits.push(featureHit(m.f, m.where, m.needle))
      }
    }
    hits.sort((a, b) => a.start - b.start || a.end - b.end)
    return hits.slice(0, limit)
  }
  const needle = (terms[0] ?? '').toLowerCase()
  for (const f of rec.features) {
    if (hits.length >= limit) break
    if (wantType && f.type.toLowerCase() !== wantType) continue
    // An empty text with a type filter set means "list everything of that type" — a legitimate
    // browse ("show me every terminator I have"), so it is NOT treated as an empty query.
    if (needle) {
      const where = matchFeatureField(featureHaystack(f), needle)
      if (!where) continue
      hits.push(featureHit(f, where, needle))
    } else {
      hits.push({ start: f.start + 1, end: f.end + 1, forward: f.strand === 1, label: f.name, detail: f.type })
    }
  }
  return hits
}

function searchSequence(rec: SearchRecord, q: SearchQuery, limit: number): SearchHit[] {
  const query = cleanSequenceInput(q.text)
  if (!query) return []
  const seq = upperSeq(rec)
  if (!seq || query.length > seq.length) return []
  // A circular molecule is searched across the origin by appending the first (len-1) bases.
  const extra = rec.circular ? query.length - 1 : 0
  const text = seq + seq.slice(0, extra)
  const hits: SearchHit[] = []
  const push = (idx: number, forward: boolean) => {
    const start = (idx % seq.length) + 1
    const end = ((idx + query.length - 1) % seq.length) + 1
    // The label is the ACTUAL matched bases from this file, not the query echoed back: with an
    // ambiguous query (N/R/Y…) every hit differs, and a list repeating the input carries no
    // information. On the minus strand we show the found stretch as read 5'→3'
    // on that strand, i.e. the reverse complement of the plus-strand bases.
    const matched = text.slice(idx, idx + query.length)
    hits.push({ start, end, forward, label: forward ? matched : revComp(matched), detail: forward ? 'forward strand' : 'reverse strand' })
  }
  // `cap` bounds collection so this record can't alone exhaust a huge match count (see findAll).
  for (const i of findAll(text, iupacPattern(query), limit)) push(i, true)
  const rc = revComp(query)
  // A palindromic site would otherwise be reported twice for the same position.
  if (rc !== query) for (const i of findAll(text, iupacPattern(rc), limit - hits.length)) push(i, false)
  return hits.sort((a, b) => a.start - b.start)
}

/** Which annotated feature (if any) contains a DNA position — gives a protein hit its context. */
function featureAt(rec: SearchRecord, pos0: number): SearchFeature | undefined {
  return rec.features.find((f) => (f.end >= f.start ? pos0 >= f.start && pos0 <= f.end : pos0 >= f.start || pos0 <= f.end))
}

// The search runs LIVE on every keystroke, so the per-record work that does NOT depend on the
// query is computed once and cached: the upper-cased sequence and the six translated frames.
// Without this, a protein search would re-translate the whole library on every character typed
// (6 frames × every file), which is exactly the lag that makes live search feel broken.
// A WeakMap keeps the cache out of the record itself — records stay plain, comparable data.
const upperCache = new WeakMap<SearchRecord, string>()
const frameCache = new WeakMap<SearchRecord, { frame: number; forward: boolean; protein: string }[]>()

function upperSeq(rec: SearchRecord): string {
  let s = upperCache.get(rec)
  if (s === undefined) {
    s = rec.sequence.toUpperCase()
    upperCache.set(rec, s)
  }
  return s
}

/**
 * The six reading frames, translated once per record. A CIRCULAR molecule is translated twice
 * around (whole-app review 22.11.2026): read to the end of the string only, a motif whose codons
 * span position 1 was in no frame, and every .gb and .fasta file opens circular. The second lap is
 * there to be read INTO, never to start a hit in (see searchProtein).
 */
function frames(rec: SearchRecord): { frame: number; forward: boolean; protein: string }[] {
  let f = frameCache.get(rec)
  if (!f) {
    const seq = upperSeq(rec)
    const rc = revComp(seq)
    const laps = (s: string) => (rec.circular ? s + s : s)
    f = []
    for (let frame = 0; frame < 3; frame++) {
      f.push({ frame, forward: true, protein: translate(laps(seq).slice(frame)) })
      f.push({ frame, forward: false, protein: translate(laps(rc).slice(frame)) })
    }
    frameCache.set(rec, f)
  }
  return f
}

/**
 * Translate the six frames of `records` ahead of the first protein query, a slice at a time so the
 * window stays responsive. Measured 2026-09-27 (`dev/search/protein-search-keystroke-cost.mjs`,
 * 400 x 8 kb): with a warm cache a keystroke costs 1-4 ms; cold, the first one or two cost
 * 240-320 ms (the full translation is ~480 ms, and the hit limit stops a short query early, leaving
 * the cache half-filled for the next). Warmed here in slices of ~30 ms, off the typing path.
 * (The 2026-07-25 audit's 639 ms/keystroke was this cold cost — the cache itself existed.)
 * Returns a cancel function; records already cached are skipped, so calling it again is cheap.
 */
export function warmProteinFrames(records: readonly SearchRecord[], sliceSize = 25): () => void {
  let i = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  const step = () => {
    const end = Math.min(records.length, i + sliceSize)
    for (; i < end; i++) frames(records[i])
    if (i < records.length) timer = setTimeout(step, 0)
  }
  timer = setTimeout(step, 0)
  return () => clearTimeout(timer)
}

/**
 * PROTEIN mode — search the peptide motif in all SIX reading frames of the whole molecule, so a
 * tag is found even in a region nobody annotated, and independent of the codons chosen. `X` in the
 * query is a wildcard (any residue), `*` matches a stop.
 */
function searchProtein(rec: SearchRecord, q: SearchQuery, limit: number): SearchHit[] {
  const motif = q.text.replace(/\s/g, '').toUpperCase()
  if (!motif) return []
  const seq = upperSeq(rec)
  if (!seq) return []
  const len = seq.length
  // A motif longer than a circular molecule would lap itself.
  if (rec.circular && motif.length * 3 > len) return []
  // Every character that is no wildcard is searched as itself (whole-app review 22.11.2026): `MK(`
  // went into the RegExp as typed and threw during render, which took the window down, and `M?`
  // matched the empty string at every residue.
  const pattern = new RegExp([...motif].map((c) => (c === 'X' ? '[A-Z*]' : c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))).join(''), 'g')
  const hits: SearchHit[] = []
  for (const { frame, forward, protein } of frames(rec)) {
    if (hits.length >= limit) break
    // On a circular molecule a hit STARTS in the first lap and may end in the second, so the frame
    // is read as far as a motif that starts on the last codon of the first lap reaches.
    const text = rec.circular ? protein.slice(0, Math.ceil((len - frame) / 3) + motif.length - 1) : protein
    for (const aaIdx of findAll(text, pattern, limit - hits.length)) {
      // Map the peptide hit back onto DNA coordinates of the ORIGINAL (plus-strand) sequence; past
      // the end means across the origin, and the position wraps as it does in sequence mode.
      const dnaStart = frame + aaIdx * 3
      const dnaEnd = dnaStart + motif.length * 3 - 1
      const [s0, e0] = forward ? [dnaStart, dnaEnd % len] : [len - 1 - (dnaEnd % len), len - 1 - dnaStart]
      if (!rec.circular && dnaEnd >= len) continue
      const ctx = featureAt(rec, s0)
      hits.push({
        start: s0 + 1,
        end: e0 + 1,
        forward,
        // The residues actually found — with an `X` wildcard these differ per hit, so echoing
        // the motif back would hide exactly the interesting part.
        label: protein.slice(aaIdx, aaIdx + motif.length),
        detail: `Frame ${forward ? '+' : '−'}${frame + 1}${ctx ? ` · in ${ctx.name || ctx.type}` : ''}`,
      })
    }
  }
  return hits.sort((a, b) => a.start - b.start)
}

/** Shortest query that actually runs, per mode. A 1–2 base "query" matches a huge fraction of every
 *  plasmid (a single base ≈ ¼ of the genome) — meaningless AND a performance trap, so sequence and
 *  protein searches wait for enough characters to be selective. Feature search is cheap (over
 *  annotations, not sequence positions), so it runs from the first character. */
export const MIN_QUERY_LEN: Record<SearchMode, number> = { feature: 1, sequence: 3, protein: 2 }

/** The effective length of a query for its mode (whitespace/format stripped). */
export function queryLengthOf(q: SearchQuery): number {
  return q.mode === 'sequence' ? cleanSequenceInput(q.text).length : q.text.replace(/\s/g, '').length
}

/** Is this query worth running at all? Prevents "everything matches" on an empty box AND the
 *  freeze from an ultra-short sequence/protein query (below the per-mode minimum). */
export function isRunnableQuery(q: SearchQuery): boolean {
  if (q.mode === 'feature') return q.text.trim() !== '' || (q.featureType ?? '').trim() !== ''
  return queryLengthOf(q) >= MIN_QUERY_LEN[q.mode]
}

/** Total hits collected across the whole library before we stop and tell the user to refine. Keeps
 *  the synchronous, live-on-keystroke search bounded regardless of how common the query is. */
const DEFAULT_HIT_LIMIT = 4000

/** Search ONE record, collecting at most `limit` hits. Returns null when the file doesn't match. */
export function searchRecord(rec: SearchRecord, q: SearchQuery, limit = Infinity): FileHits | null {
  if (!matchesLength(rec, q)) return null
  if (!isRunnableQuery(q)) return null
  const hits = q.mode === 'feature' ? searchFeatures(rec, q, limit) : q.mode === 'sequence' ? searchSequence(rec, q, limit) : searchProtein(rec, q, limit)
  return hits.length ? { record: rec, hits } : null
}

/** Search a whole library, most-hits-first. Stops once `limit` total hits are collected (across all
 *  files) so a common query can't build an enormous result set and block the UI; `truncated` says
 *  whether that happened. */
export function searchLibrary(records: SearchRecord[], q: SearchQuery, limit = DEFAULT_HIT_LIMIT): FileHits[] & { truncated?: boolean } {
  const out: FileHits[] = []
  let budget = limit
  let truncated = false
  for (const rec of records) {
    const r = searchRecord(rec, q, budget)
    if (r) {
      out.push(r)
      budget -= r.hits.length
    }
    // Stop as soon as the cap is reached — even on the current record — because the results are
    // then incomplete. (A query whose total is EXACTLY the cap is harmlessly flagged too.)
    if (budget <= 0) {
      truncated = true
      break
    }
  }
  const sorted = out.sort((a, b) => b.hits.length - a.hits.length || a.record.displayName.localeCompare(b.record.displayName, undefined, { sensitivity: 'base' })) as FileHits[] & { truncated?: boolean }
  sorted.truncated = truncated
  return sorted
}

/** One hit together with the file it was found in — the row unit of the result list. */
export interface FlatHit extends SearchHit {
  record: SearchRecord
}

/**
 * Flatten the per-file results into ONE list of the things actually searched for:
 * searching features yields a list of FEATURES, searching a motif a list of MOTIF HITS — the file
 * is secondary information on the row, never the grouping level.
 *
 * Ordered so identical findings cluster: by label, then by file, then by position. That answers
 * "which of my plasmids had that terminator?" by putting all its occurrences next to each other.
 */
export function flattenHits(files: FileHits[], opts: { byFile?: boolean } = {}): FlatHit[] {
  const out: FlatHit[] = []
  for (const f of files) for (const h of f.hits) out.push({ ...h, record: f.record })
  const file = (a: FlatHit, b: FlatHit) => a.record.displayName.localeCompare(b.record.displayName, undefined, { sensitivity: 'base' })
  // a query for several features of ONE construct ("GFP + NOS terminator"): the features of a construct stand together, in map order
  if (opts.byFile) return out.sort((a, b) => file(a, b) || a.start - b.start)
  // the best answers first (a feature NAMED like the query before one that only mentions it in a note), then identical findings together
  return out.sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0) || a.label.localeCompare(b.label, undefined, { sensitivity: 'base' }) || file(a, b) || a.start - b.start)
}

/** Span length (bp) a hit covers — the single most telling characteristic that distinguishes two
 *  same-named features that did NOT group. Handles an origin-spanning hit (end < start). start/end
 *  are 1-based inclusive. */
export function hitLength(hit: Pick<SearchHit, 'start' | 'end'>, seqLen: number): number {
  return hit.end >= hit.start ? hit.end - hit.start + 1 : seqLen - hit.start + 1 + hit.end
}

/** The bases a hit actually covers in its file, read 5'→3' on the hit's own strand. Handles an
 *  origin-spanning hit (end < start on a circular molecule). Used as part of the grouping key. */
export function matchedBases(hit: Pick<SearchHit, 'start' | 'end' | 'forward'>, sequence: string): string {
  if (!sequence) return ''
  const s = hit.start - 1
  const e = hit.end - 1
  // Cut first, then upper-case the cut (whole-app review 22.11.2026): the whole sequence was
  // upper-cased for every hit, which with a genome in the library was hundreds of megabytes of
  // string work per keystroke.
  const plus = (e >= s ? sequence.slice(s, e + 1) : sequence.slice(s) + sequence.slice(0, e + 1)).toUpperCase()
  return hit.forward ? plus : revComp(plus)
}

/** A group of hits that are the SAME find (same label, same detail, same underlying bases) but in
 *  different files — so "Ubiquitin 10 promoter" appears ONCE, not ten times (user 2026-07-23). */
export interface HitGroup {
  key: string
  /** The row shown collapsed: the member in the alphabetically-first file. */
  representative: FlatHit
  /** Every hit in the group (incl. the representative), sorted by file then position. */
  members: FlatHit[]
  /** How many HITS the group holds (== members.length). A file carrying the find twice counts
   *  twice — this is NOT the number of files, see `files`. */
  count: number
  /** How many distinct FILES hold the find. The pill used to print `count` as "N files", which
   *  read "7 files" in a folder of 5 (UX review 09.10.2026). */
  files: number
}

/** Grouping key: same displayed name, same detail, same actual bases ⇒ one group. Deliberately
 *  conservative — only truly identical finds merge; a same-named feature with a different sequence
 *  stays separate. */
function groupKeyOf(h: FlatHit): string {
  // NUL separator: it cannot occur in a label, a detail or a base string, so no combination of
  // parts can forge a collision. Escape, not a raw byte — a literal NUL makes the file binary to git.
  return[h.label, h.detail ?? '', matchedBases(h, h.record.sequence)].join('\u0000')
}

/**
 * Collapse a flat hit list into groups of identical finds. Members within a group are ordered by
 * file name then position; the representative is the alphabetically-first file. Groups are ordered
 * like the flat list itself (by label, then representative file) so the reading order is unchanged.
 */
export function groupHits(flat: FlatHit[], opts: { ungrouped?: boolean } = {}): HitGroup[] {
  // a combined query lists every feature of every construct on its own row: merging identical finds across constructs would cut the link between a feature and the construct that has the other one
  if (opts.ungrouped) return flat.map((h, i) => ({ key: `${i}:${groupKeyOf(h)}`, representative: h, members: [h], count: 1, files: 1 }))
  const byKey = new Map<string, FlatHit[]>()
  for (const h of flat) {
    const k = groupKeyOf(h)
    const arr = byKey.get(k)
    if (arr) arr.push(h)
    else byKey.set(k, [h])
  }
  const groups: HitGroup[] = []
  for (const [key, members] of byKey) {
    members.sort((a, b) => a.record.displayName.localeCompare(b.record.displayName, undefined, { sensitivity: 'base' }) || a.start - b.start)
    const files = new Set(members.map((m) => m.record)).size
    groups.push({ key, representative: members[0], members, count: members.length, files })
  }
  return groups.sort(
    (a, b) =>
      a.representative.label.localeCompare(b.representative.label, undefined, { sensitivity: 'base' }) ||
      a.representative.record.displayName.localeCompare(b.representative.record.displayName, undefined, { sensitivity: 'base' }),
  )
}

/** All distinct feature types across the library, for the type dropdown (sorted, deduped). */
export function collectFeatureTypes(records: SearchRecord[]): string[] {
  const set = new Set<string>()
  for (const r of records) for (const f of r.features) if (f.type) set.add(f.type)
  return [...set].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }))
}

// --- building a SearchRecord from a parsed file ---

/** The loose shape parseSequenceFile yields (bio-parsers for .gb/.gbk/.fasta, our reader for .sbd). */
interface ParsedLike {
  name?: string
  definition?: string
  description?: string
  accession?: string
  version?: string
  date?: string
  comments?: unknown
  extraLines?: unknown
  circular?: boolean
  sequence?: string
  size?: number
  features?: unknown
  primers?: unknown
}

function asArray(v: unknown): unknown[] {
  if (Array.isArray(v)) return v
  // LIVE OVE state keys features/primers by id — normalise both shapes (see editActions.ts).
  if (v && typeof v === 'object') return Object.values(v as Record<string, unknown>)
  return []
}

function toQualifiers(notes: unknown): Record<string, string[]> {
  const out: Record<string, string[]> = {}
  if (!notes || typeof notes !== 'object') return out
  for (const [k, v] of Object.entries(notes as Record<string, unknown>)) {
    const values = (Array.isArray(v) ? v : [v]).filter((x) => x != null).map((x) => String(x))
    if (values.length) out[k] = values
  }
  return out
}

function toFeature(raw: unknown, kind: 'feature' | 'primer'): SearchFeature | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const start = Number(r.start)
  const end = Number(r.end)
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null
  const strand: 1 | -1 = r.strand === -1 || r.forward === false ? -1 : 1
  const exons = joinedSegmentsOf(r.locations)
  return {
    name: String(r.name ?? ''),
    type: String(r.type ?? (kind === 'primer' ? 'primer' : 'misc_feature')),
    start,
    end,
    ...(exons.length ? { locations: exons } : {}),
    strand,
    qualifiers: toQualifiers(r.notes),
    ...(r.arrowheadType ? { arrowheadType: String(r.arrowheadType) } : {}),
  }
}

/** Pull SOURCE/ORGANISM out of GenBank's unparsed header lines (bio-parsers keeps them raw). */
function organismFrom(extraLines: unknown): string | undefined {
  const lines = (Array.isArray(extraLines) ? extraLines : []).map((l) => String(l))
  const org = lines.find((l) => /^\s*ORGANISM\s+/.test(l)) ?? lines.find((l) => /^SOURCE\s+/.test(l))
  return org ? org.replace(/^\s*(ORGANISM|SOURCE)\s+/, '').trim() || undefined : undefined
}

const clean = (v: unknown): string | undefined => {
  const s = v == null ? '' : String(v).trim()
  // GenBank writes a bare "." for "no value" — treat that as absent rather than showing a dot.
  return s && s !== '.' ? s : undefined
}

/** Build the searchable record from a parsed file plus where it came from. */
export function toSearchRecord(
  parsed: unknown,
  origin: { folderIdx: number; folderName: string; rel: string; displayName: string },
): SearchRecord {
  const p = (parsed ?? {}) as ParsedLike
  const features = [
    ...asArray(p.features).map((f) => toFeature(f, 'feature')),
    ...asArray(p.primers).map((f) => toFeature(f, 'primer')),
  ].filter((f): f is SearchFeature => f !== null)
  const sequence = String(p.sequence ?? '')
  return {
    ...origin,
    name: clean(p.name),
    definition: clean(p.definition),
    description: clean(p.description),
    accession: clean(p.accession),
    version: clean(p.version),
    date: clean(p.date),
    organism: organismFrom(p.extraLines),
    comments: asArray(p.comments).map((c) => String(c)).filter(Boolean),
    circular: !!p.circular,
    length: sequence.length || Number(p.size) || 0,
    sequence,
    features,
  }
}
