// Annotations of a construct re-expressed for a SLICE of it (the selected stretch a preview shows). Pure; used by SelectionSequenceView.
import { clipToRange } from '../util/rangeGeometry'

export type AnnotationBucket = Record<string, { id?: string; start?: number; end?: number; locations?: { start: number; end: number }[]; [k: string]: unknown }>

/**
 * Re-express one annotation bucket in SLICE coordinates, dropping what lies outside.
 *
 * A feature may show up as TWO pieces (both it and the selection can wrap the origin), so each piece
 * becomes its own entry with a suffixed id — OVE's buckets are id-keyed, and two entries sharing an id
 * would silently overwrite each other.
 *
 * THE SEGMENTS OF A JOINED FEATURE ARE CLIPPED TOO (whole-app review 22.11.2026). `locations` (the exons of `join(5000..5200,5900..6300)`)
 * used to be copied as they were, in construct coordinates, beside a start and end in slice coordinates. OVE then found them outside the
 * slice, reported "Annotations outside the sequence" and moved every segment to the last base, so the exons were drawn at the end of the
 * view and the real exon stretch as the thin intron line. Each segment is clipped like the feature itself and goes to the piece it lies
 * in; a piece left with fewer than two segments is an ordinary range and carries none.
 */
export function clipBucket(bucket: AnnotationBucket | undefined, start: number, end: number, seqLen: number): AnnotationBucket {
  const out: AnnotationBucket = {}
  for (const [id, ann] of Object.entries(bucket ?? {})) {
    if (typeof ann?.start !== 'number' || typeof ann?.end !== 'number') continue
    const spans = clipToRange(ann.start, ann.end, start, end, seqLen)
    const segments = (Array.isArray(ann.locations) ? ann.locations : [])
      .filter((l) => typeof l?.start === 'number' && typeof l?.end === 'number')
      .flatMap((l) => clipToRange(l.start, l.end, start, end, seqLen))
    spans.forEach((s, i) => {
      const pieceId = spans.length > 1 ? `${id}__p${i}` : id
      const { locations: _construct, ...rest } = ann
      const inPiece = segments
        .filter((seg) => seg.from >= s.from && seg.to <= s.to)
        .map((seg) => ({ start: seg.from, end: seg.to - 1 }))
        .sort((a, b) => a.start - b.start)
      // The piece runs from its first segment to its last: a selection that begins inside an intron shows the exon where its bases are,
      // not a bar over the intron. A piece that holds no segment at all (the selection lies inside an intron) keeps the clipped range.
      const from = inPiece.length ? inPiece[0].start : s.from
      const to = inPiece.length ? inPiece[inPiece.length - 1].end : s.to - 1
      out[pieceId] = { ...rest, id: pieceId, start: from, end: to, ...(inPiece.length > 1 ? { locations: inPiece } : {}) }
    })
  }
  return out
}
