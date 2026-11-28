// Coordinate maths for a base range on a possibly CIRCULAR construct. Pure and unit-tested, kept
// out of the views so the origin-spanning cases can be checked without a DOM.
//
// A selection on a circular construct may WRAP the origin (end < start) — clicking a feature that
// crosses base 1 produces exactly that, and it is a perfectly valid selection (the
// ORIGIN of a selection must never change how it is treated). Every consumer needs the same
// answers: "how long is this?", "where inside it does absolute base X sit?", "give me its bases",
// "put these bases back". Getting it wrong does not throw — `slice(start, end + 1)` just returns
// '' for a wrapped range, which is how the codon optimizer came to reject a clicked `ori` while
// accepting the same region drawn by hand (2026-07-26). So the answers live here, once, with tests.
import { mod } from './circular'

/** Half-open span [from, to) in absolute 0-based construct coordinates. */
export interface Span {
  from: number
  to: number
}

/** Bases covered by a selection given as 0-based INCLUSIVE [start, end], origin-spanning allowed. */
export function rangeLength(start: number, end: number, seqLen: number): number {
  if (seqLen <= 0) return 0
  if (end >= start) return Math.min(seqLen, end - start + 1)
  return seqLen - start + end + 1
}

/**
 * A selection as the app states it: its length in bp and its 1-based inclusive bounds, "111-319" (an
 * origin-spanning one reads "4300-120"). The status bar and the tooltip shown while dragging a
 * selection (issue #223) both print "<length> bp (<bounds>)" from here. Null without a range.
 */
export function selectionExtent(start: number, end: number, seqLen: number): { length: number; bounds: string } | null {
  if (seqLen <= 0 || start < 0 || end < 0) return null
  return { length: rangeLength(start, end, seqLen), bounds: `${start + 1}-${end + 1}` }
}

/** The selection as one or two half-open absolute spans (two when it wraps the origin). */
export function rangeSpans(start: number, end: number, seqLen: number): Span[] {
  if (seqLen <= 0) return []
  if (end >= start) return [{ from: start, to: Math.min(seqLen, end + 1) }]
  return [
    { from: start, to: seqLen },
    { from: 0, to: end + 1 },
  ]
}

/**
 * Offset of an absolute base inside the selection (0 = the selection's first base), or null when
 * the base lies outside it. Origin-spanning selections count on past the origin.
 */
export function offsetInRange(bp: number, start: number, end: number, seqLen: number): number | null {
  if (seqLen <= 0) return null
  const len = rangeLength(start, end, seqLen)
  const off = ((bp - start) % seqLen + seqLen) % seqLen
  return off < len ? off : null
}

/**
 * The bases of a 0-based INCLUSIVE range, joined across the origin when it wraps.
 *
 * THE one way to turn a selection into a string. Never write `sequence.slice(start, end + 1)` on a
 * selection: for a wrapped range that silently yields '' — an empty answer that looks like "nothing
 * is selected" and sends every guard downstream to the wrong conclusion.
 */
export function selectedBases(sequence: string, sel: { start: number; end: number }): string {
  if (!sequence || sel.start < 0 || sel.end < 0) return ''
  return rangeSpans(sel.start, sel.end, sequence.length)
    .map((s) => sequence.slice(s.from, s.to))
    .join('')
}

/**
 * `sequence` with the bases of the range [start, end] (0-based inclusive, origin-spanning allowed)
 * replaced by `replacement`, which must be exactly as long as the range. Returns null when the range
 * or the length does not fit — the caller reports that, because only it knows what to say.
 *
 * The inverse of `selectedBases`: for a wrapped range the replacement's TAIL belongs at the front of
 * the construct and its HEAD at the back, which a plain three-part splice gets silently backwards.
 */
export function spliceRange(
  sequence: string,
  start: number,
  end: number,
  replacement: string,
): string | null {
  const seqLen = sequence.length
  if (seqLen === 0 || start < 0 || end < 0 || start >= seqLen || end >= seqLen) return null
  if (replacement.length !== rangeLength(start, end, seqLen)) return null
  if (end >= start) return sequence.slice(0, start) + replacement + sequence.slice(end + 1)
  // Wrapped: [start, seqLen) holds the FIRST part of the replacement, [0, end] the last.
  const firstLen = seqLen - start
  return replacement.slice(firstLen) + sequence.slice(end + 1, start) + replacement.slice(0, firstLen)
}

/** A piece of an annotation inside a stretch of a circle: where it lies (half-open offsets from the stretch's first base), and whether the annotation goes on past either end of the piece. */
export interface AnnotationPiece extends Span {
  /** The annotation goes on past the piece's left end: the cut took the bases before it. */
  cutStart: boolean
  /** The annotation goes on past the piece's right end. */
  cutEnd: boolean
  /** The bases of the whole annotation. */
  length: number
}

/**
 * The pieces of an annotation (0-based inclusive, possibly origin-spanning) that lie inside the stretch of `stretchLength` bases from `stretchStart` of a circle of `seqLen` bases, each saying which of its
 * ends the cut took. THE ONE PLACE that clips an annotation to a stretch of a circle (the stretch may wrap the origin and so may the annotation): `clipToRange` and `clipToRangeWithEnds` are this, and Golden
 * Gate's fragments are clipped with it. The positions are bases of the circle (0 to `seqLen - 1`), the stretch is at most the whole circle.
 *
 * Pieces come in the order of the annotation and are NOT joined. The one annotation that comes back as two pieces which touch is the one over the WHOLE circle whose own first base lies inside the stretch:
 * its beginning (that goes on to the right, `cutEnd`) and then its end (that came from the left, `cutStart`) stay two pieces, each saying so. `joinAbuttingPieces` makes them one.
 */
export function annotationPieces(annStart: number, annEnd: number, stretchStart: number, stretchLength: number, seqLen: number): AnnotationPiece[] {
  if (seqLen <= 0) return []
  const length = annEnd >= annStart ? annEnd - annStart + 1 : seqLen - annStart + annEnd + 1
  // where the annotation begins, counted forward from the stretch's first base: inside the stretch from there on, and also (it is a circle) one turn earlier, as an annotation that began before the stretch and runs into it
  const at = mod(annStart - stretchStart, seqLen)
  const out: AnnotationPiece[] = []
  for (const begin of [at, at - seqLen]) {
    const from = Math.max(begin, 0)
    const to = Math.min(begin + length, stretchLength)
    if (from < to) out.push({ from, to, cutStart: begin < 0, cutEnd: begin + length > stretchLength, length })
  }
  return out
}

/**
 * Pieces that touch are one piece (sorted by place): drawn as two, the join of a feature over the whole circle is a visible seam (two bars with two borders) where the feature is continuous. A piece that
 * holds every base of the annotation was not cut at either end, and a joined piece says "goes on" where its first piece did and where its last one did.
 */
export function joinAbuttingPieces(pieces: readonly AnnotationPiece[]): AnnotationPiece[] {
  const joined: AnnotationPiece[] = []
  for (const s of [...pieces].sort((a, b) => a.from - b.from)) {
    const last = joined[joined.length - 1]
    if (!last || s.from > last.to) joined.push({ ...s })
    else if (s.to > last.to) {
      last.to = s.to
      last.cutEnd = s.cutEnd
    }
  }
  for (const j of joined) {
    if (j.to - j.from === j.length) {
      j.cutStart = false
      j.cutEnd = false
    }
  }
  return joined
}

/**
 * Where an annotation (0-based inclusive, possibly origin-spanning) shows up INSIDE the selection, as `annotationPieces` with the pieces that touch joined, and which ends of each the
 * selection cut. Both the annotation and the selection may wrap.
 */
export function clipToRangeWithEnds(annStart: number, annEnd: number, start: number, end: number, seqLen: number): AnnotationPiece[] {
  // An annotation that ends past the last base is cut at the last base: OVE sets the end of an annotation of a LINEAR sequence that runs round the origin (start after end) to the length of the sequence.
  const last = annEnd >= annStart ? Math.min(annEnd, seqLen - 1) : annEnd
  return joinAbuttingPieces(annotationPieces(annStart, last, start, rangeLength(start, end, seqLen), seqLen))
}

/**
 * Where an annotation (0-based inclusive, possibly origin-spanning) shows up INSIDE the selection,
 * expressed as half-open offset spans within the selection. Empty when it does not reach into it.
 * Both the annotation and the selection may wrap; a feature that continues across the origin is one span.
 */
export function clipToRange(
  annStart: number,
  annEnd: number,
  start: number,
  end: number,
  seqLen: number,
): Span[] {
  return clipToRangeWithEnds(annStart, annEnd, start, end, seqLen).map(({ from, to }) => ({ from, to }))
}

/** What a stretch of a circle holds of a JOINED annotation (the exons of a `join(...)`): see `joinedAnnotationPieces`. */
export interface JoinedAnnotationPiece {
  /** The piece of the annotation's whole stretch (its first base to its last, the introns included) that holds these exons, as it was handed in: which ends the cut took, and whether it took anything. */
  piece: AnnotationPiece
  /** Half-open offsets from the stretch's first base: from the first of the exons inside to the end of the last of them. The bases between the stretch's edge and an exon are no part of the annotation. */
  from: number
  to: number
  /** The exons inside, in the same offsets and ascending, each cut to the stretch (an exon that crosses the origin of the circle is one exon, as the readers give it). */
  exons: Span[]
  /** The bases of ALL the exons of the annotation, inside the stretch or not: what "N of M bp" counts as M. */
  bases: number
}

/**
 * The pieces of a JOINED annotation inside a stretch of a circle: THE ONE PLACE that clips the exons of an annotation to a stretch (the parts cut from a source for Custom cloning and the fragments of Golden Gate
 * read a `join(...)` here, and each exon is clipped like any other annotation, by `annotationPieces`: the stretch and the exon may both wrap the origin). `pieces` are the pieces of the annotation's WHOLE stretch,
 * from its first base to its last with the introns between (`annotationPieces` for the fragments, `clipToRangeWithEnds` for a part), each of which says which ends the cut took. Of each piece the exons that lie inside it are
 * kept: the piece runs from the first of them to the last (the bases between the stretch's edge and an exon are no part of the annotation), and a piece that holds none of its exons (the stretch lies inside an
 * intron) holds nothing of the annotation and is left out. The exons stay as the file lists them: none is joined to another, even where two touch. The introns are never part of what is kept, so a joined
 * annotation is never drawn, counted or written as one range from its first base to its last.
 */
export function joinedAnnotationPieces(
  pieces: readonly AnnotationPiece[],
  exons: readonly { start: number; end: number }[],
  stretchStart: number,
  stretchLength: number,
  seqLen: number,
): JoinedAnnotationPiece[] {
  const inStretch = exons.flatMap((e) => annotationPieces(e.start, e.end, stretchStart, stretchLength, seqLen))
  const bases = exons.reduce((sum, e) => sum + rangeLength(e.start, e.end, seqLen), 0)
  const out: JoinedAnnotationPiece[] = []
  for (const piece of pieces) {
    const kept = inStretch
      .filter((e) => e.from >= piece.from && e.to <= piece.to)
      .map((e) => ({ from: e.from, to: e.to }))
      .sort((a, b) => a.from - b.from)
    if (!kept.length) continue
    out.push({ piece, from: kept[0].from, to: kept[kept.length - 1].to, exons: kept, bases })
  }
  return out
}
