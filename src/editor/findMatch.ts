// FB-37 — PURE unified-find matching (no OVE bundle, no store, no DOM), so it is unit-testable
// under vitest. findController.ts wraps these with the live editor slice + navigation.
//
// The find popup searches BOTH the DNA sequence AND annotations in one field: a match is either a
// sequence occurrence or an annotation (feature / primer / part) whose NAME or one of whose
// QUALIFIER texts (/note, /product, /gene …) contains the query.
//
// REWORKED 2026-09-27: the strand is chosen (forward / reverse / both), IUPAC codes in a
// DNA query are understood, and qualifier text is searched. The sequence hits are no longer found
// by OVE's own findTool — its highlight selector always searches both strands, so a strand choice
// could not be expressed through it. We compute the hits here and hand OVE exactly this list as
// `temporaryAnnotations.searchLayers` (findController), so the counter, the highlight and the
// stepping order are one list by construction instead of two lists kept in the same order.
import { findSequenceMatches } from '@teselagen/sequence-utils'
import { asOveArray } from '../ove/collections'

export type FindStrand = 'both' | 'forward' | 'reverse'

export interface UnifiedMatch {
  kind: 'sequence' | 'annotation'
  start: number // 0-based inclusive
  end: number // 0-based inclusive
  /** sequence: true = found on the bottom strand (reverse complement of the query on top). */
  bottomStrand?: boolean
  /** sequence: index into the search layers handed to OVE (the sequence hits, in this order). */
  layerIndex?: number
  label?: string // annotation: its name (shown in the counter)
  annKind?: 'feature' | 'primer' | 'part'
  /** annotation: where the query was found when it was not the name, e.g. "note". */
  matchedIn?: string
}

export interface SeqDataLite {
  sequence?: string
  circular?: boolean
  features?: unknown
  primers?: unknown
  parts?: unknown
}

interface NamedRange {
  name?: unknown
  start?: unknown
  end?: unknown
  notes?: unknown
}

export interface FindOptions {
  strand?: FindStrand
}

// The SEQUENCE query is whitespace-stripped (OVE's own find input did the same); nothing else is
// removed, so an IUPAC letter never vanishes from the query unnoticed.
export function normalizeQuery(text: string): string {
  return text.replace(/\s/g, '')
}

const IUPAC = /^[ACGTURYSWKMBDHVN]+$/i
const PLAIN = /[ACGTU]/gi

/**
 * Whether a query is read with IUPAC codes (R = A/G, N = any …). Only a query that LOOKS like DNA:
 * all IUPAC letters, at least 6 of them, at least half plain A/C/G/T. The length and share are
 * there because feature names are IUPAC-spellable too — "KanR" read as [GT]A[ACGT][AG] would mark
 * a sixteenth of the plasmid. Measured 2026-09-27 on @teselagen/sequence-utils: the expansion is
 * one-way (an N in the CONSTRUCT does not match an unambiguous query), so a plain query's result is
 * unchanged by it.
 */
export function isAmbiguousDnaQuery(q: string): boolean {
  if (q.length < 6 || !IUPAC.test(q)) return false
  return (q.match(PLAIN)?.length ?? 0) * 2 >= q.length && /[RYSWKMBDHVN]/i.test(q)
}

/** Text of an annotation's qualifiers, as `[key, value]` pairs (notes are `{key: string[]}`). */
function qualifierTexts(notes: unknown): Array<[string, string]> {
  const out: Array<[string, string]> = []
  if (!notes || typeof notes !== 'object') return out
  for (const [k, v] of Object.entries(notes as Record<string, unknown>)) {
    for (const s of Array.isArray(v) ? v : [v]) if (typeof s === 'string' || typeof s === 'number') out.push([k, String(s)])
  }
  return out
}

/**
 * Build the unified match list from a sequenceData snapshot, ordered by start position (a sequence
 * hit before an annotation on a tie) so stepping walks the construct left to right.
 */
export function computeMatches(sd: SeqDataLite | undefined, rawText: string, opts: FindOptions = {}): UnifiedMatch[] {
  const strand = opts.strand ?? 'both'
  const matches: UnifiedMatch[] = []
  if (!sd) return matches
  const seqQuery = normalizeQuery(rawText)
  const nameQuery = rawText.trim().toLowerCase()

  if (seqQuery && sd.sequence) {
    const run = (isAmbiguous: boolean) => {
      try {
        // The IUPAC table of sequence-utils has no U and skips the letter, which shortened
        // UGUANAUA to GA[ACGT]AA (whole-app review packet 3): an expanded query reads U as T.
        const q = isAmbiguous ? seqQuery.replace(/[Uu]/g, (u) => (u === 'U' ? 'T' : 't')) : seqQuery
        return findSequenceMatches(sd.sequence!, q, {
          isCircular: !!sd.circular,
          isAmbiguous,
          searchReverseStrand: strand !== 'forward',
        }) as { start: number; end: number; bottomStrand?: boolean }[]
      } catch {
        return [] // not a valid search string for this mode
      }
    }
    // Literal hits always; IUPAC hits on top for a DNA-looking query. Both, because the IUPAC
    // expansion turns a query N into A/C/G/T and would then miss a literal N run in the construct.
    const raw = [...run(false), ...(isAmbiguousDnaQuery(seqQuery) ? run(true) : [])]
    const seen = new Set<string>()
    const hits = raw
      .filter((h) => (strand === 'reverse' ? !!h.bottomStrand : strand === 'forward' ? !h.bottomStrand : true))
      .filter((h) => {
        const k = `${h.start}:${h.end}:${h.bottomStrand ? 1 : 0}`
        if (seen.has(k)) return false
        seen.add(k)
        return true
      })
      .sort((a, b) => a.start - b.start || Number(!!a.bottomStrand) - Number(!!b.bottomStrand))
    hits.forEach((h, i) =>
      matches.push({ kind: 'sequence', start: h.start, end: h.end, bottomStrand: !!h.bottomStrand, layerIndex: i }),
    )
  }

  if (nameQuery) {
    const buckets: NonNullable<UnifiedMatch['annKind']>[] = ['feature', 'primer', 'part']
    const cols = [sd.features, sd.primers, sd.parts]
    buckets.forEach((annKind, bi) => {
      for (const a of asOveArray<NamedRange>(cols[bi])) {
        if (typeof a?.start !== 'number' || typeof a.end !== 'number') continue
        const name = typeof a.name === 'string' ? a.name : ''
        let matchedIn: string | undefined
        if (!(name && name.toLowerCase().includes(nameQuery))) {
          const hit = qualifierTexts(a.notes).find(([, v]) => v.toLowerCase().includes(nameQuery))
          if (!hit) continue
          matchedIn = hit[0]
        }
        matches.push({ kind: 'annotation', start: a.start, end: a.end, label: name || '(unnamed)', annKind, matchedIn })
      }
    })
  }

  matches.sort((x, y) => x.start - y.start || (x.kind === y.kind ? 0 : x.kind === 'sequence' ? -1 : 1))
  return matches
}

/**
 * Which match a new search lands on (issue #164): the first one at or after `from` (where the
 * caret or the selection was when the search began), wrapping round to the first. Starting at the
 * top of a 156 kb genome every time made a search from the middle useless. `from` < 0 = from the start.
 */
export function firstMatchFrom(matches: Array<{ start: number }>, from: number): number {
  if (!matches.length || from < 0) return 0
  const i = matches.findIndex((m) => m.start >= from)
  return i < 0 ? 0 : i
}

/**
 * Which match is the current one after the DOCUMENT changed under an open search (bases typed or
 * deleted, undo, redo) and the list was made again: the one BEFORE the first match at or after
 * `from` (the caret or selection now), so that "next" lands on the first hit behind the edit and
 * "previous" on the last one before it. Nothing is selected by this: the selection belongs to the
 * edit that just happened.
 */
export function matchIndexAfterEdit(matches: Array<{ start: number }>, from: number): number {
  const n = matches.length
  if (!n) return 0
  return (firstMatchFrom(matches, from) - 1 + n) % n
}
