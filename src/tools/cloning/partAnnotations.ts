// The annotations of the construct a part was cut out of, kept with the part. A part taken from a map is not just bases: it is a stretch of a
// construct that already says what its features and primers are, and the finished construct of a plan must say the same (nothing the original
// annotates may be lost on the way through a cloning plan). So the part carries, relative to its own first base, every feature of the source
// that lies in it; the product places them again at the part's position, turned round with the part when it was reverse complemented.
//
// A feature that reaches beyond the part is drawn up to the part's edge and marked `clipped`; a primer annotation that does is dropped: half
// a primer annotation is not a smaller truth (the same rule as copying a stretch of sequence and as the Golden Gate product).
//
// How a product writes such an annotation down is defined once, here (`productFeatureOf`): the Golden Gate product, the finished construct of a plan and the assembly
// map all put an annotation through the same steps and differ only in where they place it.
import { isPrimerAnnotation } from '../../map/annotations'
import { asOveArray } from '../../ove/collections'
import { clipToRange, clipToRangeWithEnds } from '../../util/rangeGeometry'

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

/**
 * Half a primer annotation is not a smaller truth: a primer annotation that a cut took a piece of is dropped, where a feature is drawn up to the edge and marked
 *. `whole`: the piece holds every base of the annotation. The one place that says so, for a part cut from its source (`annotationsInRange`), for the Golden Gate
 * product and for the assembly map.
 */
export function isHalfAPrimer(a: { kind?: string; type?: string }, whole: boolean): boolean {
  return !whole && isPrimerAnnotation(a)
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
      for (const span of clipToRangeWithEnds(start, end, range.start, range.end, seqLen)) {
        const whole = span.to - span.from === extent
        if (isHalfAPrimer({ kind, type }, whole)) continue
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
        // The piece begins at the annotation's first base or it does not, and ends at its last base or it does not (a piece that holds every base was not cut). A feature over the whole circle can run
        // on past its own end into its own start inside one piece (the part holds the feature's start strictly inside), which `clipToRangeWithEnds` counts round the feature (cc1b-08).
        // (An annotation of a linear sequence that OVE coerced to end at the length of the sequence goes on past the last base: the piece that reaches it was cut there.)
        const cutStart = span.cutStart
        const cutEnd = span.cutEnd || end >= seqLen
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

/**
 * One annotation of a part of `length` bases after the part is reverse complemented: positions mirrored, strand turned, a one-sided arrow turned with it, and the two
 * ends swapped that a cut took off. The Golden Gate product turns the annotations of a fragment that lies the other way round with this, the cloning parts with `reversedAnnotations`.
 */
export function reversedAnnotation(a: PartAnnotation, length: number): PartAnnotation {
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
}

/** The annotations of a part of `length` bases after the part is reverse complemented: each one turned (`reversedAnnotation`), in the order of the part. */
export function reversedAnnotations(list: PartAnnotation[], length: number): PartAnnotation[] {
  return list.map((a) => reversedAnnotation(a, length)).sort((a, b) => a.start - b.start || b.end - a.end)
}

/** An annotation of a part as a feature of a product document (the Golden Gate product, the finished construct of a plan, the assembly map). `locations`: the segments of a joined feature. */
export interface CarriedFeature {
  name: string
  type: string
  start: number
  end: number
  locations?: { start: number; end: number }[]
  strand: 1 | -1
  notes: Record<string, string[]>
}

/**
 * The feature of a product that an annotation of a part becomes, once the caller has found its place in the product (`place`: the product's coordinates; a joined annotation also its segments there).
 * Every product document does the same with it, so the steps are written once: the qualifiers of the annotation are carried over; where it has no /direction of its own, an arrowhead of two or of
 * none says so in /direction (`directionOfArrowhead`); a piece that a cut left of a longer annotation says so by a sign at its name and by a note (`markClipped`, `where` naming what the piece is
 * part of). `cut`: which ends were cut and how many bases of the annotation are shown, where a product cut it further than the part already was; by default what the part itself recorded.
 */
export function productFeatureOf(
  a: PartAnnotation,
  place: { start: number; end: number; locations?: { start: number; end: number }[] },
  where: 'part' | 'product',
  cut: Pick<ClipInfo, 'start' | 'end' | 'shown'> = { start: a.clippedStart, end: a.clippedEnd, shown: bpOf(a) },
): CarriedFeature {
  const qualifiers = { ...a.qualifiers }
  const arrow = directionOfArrowhead(a.arrowheadType)
  if (arrow && !qualifiers.direction) qualifiers.direction = arrow
  const marked = markClipped(a.name, qualifiers, { ...cut, total: a.fullLength ?? bpOf(a) }, where)
  return { name: marked.name, type: a.type, start: place.start, end: place.end, ...(place.locations ? { locations: place.locations } : {}), strand: a.strand, notes: marked.notes }
}
