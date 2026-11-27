// The data for the live view of one primer pair in "Find PCR primers": EXACTLY the stretch of the construct the product copies, from the first base of the forward
// primer to the last base of the reverse primer (nothing beyond, 03.11.2026: a map that runs past the primers in use makes no
// sense and only confuses), the annotations the user's own map shows in that stretch, the two primers of the pair, and the selected region as the selection.
// It is handed to the REAL OVE Sequence View (enzymes/EmbeddedSequenceView.tsx) under an editor name of its own (an embedded view is the real
// component, never a drawing that looks like it); nothing here touches the window the region was selected in. Pure, so it is tested.
import { asOveArray } from '../../ove/collections'
import { APPEARANCE_PALETTE } from '../../editor/appearance'
import { isReverse, trackIsOn } from '../../map/annotations'
import type { AnnotationVisibility } from '../../map/useMapData'
import { selectedBases } from '../../util/rangeGeometry'
import { clipBucket, type AnnotationBucket } from '../../enzymes/clipAnnotations'
import { flanksOf, primerLabel, productExtent, type RegionPair } from './primersForRegion'

interface Ann {
  id?: string
  name?: string
  type?: string
  start?: number
  end?: number
  strand?: number
  forward?: boolean
  color?: string
  [key: string]: unknown
}

export interface PairMapInput {
  /** The construct the region was selected in. */
  sequence: string
  /** Its annotations as the editor holds them (id-keyed objects or arrays) and which of them the user's map hides. */
  features: unknown
  primers: unknown
  visibility?: AnnotationVisibility
  region: { start: number; end: number }
  pair: RegionPair
}

export interface PairMap {
  /** OVE's sequence data of the stretch: linear, 0-based from the first base shown. */
  sequenceData: { name: string; sequence: string; circular: false; features: Ann[]; primers: Ann[] }
  /** The selected region in the coordinates of that stretch. */
  region: { start: number; end: number }
  /** Template bases the product reaches before and after the region. */
  before: number
  after: number
}

export function buildPairMap(input: PairMapInput): PairMap {
  const { sequence, region, pair } = input
  const N = sequence.length
  const mod = (a: number) => ((a % N) + N) % N
  const f = pair.fwdHit
  const r = pair.revHit

  // the stretch the product copies; a product as long as the molecule (the 3' ends crossed) is the whole molecule, starting at the first primer
  const start = f.start
  const len = Math.min(N, productExtent(f, r, N))
  const end = mod(start + len - 1)
  const toSlice = (pos: number) => mod(pos - start)

  // What the user's map hides: the TRACK switches of the display options (Features, Primers) as well as the single annotations and the types, the rule of every map
  // (trackIsOn, applyVisibility). The pair's own primers are the pair and are drawn whatever the source window's primers track says.
  const vis = input.visibility ?? {}
  const shown = (a: Ann, isPrimer: boolean): boolean =>
    isPrimer
      ? trackIsOn(vis, 'primers') && !vis.primerIndividualToHide?.[a.id ?? '']
      : trackIsOn(vis, 'features') && !vis.featureIndividualToHide?.[a.id ?? ''] && !vis.featureTypesToHide?.[a.type ?? '']

  // the pair's own primers, over the bases they anneal with
  const fwdSpan = { start: toSlice(f.start), end: toSlice(f.end) }
  const revSpan = { start: toSlice(r.start), end: toSlice(r.end) }
  const sameAs = (a: Ann, forward: boolean, span: { start: number; end: number }) => !isReverse(a) === forward && a.start === span.start && a.end === span.end

  // The annotations the user's map shows, re-expressed in the coordinates of the stretch by the one function every embedded view uses (clipBucket): it clips the
  // SEGMENTS of a joined feature (`locations`, the exons of a join(...)) as well, which a copy of start and end alone left in construct coordinates, so OVE found
  // them outside the stretch, said so in a toast for every pair chosen, and drew every segment on the last base (review finding pcr1-02).
  const clip = (coll: unknown, isPrimer: boolean): Ann[] => {
    const bucket: AnnotationBucket = {}
    asOveArray<Ann>(coll).forEach((a, i) => {
      if (typeof a.start === 'number' && typeof a.end === 'number' && shown(a, isPrimer)) bucket[a.id ?? `a${i}`] = a
    })
    return Object.values(clipBucket(bucket, start, end, N)) as Ann[]
  }
  // An annotation of the user's map that is exactly one of the pair's primers would be drawn twice.
  const keep = (a: Ann) => !sameAs(a, true, fwdSpan) && !sameAs(a, false, revSpan)
  const features = clip(input.features, false).filter((a) => !(String(a.type ?? '').toLowerCase().includes('primer') && !keep(a)))
  const primers = clip(input.primers, true).filter(keep)

  // The pair's own primers go through the same clipper, from the bases they anneal with in CONSTRUCT coordinates: when the 3' ends have crossed the stretch is the
  // whole molecule starting at the forward primer, and a reverse primer that begins before that start lies across the seam of the stretch. As one range with
  // start > end on a LINEAR stretch OVE ends it at the end of the sequence, and the part of the primer after the seam carried no bar (review finding pcr1-03); the clipper
  // gives it as two pieces (`pair-reverse__p0`, `pair-reverse__p1`), each an ordinary range.
  const ownPrimers: AnnotationBucket = {
    'pair-forward': { id: 'pair-forward', name: primerLabel(pair.fwd), type: 'primer_bind', start: f.start, end: f.end, strand: 1, forward: true, color: APPEARANCE_PALETTE.primerForward, notes: { sequence: [pair.fwd.sequence] } },
    'pair-reverse': { id: 'pair-reverse', name: primerLabel(pair.rev), type: 'primer_bind', start: r.start, end: r.end, strand: -1, forward: false, color: APPEARANCE_PALETTE.primerReverse, notes: { sequence: [pair.rev.sequence] } },
  }
  primers.push(...(Object.values(clipBucket(ownPrimers, start, end, N)) as Ann[]))

  const regionStart = toSlice(region.start)
  const regionEnd = toSlice(region.end)
  return {
    sequenceData: { name: 'PCR product', sequence: selectedBases(sequence, { start, end }), circular: false, features, primers },
    // a product as long as the molecule can carry the region across its own seam; the first piece is shown then
    region: { start: regionStart, end: regionEnd >= regionStart ? regionEnd : len - 1 },
    ...flanksOf(f, r, region, N),
  }
}
