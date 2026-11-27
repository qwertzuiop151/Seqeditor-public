// BL-24 — lossless "Reverse Complement Selection" over a base range.
//
// THE BUG THIS REPLACES: OVE's Edit -> "Reverse Complement Selection" reverse-
// complements the bases of the selected range but then DELETES every annotation
// that merely TOUCHES the region — only features fully INSIDE the flipped range
// survive. Flipping 100 bp inside a 2000 bp feature makes the whole feature
// vanish. That silently destroys annotations (forbidden — a project rule).
//
// This pure module reverse-complements a range WITHOUT dropping any annotation.
//
// ── FEATURE-PRESERVATION MODEL (the key design decision) ──────────────────────
// Every annotation is modelled as the SET of absolute base positions it covers
// (a normal feature = [start..end]; an origin-wrapping feature = [start..len-1] ∪
// [0..end]). Reverse-complementing the range is, geometrically, an in-place
// reflection of the contiguous (possibly origin-wrapping) block [start..end]:
//   · a position p INSIDE the block moves to its mirror  posAtIndex(L-1-idx(p));
//   · a position OUTSIDE the block stays put.
// We apply that map to the feature's position set, then split the result back
// into maximal contiguous runs. This yields, for every case, WITHOUT EVER
// DROPPING A FEATURE:
//   · fully OUTSIDE  → one run, identical position → feature unchanged.
//   · fully INSIDE   → one reflected run; because reflection is order-reversing,
//                      its new start/end are the old end/start swapped, and the
//                      strand is flipped (unambiguous — the whole feature moved to
//                      the complementary strand).
//   · CROSSING an edge → the outside portion stays and the inside portion reflects
//                      away from it, so the feature becomes DISCONTINUOUS. Per author
//                      request (FB-4, 2026-07-15) we SPLIT it into SEPARATE, unconnected
//                      features — one per contiguous run, each keeping the original
//                      name/type/color under a distinct id — instead of one feature with
//                      join()-style `locations` (which rendered as two parts linked by a
//                      thin line). FB-4b: the piece(s) that lay INSIDE the flipped region
//                      move onto the COMPLEMENTARY strand (they were reverse-complemented);
//                      pieces outside keep the original strand.
// No annotation is ever DROPPED (a crossing feature yields ≥2 output features, so output
// counts are ≥ input counts), and `sequence` length is preserved (the map is a permutation).
//
// JOINED FEATURES (`locations`, e.g. an intron-containing CDS `join(100..200,300..400)`) cover
// their spans only, not the introns, and stay joined: untouched → returned as it is; fully inside
// → one feature, every span mirrored; crossing an edge → the part that kept its strand and the
// flipped part, each with its own spans as `locations`.

import { getReverseComplementSequenceString } from '@teselagen/sequence-utils'

// Minimal structural shape — deliberately loose so this works on OVE sequenceData
// AND on the SbdSeqData shape (see src/io/sbdBinary.ts). Unknown extra props are
// carried through untouched via the spread.
export interface Annotation {
  id?: string
  name?: string
  type?: string
  start: number // 0-based inclusive
  end: number // 0-based inclusive (may be < start for an origin-spanning feature)
  strand?: number // 1 forward, -1 reverse
  forward?: boolean
  locations?: { start: number; end: number }[]
  [key: string]: unknown
}

export interface RcSequenceData {
  sequence: string
  circular?: boolean
  features?: Annotation[]
  primers?: Annotation[]
  [key: string]: unknown
}

// Ordered list of absolute base positions covered by the flip region, in 5'->3'
// order. Non-wrapping: start..end. Origin-wrapping (end < start on circular):
// start..len-1 then 0..end. `L` is the region length.
function regionPositions(len: number, start: number, end: number): number[] {
  const out: number[] = []
  if (end >= start) {
    for (let p = start; p <= end; p++) out.push(p)
  } else {
    for (let p = start; p < len; p++) out.push(p)
    for (let p = 0; p <= end; p++) out.push(p)
  }
  return out
}

// Build the reflection map old-absolute-pos -> new-absolute-pos for positions
// inside the region (identity elsewhere). Reflection = reverse the region order:
// the base at region-order index j lands at region-order index L-1-j.
function buildPosMap(positions: number[]): Map<number, number> {
  const L = positions.length
  const map = new Map<number, number>()
  for (let j = 0; j < L; j++) map.set(positions[j], positions[L - 1 - j])
  return map
}

// The spans an annotation really covers, in the order the annotation lists them: its `locations`
// (a joined feature, `join(100..200,300..400)`: the exons, NOT the introns between them) or, for an
// ordinary annotation, its one span start..end.
function annotationSpans(ann: Annotation): { start: number; end: number }[] {
  return ann.locations && ann.locations.length > 1 ? ann.locations : [{ start: ann.start, end: ann.end }]
}

function readForward(ann: Annotation): boolean {
  if (typeof ann.forward === 'boolean') return ann.forward
  return ann.strand !== -1
}

interface Run {
  start: number
  end: number
  forward: boolean
  /** Index of the span (location) of the annotation this run came from. */
  span: number
}

// Remap one annotation through the reflection, preserving it in every case.
function remapAnnotation(
  ann: Annotation,
  posMap: Map<number, number>,
  regionSet: Set<number>,
  len: number,
  circular: boolean,
): Annotation[] {
  const spans = annotationSpans(ann)
  const joined = spans.length > 1
  const original = spans.map((s) => regionPositions(len, s.start, s.end))

  // An annotation with no base inside the flipped range is returned AS IT IS, `locations` included.
  // (It used to be rebuilt from its outer span like every other one, which deleted the `locations`
  // of every joined feature in the document, however far from the selection: an intron-containing
  // CDS became one continuous block. Whole-app review 22.11.2026.) For a joined feature "inside"
  // means inside one of its spans: a flip that lies within an intron does not touch it.
  if (!original.some((ps) => ps.some((p) => regionSet.has(p)))) return [{ ...ann }]

  // A SOURCE feature that contains the whole flipped range is returned as it is too. It says where a
  // stretch of the molecule comes from and has no direction: the stretch is the same after a flip
  // inside it. Treated like a gene, the full-length source every construct file carries was cut into
  // an outside piece and an inside piece with new ids, and the pieces of the hidden "synthetic DNA
  // construct" source appeared as full-length bars in all three maps (whole-app review 22.11.2026).
  if (!joined && String(ann.type ?? '').toLowerCase() === 'source') {
    const own = new Set(original[0])
    let containsRange = true
    for (const p of regionSet) {
      if (!own.has(p)) {
        containsRange = false
        break
      }
    }
    if (containsRange) return [{ ...ann }]
  }

  const origForward = readForward(ann)

  // Map each NEW position to its strand and to the span it belongs to: a base that was INSIDE the
  // flipped region moves onto the COMPLEMENTARY strand (FB-4b, 2026-07-15 — the reverse-complemented
  // piece is the opposite orientation of the original); a base outside keeps the original strand.
  const at = new Map<number, { forward: boolean; span: number }>()
  original.forEach((ps, span) => {
    for (const p of ps) {
      if (regionSet.has(p)) at.set(posMap.get(p) as number, { forward: !origForward, span })
      else at.set(p, { forward: origForward, span })
    }
  })
  const sorted = [...at.keys()].sort((a, b) => a - b)
  if (sorted.length === 0) return [{ ...ann }]

  // Group into runs of CONTIGUOUS positions that share the SAME strand and the same span.
  const runs: Run[] = []
  let rs = sorted[0]
  let prev = sorted[0]
  let cur = at.get(sorted[0]) as { forward: boolean; span: number }
  for (let i = 1; i < sorted.length; i++) {
    const p = sorted[i]
    const here = at.get(p) as { forward: boolean; span: number }
    if (p === prev + 1 && here.forward === cur.forward && here.span === cur.span) {
      prev = p
      continue
    }
    runs.push({ start: rs, end: prev, forward: cur.forward, span: cur.span })
    rs = p
    prev = p
    cur = here
  }
  runs.push({ start: rs, end: prev, forward: cur.forward, span: cur.span })

  // Circular: merge origin-adjacent runs (touching 0 and len-1) into one wrapping run
  // (start > end) — but only when they share a strand and a span.
  if (circular && runs.length > 1) {
    const first = runs[0]
    const last = runs[runs.length - 1]
    if (first.start === 0 && last.end === len - 1 && first.forward === last.forward && first.span === last.span) {
      runs.pop()
      runs.shift()
      runs.unshift({ start: last.start, end: first.end, forward: first.forward, span: first.span })
    }
  }

  if (!joined) {
    // FB-4: each run of an ordinary annotation is emitted as a SEPARATE, unconnected feature (not
    // one feature with join() locations); FB-4b: a run's strand may differ from the original, so a
    // feature straddling the flipped edge splits into an original-strand piece and a flipped one.
    const split = runs.length > 1
    return runs.map((r, i) => {
      const piece: Annotation = { ...ann, start: r.start, end: r.end, forward: r.forward, strand: r.forward ? 1 : -1 }
      delete piece.locations
      // Split pieces are independent features; give each a distinct id so OVE's id-keyed
      // collection doesn't collapse them back together.
      if (split) piece.id = ann.id ? `${ann.id}_p${i}` : undefined
      return piece
    })
  }

  // A JOINED feature stays joined. The part that kept its strand is one feature, the part that was
  // flipped is another (a feature fully inside the range is flipped as a whole and stays one), and
  // each keeps its spans as `locations`: every span mirrored, none filled in across an intron.
  const groups = [origForward, !origForward].map((forward) => runs.filter((r) => r.forward === forward)).filter((g) => g.length > 0)
  const split = groups.length > 1
  return groups.map((group, i) => {
    const ordered = inAnnotationOrder(group, len, circular && ann.start > ann.end)
    const piece: Annotation = {
      ...ann,
      start: ordered[0].start,
      end: ordered[ordered.length - 1].end,
      forward: group[0].forward,
      strand: group[0].forward ? 1 : -1,
    }
    if (ordered.length > 1) piece.locations = ordered.map((r) => ({ start: r.start, end: r.end }))
    else delete piece.locations
    if (split) piece.id = ann.id ? `${ann.id}_p${i}` : undefined
    return piece
  })
}

// The spans of one feature in the order a feature lists them: ascending. Only for a feature that
// spanned the origin before (`acrossOrigin`) the list starts after the largest gap between the
// spans, so a feature with spans on both sides of the origin still starts before it and ends after.
function inAnnotationOrder(runs: Run[], len: number, acrossOrigin: boolean): Run[] {
  const asc = [...runs].sort((a, b) => a.start - b.start)
  if (!acrossOrigin || asc.length < 2) return asc
  const reach = (r: Run) => (r.end >= r.start ? r.end : r.end + len)
  let cut = 0
  let widest = asc[0].start + len - reach(asc[asc.length - 1]) // the gap across the origin
  for (let i = 1; i < asc.length; i++) {
    const gap = asc[i].start - reach(asc[i - 1])
    if (gap > widest) {
      widest = gap
      cut = i
    }
  }
  return [...asc.slice(cut), ...asc.slice(0, cut)]
}

/**
 * Reverse-complement the base range [start, end] (0-based, INCLUSIVE) of a
 * sequenceData, returning a NEW sequenceData. The range may wrap the origin
 * (end < start) on a circular sequence. Length is preserved and NO annotation is
 * ever dropped (see the FEATURE-PRESERVATION MODEL note at the top of the file).
 *
 * @param sequenceData OVE-shaped `{ sequence, circular?, features?, primers? }`.
 * @param start 0-based inclusive start of the range to flip.
 * @param end   0-based inclusive end of the range to flip (may be < start on a
 *              circular sequence to wrap the origin).
 */
export function reverseComplementRange<T extends RcSequenceData>(
  sequenceData: T,
  start: number,
  end: number,
): T {
  const sequence = sequenceData.sequence ?? ''
  const len = sequence.length
  const circular = Boolean(sequenceData.circular)

  if (len === 0 || start < 0 || end < 0 || start >= len || end >= len) {
    return { ...sequenceData }
  }
  // A non-circular sequence cannot have a wrapping selection.
  if (end < start && !circular) {
    return { ...sequenceData }
  }

  const positions = regionPositions(len, start, end)
  const regionSet = new Set(positions)
  const posMap = buildPosMap(positions)

  // ── 1. Rewrite the bases: reflect + complement the region in place. ──────────
  const regionSeq = positions.map((p) => sequence[p]).join('')
  const rcRegion = getReverseComplementSequenceString(regionSeq)
  const chars = sequence.split('')
  for (let k = 0; k < positions.length; k++) chars[positions[k]] = rcRegion[k]
  const newSequence = chars.join('')

  // ── 2. Remap every feature and primer, dropping none. ────────────────────────
  const mapAll = (arr?: Annotation[]) =>
    arr?.flatMap((a) => remapAnnotation(a, posMap, regionSet, len, circular))

  const result: RcSequenceData = { ...sequenceData, sequence: newSequence }
  if (sequenceData.features) result.features = mapAll(sequenceData.features)
  if (sequenceData.primers) result.primers = mapAll(sequenceData.primers)
  return result as T
}
