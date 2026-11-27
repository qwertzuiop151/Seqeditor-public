// Where the reading frame comes from (issue #81, after the correction of 2026-07-29). Read by the Silent mutations window and by the Codon optimization window alike, so it
// lives here and neither tool folder imports the other for it.
//
// THE FRAME IS NEVER GUESSED FROM THE SELECTION. It used to be — `offset = selection.start`, plus
// strand, always — and that fails silently in exactly the way that matters: a frame shifted by one
// base still yields proposals the tool can honestly call "protein unchanged", because it IS
// unchanged in the frame it assumed. The real gene's protein changes. A wrong answer with a green
// check mark.
//
// The decisive point, and the reason this module can be strict rather than clever: **an amino acid
// can only be preserved inside a CDS or gene**, so there is no non-coding case to accommodate. The
// annotation is not a convenience here, it is the precondition. No CDS overlapping the selection →
// the tool refuses, and says so.
//
// Two things this therefore owns:
//   1. WHICH annotation defines the frame (and its STRAND — a reverse CDS is not a frame shift, it
//      is a different sequence, and reading it on the plus strand produces confident nonsense).
//   2. The mapping back: an edit computed on the coding strand has to return to plus-strand
//      coordinates, mirrored AND complemented for a reverse gene. That inverse is where a sign error
//      would hide, so it is a named function with its own round-trip tests.
import { revComp } from './dna'
import { formatBp, formatNumber } from './formatNumber'
import { offsetInRange, rangeLength, rangeSpans, selectedBases, type Span } from './rangeGeometry'
import { mod } from './circular'

/** Annotation shape we need — a subset of what the maps already normalise. */
export interface FrameFeature {
  id: string
  name: string
  type?: string
  start: number
  end: number
  strand?: number
  forward?: boolean
  /** GenBank `codon_start` (1|2|3) where present: a partial CDS does not begin on its own edge. */
  codonStart?: number
  /** The exons of a joined feature (`join(...)`), plus-strand ranges, 0-based inclusive, in any order. Fewer than two: the feature is the one range start..end. */
  locations?: { start: number; end: number }[]
}

/** A resolved reading frame: a coding region with a direction. */
export interface CodingFrame {
  id: string
  featureName: string
  featureType: string
  /** Plus-strand coordinates, 0-based inclusive. `start > end` means it spans the origin. For a joined feature: the first base of its first exon to the last base of its last. */
  start: number
  end: number
  forward: boolean
  /** 0, 1 or 2 — bases skipped at the coding-strand START before the first whole codon. */
  frameOffset: number
  /** Length of the coding region in bases (origin-aware); of a joined feature the sum of its exons, the introns are not coding. */
  length: number
  /**
   * The exons of a joined feature (`join(...)`) in plus-strand order from `start` (0-based inclusive each); only the bases in them are coding. The frame read the whole
   * stretch start..end as one coding region, introns included, so the tool called a change "Protein unchanged" in a frame the gene does not have once an intron
   * of another length than a multiple of three lay in between (review finding cs1-02). Absent: the one range start..end.
   */
  segments?: { start: number; end: number }[]
}

/**
 * The annotations of an editor as frame features. OVE keeps them as a LIVE id-keyed object, not an array. The one reading of that object for the windows that
 * need a reading frame (Silent mutations, Codon optimization), so a joined feature keeps its exons (`locations`) in both.
 */
export function frameFeaturesOf(raw: Record<string, unknown> | undefined): FrameFeature[] {
  return Object.entries(raw ?? {}).map(([id, f]) => {
    const a = f as Record<string, unknown>
    return {
      id: (a.id as string) ?? id,
      name: (a.name as string) ?? '',
      type: a.type as string | undefined,
      start: Number(a.start ?? 0),
      end: Number(a.end ?? 0),
      strand: a.strand as number | undefined,
      forward: a.forward as boolean | undefined,
      // GenBank's codon_start survives parsing as a notes entry on most files; take it where present.
      codonStart: Number(
        (a.codonStart as number | undefined) ??
          ((a.notes as Record<string, string[]> | undefined)?.codon_start?.[0] as unknown as number) ??
          1,
      ),
      locations: Array.isArray(a.locations) ? (a.locations as { start: number; end: number }[]) : undefined,
    }
  })
}

const CODING_TYPES = new Set(['cds', 'gene'])

/** Is this annotation one that can define a reading frame? */
export function isCodingFeature(f: { type?: string }): boolean {
  return CODING_TYPES.has((f.type ?? '').toLowerCase())
}

function isReverseFeature(f: FrameFeature): boolean {
  return f.strand === -1 || f.forward === false
}

/**
 * The exons of a joined feature in plus-strand order from the feature's start (a feature across the origin lists the segments before it first), or undefined for a feature that
 * is one range. `locations` with fewer than two entries is one range.
 */
function exonsOf(f: FrameFeature, seqLen: number): { start: number; end: number }[] | undefined {
  const locations = (f.locations ?? []).filter((l) => Number.isInteger(l?.start) && Number.isInteger(l?.end))
  if (locations.length < 2) return undefined
  const from = (l: { start: number }) => mod(l.start - f.start, seqLen)
  return locations.map((l) => ({ start: l.start, end: l.end })).sort((a, b) => from(a) - from(b))
}

/** The plus-strand stretches the coding region is made of, in plus-strand order, as half-open spans: the exons of a joined frame, else the one range (two when it spans the origin). */
function frameSpans(frame: CodingFrame, seqLen: number): Span[] {
  return (frame.segments ?? [{ start: frame.start, end: frame.end }]).flatMap((s) => rangeSpans(s.start, s.end, seqLen))
}

/** Do two ranges overlap, with both allowed to span the origin? */
export function rangesOverlap(
  a: { start: number; end: number },
  b: { start: number; end: number },
  seqLen: number,
): boolean {
  if (seqLen <= 0) return false
  // Cheapest correct test: a range contains a position iff offsetInRange is non-null. Two ranges
  // overlap iff either one's start lies in the other — true for wrapped ranges as well, because
  // offsetInRange already understands them.
  return (
    offsetInRange(a.start, b.start, b.end, seqLen) !== null ||
    offsetInRange(b.start, a.start, a.end, seqLen) !== null
  )
}

/**
 * Every coding annotation that overlaps the selection, as reading frames.
 *
 * Order: the one containing the selection START first, then by length (a short CDS is more likely
 * the one meant than the gene that encloses it), then a CDS before a gene (a gene and its CDS of
 * the same range, the NCBI layout, tie on everything above and the file order decided: with the gene
 * listed first the window opened in the gene's frame 0 and ignored the CDS's `codon_start`, so every
 * "silent" proposal of a partial CDS changed its protein), then by name for stability.
 */
export function codingFramesForSelection(
  features: FrameFeature[],
  selection: { start: number; end: number },
  seqLen: number,
): CodingFrame[] {
  const out: CodingFrame[] = []
  for (const f of features) {
    if (!isCodingFeature(f)) continue
    if (!rangesOverlap(f, selection, seqLen)) continue
    const cs = f.codonStart && f.codonStart >= 1 && f.codonStart <= 3 ? f.codonStart : 1
    const segments = exonsOf(f, seqLen)
    out.push({
      id: f.id,
      featureName: f.name || '(unnamed)',
      featureType: (f.type ?? '').toUpperCase() || 'CDS',
      start: f.start,
      end: f.end,
      forward: !isReverseFeature(f),
      frameOffset: cs - 1,
      length: segments ? segments.reduce((n, s) => n + rangeLength(s.start, s.end, seqLen), 0) : rangeLength(f.start, f.end, seqLen),
      ...(segments ? { segments } : {}),
    })
  }
  return out.sort((a, b) => {
    const aHas = offsetInRange(selection.start, a.start, a.end, seqLen) !== null ? 0 : 1
    const bHas = offsetInRange(selection.start, b.start, b.end, seqLen) !== null ? 0 : 1
    const aGene = a.featureType === 'GENE' ? 1 : 0
    const bGene = b.featureType === 'GENE' ? 1 : 0
    return aHas - bHas || a.length - b.length || aGene - bGene || a.featureName.localeCompare(b.featureName)
  })
}

/** The three alternative frames of the SAME feature, for the case where the annotation is off. */
export function frameVariants(frame: CodingFrame): CodingFrame[] {
  return [0, 1, 2].map((o) => ({ ...frame, id: `${frame.id}+${o}`, frameOffset: o }))
}

/**
 * The CODING-STRAND bases of a frame, already trimmed to the first whole codon.
 *
 * For a reverse gene this is the reverse complement — which is the sequence the ribosome reads, and
 * the only one in which "synonymous" means anything.
 */
export function frameSequence(sequence: string, frame: CodingFrame): string {
  // the exons of a joined feature one after the other (the introns are not read), or the one range
  const raw = frameSpans(frame, sequence.length).map((s) => sequence.slice(s.from, s.to)).join('').toUpperCase()
  const coding = frame.forward ? raw : revComp(raw).toUpperCase()
  return coding.slice(frame.frameOffset)
}

/**
 * Map a position in the frame's coding sequence back to the construct.
 *
 * Forward: walk from the feature start. Reverse: walk BACKWARDS from the feature end, and the base
 * has to be complemented, because what the tool computed is a base on the other strand. Both wrap
 * around the origin, since a coding region legitimately can. A joined feature walks through its
 * exons: the base after the last base of an exon is the first base of the next one.
 */
export function toConstructPosition(frame: CodingFrame, seqLen: number, indexInFrame: number): number {
  const i = indexInFrame + frame.frameOffset
  if (!frame.segments) {
    const p = frame.forward ? frame.start + i : frame.end - i
    return mod(p, seqLen)
  }
  const spans = frameSpans(frame, seqLen)
  const total = spans.reduce((n, s) => n + s.to - s.from, 0)
  // the index counted along the plus strand through the exons: from the first exon on, or from the last base of the last exon back
  let rest = frame.forward ? i : total - 1 - i
  for (const s of spans) {
    if (rest < s.to - s.from) return s.from + rest
    rest -= s.to - s.from
  }
  return (spans[spans.length - 1].to + rest) % seqLen // past the end of the coding region
}

/**
 * Do the coding-sequence indices `first`..`last` lie next to each other on the construct? A motif found in the CODING sequence of a joined CDS can run from the end of one exon
 * into the next, and that is no site of the construct: an intron lies between its bases, so editing codons neither removes nor creates it.
 */
export function isContiguousInConstruct(frame: CodingFrame, seqLen: number, first: number, last: number): boolean {
  const a = toConstructPosition(frame, seqLen, first)
  const b = toConstructPosition(frame, seqLen, last)
  const apart = mod(frame.forward ? b - a : a - b, seqLen)
  return apart === last - first
}

/**
 * The stretch of the PLUS strand a site occupies: from its first base to its last in plus-strand order, as 0-based construct positions, `from > to` when the site crosses the origin. The
 * site is the coding-sequence indices `first`..`last` (a site that `isContiguousInConstruct` accepts). The one reading of "where is it" for what a window prints and marks and where it points:
 * the two end positions put in numerical order made a 6 bp site at 88..3 of a 90 bp construct "3-88" and marked 86 bases (review finding cs1-11), and "at 151" for the first base of a stretch that
 * begins at 2,001 was the offset in the stretch, not the position (cs1-14).
 */
export function sitePlusSpan(frame: CodingFrame, seqLen: number, first: number, last: number): { from: number; to: number } {
  const a = toConstructPosition(frame, seqLen, first)
  const b = toConstructPosition(frame, seqLen, last)
  return frame.forward ? { from: a, to: b } : { from: b, to: a }
}

const COMPLEMENT: Record<string, string> = { A: 'T', T: 'A', G: 'C', C: 'G', N: 'N' }

/** The base as it appears on the PLUS strand, for a base computed on the coding strand. */
export function toConstructBase(frame: CodingFrame, base: string): string {
  const b = base.toUpperCase()
  return frame.forward ? b : (COMPLEMENT[b] ?? b)
}

/**
 * Which slice of the frame's coding sequence the user's SELECTION covers.
 *
 * This is the separation asked for: the frame comes from the whole CDS, but the search is
 * confined to the selection. Selecting 100 bases inside a 1 kb gene must not offer edits 800
 * bases away — and equally must not shift the frame to the selection's edge.
 *
 * Returns null when the selection and the frame do not actually share bases.
 */
export function selectionWindowInFrame(
  frame: CodingFrame,
  selection: { start: number; end: number },
  seqLen: number,
): { from: number; to: number } | null {
  const spans = frameSpans(frame, seqLen)
  const total = spans.reduce((n, s) => n + s.to - s.from, 0)
  const frameLen = total - frame.frameOffset
  let lo = Infinity
  let hi = -Infinity
  let before = 0 // coding bases in the stretches before this one, counted along the plus strand
  for (const span of spans) {
    for (const sel of rangeSpans(selection.start, selection.end, seqLen)) {
      const from = Math.max(span.from, sel.from)
      const to = Math.min(span.to, sel.to)
      if (to <= from) continue
      // Where do these construct positions sit in the coding sequence? Counted along the plus strand through the exons, from the first
      // base (j1) to the last base (j2) of the shared stretch; a reverse gene counts them from the other end.
      const j1 = before + (from - span.from)
      const j2 = before + (to - 1 - span.from)
      const a = Math.max(0, (frame.forward ? j1 : total - 1 - j2) - frame.frameOffset)
      const b = Math.min(frameLen - 1, (frame.forward ? j2 : total - 1 - j1) - frame.frameOffset)
      if (a > b) continue
      if (a < lo) lo = a
      if (b > hi) hi = b
    }
    before += span.to - span.from
  }
  return hi < lo ? null : { from: lo, to: hi }
}

/** How the frame is described to the user — the header line that makes a wrong frame visible. */
export function describeFrame(frame: CodingFrame): string {
  const strand = frame.forward ? 'forward strand' : 'reverse strand'
  const offset = frame.frameOffset ? `, frame +${frame.frameOffset}` : ''
  const wraps = frame.start > frame.end ? ' (across the origin)' : ''
  return `${frame.featureType} ${frame.featureName} · ${formatNumber(frame.start + 1)}-${formatNumber(frame.end + 1)}${wraps} · ${strand}${offset} · ${formatBp(frame.length)}`
}

/**
 * The one plus-strand stretch that carries edits made on the CODING strand, in the form `replaceRange` takes it: from the first to the last edited base in plus-strand order (across the
 * origin when the frame is), `newSeq` the construct's own bases there with every edited base replaced (complemented for a reverse gene), `expected` the construct's bases there as the window
 * saw them. `position` is an index into the frame's coding sequence (`frameSequence`), `to` the new coding-strand base. null when there is no edit, or when an edit does not lie in the stretch.
 */
export function stretchForCodingEdits(
  sequence: string,
  frame: CodingFrame,
  edits: { position: number; to: string }[],
): { start: number; end: number; newSeq: string; expected: string } | null {
  if (!edits.length) return null
  const seqLen = sequence.length
  const idx = edits.map((e) => e.position)
  const lo = Math.min(...idx)
  const hi = Math.max(...idx)
  // Plus-strand order: for a reverse gene the frame's low index is the HIGH construct position.
  const start = frame.forward ? toConstructPosition(frame, seqLen, lo) : toConstructPosition(frame, seqLen, hi)
  const end = frame.forward ? toConstructPosition(frame, seqLen, hi) : toConstructPosition(frame, seqLen, lo)
  const expected = selectedBases(sequence, { start, end })
  const chars = [...expected]
  for (const e of edits) {
    const at = offsetInRange(toConstructPosition(frame, seqLen, e.position), start, end, seqLen)
    if (at === null) return null // never write a partial edit
    chars[at] = toConstructBase(frame, e.to)
  }
  return { start, end, newSeq: chars.join(''), expected }
}
