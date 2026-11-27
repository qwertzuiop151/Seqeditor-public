// The annotations of the construct a part was cut out of, kept with the part. A part taken from a map is not just bases: it is a stretch of a
// construct that already says what its features and primers are, and the finished construct of a plan must say the same (nothing the original
// annotates may be lost on the way through a cloning plan). So the part carries, relative to its own first base, every feature of the source
// that lies in it; the product places them again at the part's position, turned round with the part when it was reverse complemented.
//
// A feature that reaches beyond the part is drawn up to the part's edge and marked `clipped`; a primer annotation that does is dropped: half
// a primer annotation is not a smaller truth (the same rule as copying a stretch of sequence and as the Golden Gate product).
import { isPrimerAnnotation } from '../../map/annotations'
import { asOveArray } from '../../ove/collections'
import { clipToRange } from '../../util/rangeGeometry'

export interface PartAnnotation {
  name: string
  type: string
  /** 0-based, inclusive, relative to the part's first base; start <= end (a part is a stretch with a first and a last base). */
  start: number
  end: number
  /**
   * A joined feature (the exons of a CDS, `join(...)`): its segments that lie in the part, as start and end like the two above, in ascending
   * order; `start` and `end` are those of the first and the last of them. Absent for an ordinary range, and for a joined feature of which
   * only one segment is in the part (that segment is then the range).
   */
  locations?: { start: number; end: number }[]
  strand: 1 | -1
  /** The qualifiers of the original, key to values. */
  qualifiers: Record<string, string[]>
  /** `BOTH` or `NONE` where the original is drawn with two arrowheads or none (how the parser keeps /direction). */
  arrowheadType?: string
  /** The original reaches beyond the part, so this is the piece inside it. */
  clipped?: boolean
  /** The original goes on past the part's first base / past its last base (what `clipped` says, by side). */
  clippedStart?: boolean
  clippedEnd?: boolean
  /** Length of the original annotation, in bp. */
  fullLength?: number
}

/** The bases of an annotation: those of its segments where it is joined, else the stretch from its first to its last base. */
export const bpOf = (a: { start: number; end: number; locations?: { start: number; end: number }[] }): number =>
  a.locations?.length ? a.locations.reduce((sum, l) => sum + l.end - l.start + 1, 0) : a.end - a.start + 1

/** The ends of an annotation that a cut took off, and how much of it is left. */
export interface ClipInfo {
  start?: boolean
  end?: boolean
  shown: number
  total: number
}

/**
 * An annotation that only part of is drawn says so: the sign of GenBank's partial locations stands by its name, `<` where the original goes on past
 * the left end, `>` past the right end, and a note gives the numbers (12.11.2026, asked what a clipped feature should look like:
 * the sign AND the note). A whole annotation comes back as it was. `where` names what the cut piece is part of ('part' or 'product').
 */
export function markClipped(name: string, notes: Record<string, string[]>, c: ClipInfo, where: 'part' | 'product'): { name: string; notes: Record<string, string[]> } {
  if (!c.start && !c.end) return { name, notes }
  const past = c.start && c.end ? 'both its ends' : c.start ? 'its left end' : 'its right end'
  const note = `Partial annotation: ${c.shown} of ${c.total} bp are in this ${where}; the original continues past ${past}.`
  return { name: `${c.start ? '<' : ''}${name}${c.end ? '>' : ''}`, notes: { ...notes, note: [...(notes.note ?? []), note] } }
}

interface RawAnnotation {
  name?: unknown
  type?: unknown
  start?: unknown
  end?: unknown
  strand?: unknown
  forward?: unknown
  notes?: unknown
  arrowheadType?: unknown
  /** The segments of a joined feature, 0-based inclusive in the source's coordinates (how the parser and OVE keep `join(...)`). */
  locations?: unknown
}

/** The segments of a joined feature that can be read (two or more); none for an ordinary range. */
function segmentsOf(locations: unknown): { start: number; end: number }[] {
  if (!Array.isArray(locations)) return []
  const out = locations.map((l) => ({ start: Number((l as { start?: unknown })?.start), end: Number((l as { end?: unknown })?.end) })).filter((l) => Number.isFinite(l.start) && Number.isFinite(l.end))
  return out.length >= 2 ? out : []
}

function qualifiersOf(notes: unknown): Record<string, string[]> {
  const out: Record<string, string[]> = {}
  if (!notes || typeof notes !== 'object') return out
  for (const [k, v] of Object.entries(notes as Record<string, unknown>)) {
    const values = (Array.isArray(v) ? v : [v]).filter((x) => x != null).map((x) => String(x))
    if (values.length) out[k] = values
  }
  return out
}

/**
 * The annotations of `sequenceData` (features and primers) that lie in the range [start, end] (0-based inclusive; start > end is a range across the
 * origin of a circular source), relative to the range's first base.
 */
export function annotationsInRange(sequenceData: unknown, range: { start: number; end: number }, seqLen: number): PartAnnotation[] {
  const sd = (sequenceData ?? {}) as { features?: unknown; primers?: unknown }
  const out: PartAnnotation[] = []
  for (const [bucket, kind] of [[sd.features, 'feature'], [sd.primers, 'primer']] as const) {
    for (const raw of asOveArray<RawAnnotation>(bucket)) {
      const start = Number(raw.start)
      const end = Number(raw.end)
      if (!Number.isFinite(start) || !Number.isFinite(end)) continue
      const type = String(raw.type ?? (kind === 'primer' ? 'primer_bind' : 'misc_feature'))
      // the "source" feature spans the whole record and says nothing about a part of it
      if (type.toLowerCase() === 'source') continue
      // from the first base to the last (the introns of a joined feature included), and the bases the annotation is made of (those of its exons where it is joined)
      const extent = end >= start ? end - start + 1 : seqLen - start + end + 1
      const exons = segmentsOf(raw.locations)
      const length = exons.length ? exons.reduce((sum, e) => sum + (e.end >= e.start ? e.end - e.start + 1 : seqLen - e.start + e.end + 1), 0) : extent
      const exonSpans = exons.flatMap((e) => clipToRange(e.start, e.end, range.start, range.end, seqLen))
      // where the annotation begins, counted from the range's first base (round the circle: a feature that begins before the range is far on)
      const first = (((start - range.start) % seqLen) + seqLen) % seqLen
      for (const span of clipToRange(start, end, range.start, range.end, seqLen)) {
        const whole = span.to - span.from === extent
        if (!whole && isPrimerAnnotation({ kind, type })) continue
        // A joined feature: the exons that lie in this piece. The piece runs from the first to the last of them (the bases between the range's edge and
        // an exon are no part of the feature), and a piece that holds none (the range lies in an intron) holds nothing of the feature.
        let from = span.from
        let to = span.to
        let locations: { start: number; end: number }[] | undefined
        if (exons.length) {
          const inside = exonSpans.filter((e) => e.from >= span.from && e.to <= span.to).map((e) => ({ start: e.from, end: e.to - 1 })).sort((a, b) => a.start - b.start)
          if (!inside.length) continue
          from = inside[0].start
          to = inside[inside.length - 1].end + 1
          if (inside.length > 1) locations = inside
        }
        // how far into the annotation the piece begins: 0 where the annotation itself begins inside the range
        const into = span.from >= first ? span.from - first : span.from + seqLen - first
        // The piece begins at the annotation's first base or it does not, and ends at its last base or it does not. A feature over the whole circle can run on past its own
        // end into its own start inside one piece (the part holds the feature's start strictly inside), so the place of the piece's end is counted round the feature (cc1b-08).
        const cutStart = !whole && into % extent !== 0
        const cutEnd = !whole && (into + (span.to - span.from)) % extent !== 0
        out.push({
          name: String(raw.name ?? ''),
          type,
          start: from,
          end: to - 1,
          ...(locations ? { locations } : {}),
          strand: raw.strand === -1 || raw.forward === false ? -1 : 1,
          qualifiers: qualifiersOf(raw.notes),
          arrowheadType: raw.arrowheadType ? String(raw.arrowheadType) : undefined,
          clipped: whole ? undefined : true,
          clippedStart: cutStart ? true : undefined,
          clippedEnd: cutEnd ? true : undefined,
          fullLength: whole ? undefined : length,
        })
      }
    }
  }
  out.sort((a, b) => a.start - b.start || b.end - a.end)
  return out
}

const MIRROR: Record<string, string> = { LEFT: 'RIGHT', RIGHT: 'LEFT' }

/** The qualifiers of an annotation that is turned round: a one-sided /direction arrow turns with it (LEFT and RIGHT swap; BOTH and NONE do not). */
export function mirroredQualifiers(q: Record<string, string[]>): Record<string, string[]> {
  const direction = q.direction
  return direction ? { ...q, direction: direction.map((d) => MIRROR[d.trim().toUpperCase()] ?? d) } : q
}

/**
 * The /direction qualifier a part annotation's arrowhead stands for. Two arrowheads or none are a statement (BOTH, NONE: what the parser keeps of /direction); one arrowhead along the
 * strand (TOP, BOTTOM: what OVE's own dialog leaves on every feature it saves) is the default and says nothing, as the app's own writer (io/reconcileDirection.ts) writes none for it.
 */
export function directionOfArrowhead(arrowheadType: string | undefined): string[] | undefined {
  const a = arrowheadType?.trim().toUpperCase()
  return a === 'BOTH' || a === 'NONE' ? [a] : undefined
}

/** The annotations of a part of `length` bases after the part is reverse complemented: positions mirrored, strand turned, a one-sided arrow turned with it. */
export function reversedAnnotations(list: PartAnnotation[], length: number): PartAnnotation[] {
  return list
    .map((a): PartAnnotation => {
      return {
        ...a,
        start: length - 1 - a.end,
        end: length - 1 - a.start,
        ...(a.locations ? { locations: a.locations.map((l) => ({ start: length - 1 - l.end, end: length - 1 - l.start })).sort((x, y) => x.start - y.start) } : {}),
        strand: a.strand === 1 ? -1 : 1,
        qualifiers: mirroredQualifiers(a.qualifiers),
        clippedStart: a.clippedEnd,
        clippedEnd: a.clippedStart,
      }
    })
    .sort((a, b) => a.start - b.start || b.end - a.end)
}
