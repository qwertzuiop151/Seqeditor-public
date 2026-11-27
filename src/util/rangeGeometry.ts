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

/** Intersection of two half-open spans, or null when they do not overlap. */
function intersect(a: Span, b: Span): Span | null {
  const from = Math.max(a.from, b.from)
  const to = Math.min(a.to, b.to)
  return to > from ? { from, to } : null
}

/**
 * Where an annotation (0-based inclusive, possibly origin-spanning) shows up INSIDE the selection,
 * expressed as half-open offset spans within the selection. Empty when it does not reach into it.
 * Both the annotation and the selection may wrap, so every piece is intersected with every piece.
 */
export function clipToRange(
  annStart: number,
  annEnd: number,
  start: number,
  end: number,
  seqLen: number,
): Span[] {
  if (seqLen <= 0) return []
  const annSpans: Span[] =
    annEnd >= annStart
      ? [{ from: annStart, to: Math.min(seqLen, annEnd + 1) }]
      : [
          { from: annStart, to: seqLen },
          { from: 0, to: annEnd + 1 },
        ]

  const out: Span[] = []
  for (const sel of rangeSpans(start, end, seqLen)) {
    for (const ann of annSpans) {
      const hit = intersect(sel, ann)
      if (!hit) continue
      const from = offsetInRange(hit.from, start, end, seqLen)
      if (from == null) continue
      out.push({ from, to: from + (hit.to - hit.from) })
    }
  }
  out.sort((a, b) => a.from - b.from)

  // When BOTH the annotation and the selection wrap, the intersection comes back as two pieces that
  // abut at the origin. Drawn as-is that is a visible seam (two bars with two borders) where the
  // feature is in fact continuous, so contiguous pieces are merged back into one.
  const merged: Span[] = []
  for (const s of out) {
    const last = merged[merged.length - 1]
    if (last && s.from <= last.to) last.to = Math.max(last.to, s.to)
    else merged.push({ ...s })
  }
  return merged
}
