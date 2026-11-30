// The finished construct of a plan as a document: its sequence, one annotation per part and one per junction (the overhang or the
// overlap, with the enzyme), and the oligos of the plan as primers where their 3' end anneals (the same matcher and the same type,
// PCR_primer, as the Annotate primers route). Ready for the GenBank writer; pure.
import { matchOligos, type Oligo } from '../../io/oligoMatch'
import type { CloningPlan } from './cloningTypes'
import { productFeatureOf, type PartAnnotation } from './partAnnotations'

export interface ProductFeatureOut {
  name: string
  type: string
  /** 0-based inclusive; end < start when the feature spans the origin. */
  start: number
  end: number
  /** A joined feature (the exons of a CDS): its segments, 0-based inclusive, in ascending order; `start` and `end` are those of the first and the last. The GenBank writer makes `join(...)` of them. */
  locations?: { start: number; end: number }[]
  strand: 1 | -1
  notes: Record<string, string[]>
}

export interface PlanProduct {
  name: string
  sequence: string
  circular: true
  features: ProductFeatureOut[]
}

/** Shortest 3' stretch that makes an oligo a primer of the product (the same floor the existing-oligo search uses). */
const MIN_PRIMER_ANCHOR = 18

export function productOfPlan(plan: CloningPlan, name: string, primers: Oligo[] = [], parts: { id: string; annotations?: PartAnnotation[]; unmarked?: boolean }[] = []): PlanProduct {
  const n = plan.target.length
  const features: ProductFeatureOut[] = []
  // one annotation per part of the user's list (a short part carried in a primer is a part too, with its own place in the construct)
  let partNo = 0
  for (const span of plan.parts) {
    for (const m of span.members ?? [{ id: span.id, name: span.name, start: span.start, length: span.length, carried: false }]) {
      // a part carried half on each neighbour is two members: the part is written once, from its first piece, over its whole length (the second piece lies right behind the first)
      if (m.from) continue
      partNo++
      const length = m.whole ?? m.length
      // the number of the part in the list the user made (a plan that starts at another part than the list does, round the origin, counts its molecules from that part)
      const inList = parts.findIndex((x) => x.id === m.id) + 1
      // A part taken from a feature IS that feature (same name, whole extent) and the feature travels with it, so the part is already marked:
      // a second bar of the same name over it would say nothing more, on the Sequence Map as little as on the Circular and the Linear one.
      // A part of a design block that was marked "not annotated" is not written as a feature of its own either: its source's annotation stands for it.
      if (parts.find((x) => x.id === m.id)?.unmarked) continue
      if ((parts.find((x) => x.id === m.id)?.annotations ?? []).some((a) => a.name === m.name && a.start === 0 && a.end === length - 1)) continue
      features.push({ name: m.name, type: 'misc_feature', start: m.start % n, end: (m.start + length - 1) % n, strand: 1, notes: { note: [`part ${inList || partNo} of the assembly, ${length} bp`] } })
    }
  }
  // What the originals annotate stays annotated: every feature and primer of a part's source that lies in the part, at the part's place in the
  // construct (a part is a member of a molecule: a short part carried in a primer has its place there too; a part carried half on each neighbour is placed once, from its first piece).
  for (const span of plan.parts) {
    for (const m of span.members ?? []) {
      if (m.from) continue
      for (const a of parts.find((x) => x.id === m.id)?.annotations ?? []) {
        const exons = a.locations?.map((l) => ({ start: (m.start + l.start) % n, end: (m.start + l.end) % n }))
        features.push(productFeatureOf(a, { start: (m.start + a.start) % n, end: (m.start + a.end) % n, locations: exons }, 'part'))
      }
    }
  }
  for (const j of plan.junctions) {
    const len = j.sequence.length
    const label = j.kind === 'overhang' ? `${j.sequence} overhang` : `${len} nt overlap`
    features.push({
      name: label,
      type: 'misc_feature',
      start: j.start % n,
      end: (j.start + len - 1) % n,
      strand: 1,
      notes: { note: [`${j.kind} between ${j.leftPart} and ${j.rightPart}${j.enzyme ? `, ${j.enzyme}` : ''}`] },
    })
  }
  if (primers.length) {
    const sequenceOf = new Map(primers.map((o) => [o.name, o.sequence.toUpperCase()]))
    for (const h of matchOligos(plan.target, true, primers, { mode: 'anchored3', minAnchor: MIN_PRIMER_ANCHOR }).hits) {
      features.push({
        name: h.name,
        type: 'PCR_primer',
        start: h.start,
        end: h.end,
        strand: h.strand,
        notes: { note: [`${h.matchLen} of ${h.oligoLen} nt anneal to the finished construct`, `sequence, 5' to 3': ${sequenceOf.get(h.name) ?? ''}`] },
      })
    }
  }
  return { name, sequence: plan.target, circular: true, features }
}
