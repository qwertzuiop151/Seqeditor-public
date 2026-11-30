// The construct that "Open as new construct" of the Codon window makes: the optimized coding sequence WITH the annotations of the construct it was read from (30.11.2026, his question on the window:
// "why is the annotation gone when one opens it as a new construct?"). It opened as a FASTA of the optimized bases, which has no place for an annotation, so the CDS it came from, and every feature and primer
// that lay in it, were lost. Nothing the original annotates may be lost on the way (the same rule as the product of a cloning plan), so the new construct carries them, at their new places.
//
// The new sequence is the CODING strand of the whole codons the optimizer read (`inputSequence`): the bases of the CDS in reading order, through its exons for a joined CDS and reverse complemented for a CDS on
// the minus strand. Each base of it came from one base of the construct (`positions`), and that is the only fact used here: an annotation of the construct is placed where its bases went. So the cases that
// differ in the construct (plus or minus strand, one range or the exons of a joined CDS, a selection across the origin, only a stretch of the CDS selected) are one mapping and not four.
//   - an annotation whose bases are all in the new sequence comes whole; a piece of one is drawn up to the edge and marked (`productFeatureOf`: `<name` / `name>` and the note "Partial annotation ...")
//   - a feature across the bases an intron took out says so in a note (they are not in the new sequence)
//   - a primer annotation is dropped where a piece of it is cut off, and where a base it covers was changed by the optimization (the oligo no longer pairs with it): half a primer annotation is not a smaller truth
//   - the CDS annotation the frame was read through keeps its qualifiers (the translation is the same: only synonymous codons changed) with `codon_start` 1, as the new sequence begins at a whole codon
import { asOveArray } from '../../ove/collections'
import { joinedSegmentsOf } from '../../util/featureSpans'
import { rangeLength } from '../../util/rangeGeometry'
import { toConstructPosition } from '../../util/readingFrame'
import type { ProductFeatureOut } from '../cloning/cloningProduct'
import { isHalfAPrimer, productFeatureOf, reversedAnnotation, type PartAnnotation } from '../cloning/partAnnotations'
import type { CodingWindow } from './codingWindow'

/** What the window keeps of the construct's annotations when it opens (the editor's own objects, as OVE holds them: an id-keyed object or an array). */
export interface SourceAnnotations {
  features?: unknown
  primers?: unknown
}

export interface OptimizedConstructInput {
  /** The name of the new construct. */
  name: string
  /** The optimizer's result: the coding-strand bases, as many as it read. */
  optimizedDna: string
  /** What the optimizer read (the same length): the bases before the optimization. */
  inputSequence: string
  selection: { start: number; end: number } | null
  /** Length of the construct the bases came from. */
  seqLen?: number
  /** The CDS the bases were read through: its strand, exons and codon_start. Absent: the selection read as it lies, plus strand. */
  coding?: CodingWindow
  annotations?: SourceAnnotations
}

export interface OptimizedConstruct {
  name: string
  sequence: string
  circular: false
  features: ProductFeatureOut[]
  /** The primer annotations that were not carried (a piece of one was cut off, or a base it covers was changed), by name: the window says so. */
  droppedPrimers: string[]
}

interface RawAnnotation {
  id?: unknown
  name?: unknown
  type?: unknown
  start?: unknown
  end?: unknown
  strand?: unknown
  forward?: unknown
  notes?: unknown
  arrowheadType?: unknown
  locations?: unknown
}

const containsPosition = (s: { start: number; end: number }, p: number): boolean => (s.start <= s.end ? p >= s.start && p <= s.end : p >= s.start || p <= s.end)

function qualifiersOf(notes: unknown): Record<string, string[]> {
  const out: Record<string, string[]> = {}
  if (!notes || typeof notes !== 'object') return out
  for (const [k, v] of Object.entries(notes as Record<string, unknown>)) {
    const values = (Array.isArray(v) ? v : [v]).filter((x) => x != null).map((x) => String(x))
    if (values.length) out[k] = values
  }
  return out
}

/** The construct position of each base of the optimizer's input, in the order of the input. */
export function positionsOfInput(input: Pick<OptimizedConstructInput, 'inputSequence' | 'selection' | 'seqLen' | 'coding'>): number[] {
  const n = input.inputSequence.length
  const out: number[] = []
  if (input.coding) {
    const seqLen = input.coding.sequence.length
    for (let i = 0; i < n; i++) out.push(toConstructPosition(input.coding.frame, seqLen, input.coding.from + i))
    return out
  }
  const seqLen = input.seqLen ?? 0
  const first = input.selection?.start ?? 0
  for (let i = 0; i < n; i++) out.push(seqLen > 0 ? (first + i) % seqLen : first + i)
  return out
}

export function optimizedConstructOf(input: OptimizedConstructInput): OptimizedConstruct {
  const { optimizedDna, inputSequence, coding } = input
  const seqLen = coding ? coding.sequence.length : (input.seqLen ?? 0)
  const forward = coding ? coding.frame.forward : true
  const positions = positionsOfInput(input)
  const features: ProductFeatureOut[] = []
  const droppedPrimers: string[] = []
  if (!input.annotations || seqLen <= 0) return { name: input.name, sequence: optimizedDna, circular: false, features, droppedPrimers }

  for (const [bucket, kind] of [[input.annotations.features, 'feature'], [input.annotations.primers, 'primer']] as const) {
    for (const raw of asOveArray<RawAnnotation>(bucket)) {
      const start = Number(raw.start)
      const end = Number(raw.end)
      if (!Number.isFinite(start) || !Number.isFinite(end)) continue
      const type = String(raw.type ?? (kind === 'primer' ? 'primer_bind' : 'misc_feature'))
      // the "source" feature spans the whole record and says nothing about a stretch of it
      if (type.toLowerCase() === 'source') continue
      const name = String(raw.name ?? '')
      // the bases the annotation is made of: those of its exons where it is joined, else the stretch from its first base to its last
      const exons = joinedSegmentsOf(raw.locations)
      const pieces = exons.length ? exons : [{ start, end }]
      const total = pieces.reduce((n, s) => n + rangeLength(s.start, s.end, seqLen), 0)
      // which bases of the stretch came from it, counted in the order of the PLUS strand (the rank of a base: its index in the input for a CDS on the plus strand, counted from the other end for one on the minus strand):
      // the annotation is placed there as it stands, and turned round as a whole (`reversedAnnotation`, the one place that turns one) when the new sequence is the reverse complement
      const covered: number[] = []
      for (let i = 0; i < positions.length; i++) if (pieces.some((s) => containsPosition(s, positions[i]))) covered.push(forward ? i : positions.length - 1 - i)
      covered.sort((a, b) => a - b)
      if (!covered.length) continue
      const whole = covered.length === total
      const coveredPositions = new Set(covered.map((rank) => positions[forward ? rank : positions.length - 1 - rank]))
      // the first and the last base of the annotation on the plus strand, and whether they are in the new sequence
      const firstIn = coveredPositions.has(start)
      const lastIn = coveredPositions.has(end)
      // an annotation of a primer: whole, and over bases that stayed as they were
      if (kind === 'primer') {
        const changed = covered.some((rank) => optimizedDna[forward ? rank : positions.length - 1 - rank] !== inputSequence[forward ? rank : positions.length - 1 - rank])
        if (isHalfAPrimer({ kind, type }, whole) || changed) {
          droppedPrimers.push(name || 'primer')
          continue
        }
      }
      // the runs of the stretch it covers (one run unless the exons of a joined feature are not next to each other in it)
      const runs: { start: number; end: number }[] = []
      for (const rank of covered) {
        const last = runs[runs.length - 1]
        if (last && last.end === rank - 1) last.end = rank
        else runs.push({ start: rank, end: rank })
      }
      const isFrameCds = !!coding && raw.id !== undefined && String(raw.id) === coding.frame.id
      const qualifiers = isFrameCds ? { ...qualifiersOf(raw.notes), codon_start: ['1'] } : qualifiersOf(raw.notes)
      const placed: PartAnnotation = {
        name,
        type,
        start: runs[0].start,
        end: runs[runs.length - 1].end,
        ...(runs.length > 1 ? { locations: runs } : {}),
        strand: raw.strand === -1 || raw.forward === false ? -1 : 1,
        qualifiers,
        arrowheadType: raw.arrowheadType ? String(raw.arrowheadType) : undefined,
        clipped: whole ? undefined : true,
        clippedStart: !firstIn || undefined,
        clippedEnd: !lastIn || undefined,
        fullLength: whole ? undefined : total,
      }
      const annotation = forward ? placed : reversedAnnotation(placed, positions.length)
      const carried = productFeatureOf(annotation, { start: annotation.start, end: annotation.end, ...(annotation.locations ? { locations: annotation.locations } : {}) }, 'product', {
        start: annotation.clippedStart,
        end: annotation.clippedEnd,
        shown: covered.length,
      })
      // bases of the original that lie between its ends and are not in the new sequence (the introns of a joined CDS): its ends are there, so no sign at the name, but the note says it
      if (!whole && !annotation.clippedStart && !annotation.clippedEnd) {
        carried.notes = { ...carried.notes, note: [...(carried.notes.note ?? []), `Partial annotation: ${covered.length} of ${total} bp are in this product; the bases between them (an intron) are not.`] }
      }
      features.push({ name: carried.name, type: carried.type, start: carried.start, end: carried.end, ...(carried.locations ? { locations: carried.locations } : {}), strand: carried.strand, notes: carried.notes })
    }
  }
  features.sort((a, b) => a.start - b.start || b.end - a.end)
  return { name: input.name, sequence: optimizedDna, circular: false, features, droppedPrimers }
}
