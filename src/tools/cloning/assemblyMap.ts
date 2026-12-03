// The assembly map of a plan: every PCR product of the plan in full (tails included), one after the other with a block of N after each, so
// that the last block closes the circle between the last product and the first (the assembly is a ring, and the document is saved as one). Nothing in it is the finished construct; it is the material of the reactions, so that the bases a primer
// ADDS to a part (clamp, recognition site, spacer, overhang) can be read off the sequence.
// Primers are annotated over their whole length with their sequence in the note, so the map holds everything the oligos are made of (the tiles of a part made by overlap extension too); and the
// annotations of the original plasmid travel onto each product at their place (issue #192), so the map says what every stretch is, not just
// what the reactions do to it. One bar marks where in the source a part came from; there is no whole-amplicon "PCR product" bar and no
// "fragment after digest" bar (issue #192: not necessary).
// Pure; the GenBank writer takes the result as it takes the product.
import { revComp } from '../../util/dna'
import { enzymeGeometry } from './enzymeGeometry'
import { primersOfAmplicon } from './ampliconPrimers'
import { overlapParties, tileLayoutOf } from './overlapExtensionLayout'
import { moleculeStretch, neighbourOwnBases, outerNonNative, partsOfStretch } from './originStretch'
import { oligoTailNote } from './cloningViewModel'
import type { CloningPlan, DesignedPrimer, PartSpan } from './cloningTypes'
import type { ProductFeatureOut } from './cloningProduct'
import { bpOf, isHalfAPrimer, productFeatureOf, type PartAnnotation } from './partAnnotations'
import { circSlice, mod } from '../../util/circular'
import { indicesOf } from '../../util/dna'

/** The N block between two PCR products: as long as the one between the two ends of a junction line, long enough to read as a break, short enough not to be noise. */
export const ASSEMBLY_MAP_SPACER = 10

export interface AssemblyMap {
  name: string
  sequence: string
  /** The assembly is a ring: the document says so in its metadata (LOCUS), and the last N block is the junction back to the first product. */
  circular: true
  features: ProductFeatureOut[]
}

/**
 * The span a PCR product was made from: one part, or (later stages of a plan) an arc of neighbouring parts, which the planners name by joining
 * the names of its parts with " + " (groupings.arcMolecule). An arc may run across the origin of the construct ([last, first]).
 */
function spanOfAmplicon(plan: CloningPlan, a: CloningPlan['amplicons'][number]): PartSpan | null {
  const own = plan.parts.find((p) => p.id === a.moleculeId)
  if (own) return own
  const n = plan.parts.length
  for (let from = 0; from < n; from++) {
    for (let len = 2; len <= n; len++) {
      const run = Array.from({ length: len }, (_, k) => plan.parts[(from + k) % n])
      if (run.map((p) => p.name).join(' + ') !== a.name) continue
      return {
        index: run[0].index,
        id: a.moleculeId,
        name: a.name,
        start: run[0].start,
        length: run.reduce((t, p) => t + p.length, 0),
        members: run.flatMap((p) => p.members ?? [{ id: p.id, name: p.name, start: p.start, length: p.length, carried: false }]),
      }
    }
  }
  return null
}

export function assemblyMapOfPlan(plan: CloningPlan, name: string, parts: { id: string; annotations?: PartAnnotation[] }[] = []): AssemblyMap {
  const features: ProductFeatureOut[] = []
  const pieces: string[] = []
  let at = 0
  const annotationsOf = new Map(parts.map((p) => [p.id, p.annotations ?? []]))

  plan.amplicons.forEach((a) => {
    const seq = a.sequence.toUpperCase()
    const o = at
    pieces.push(seq)
    at += seq.length
    // the N after every product, the last one included: it is the junction from the last product back to the first
    pieces.push('N'.repeat(ASSEMBLY_MAP_SPACER))
    at += ASSEMBLY_MAP_SPACER
    for (const { feature } of featuresOfAmplicon(plan, a, o, annotationsOf)) features.push(feature)
  })

  return { name, sequence: pieces.join(''), circular: true, features }
}

/** A feature of one PCR product and, for a primer bar, the oligo of the plan it was drawn from (so that a view can copy or rename the oligo by its bar). */
export interface AmpliconFeature {
  feature: ProductFeatureOut
  oligo?: DesignedPrimer
}

/**
 * Everything the assembly map says about ONE PCR product of the plan, the product starting at `o` of a document: the map puts the products one after the other, the row of a part made by overlap extension in the
 * window draws one product at 0 (overlapExtensionLine.ts). ONE definition, so that the row says what the map says.
 */
export function featuresOfAmplicon(plan: CloningPlan, a: CloningPlan['amplicons'][number], o: number, annotationsOf: ReadonlyMap<string, PartAnnotation[]>): AmpliconFeature[] {
  const out: AmpliconFeature[] = []
  const add = (f: ProductFeatureOut, oligo?: DesignedPrimer) => out.push({ feature: f, oligo })
  const seq = a.sequence.toUpperCase()
  const L = seq.length

  // the primers over their whole length: the 5' end of the forward one is the start of the product, the reverse one is its end
  const [fName, rName] = a.primers
  const { forward: fwd, reverse: rev } = primersOfAmplicon(plan, a)
  const placed: { name: string; start: number; end: number }[] = []
  const primerNotes = (p: NonNullable<typeof fwd>): Record<string, string[]> => ({
    note: [`${p.sequence.length} nt, 5' to 3': ${p.sequence}`, `${p.tail.length} nt tail, ${p.annealing.length} nt annealing part`],
  })
  if (fwd && seq.startsWith(fwd.sequence.toUpperCase())) {
    add({ name: fwd.name, type: 'PCR_primer', start: o, end: o + fwd.sequence.length - 1, strand: 1, notes: primerNotes(fwd) }, fwd)
    placed.push({ name: fwd.name, start: 0, end: fwd.sequence.length })
  }
  if (rev && seq.endsWith(revComp(rev.sequence.toUpperCase()))) {
    add({ name: rev.name, type: 'PCR_primer', start: o + L - rev.sequence.length, end: o + L - 1, strand: -1, notes: primerNotes(rev) }, rev)
    placed.push({ name: rev.name, start: L - rev.sequence.length, end: L })
  }

  // The tiles of a part made by overlap extension: the oligos that assemble it, each over its whole length on its strand, and the stretches that two neighbours of the chain share, the outer primers with their end tiles included (overlapExtensionLayout.ts). The outer
  // primers above are the primers of its PCR; the tiles are the oligos it is made of, and every oligo of the plan is annotated in the map.
  const layout = tileLayoutOf(plan, a)
  if (layout) {
    for (const t of layout.tiles) {
      const note = [`${t.oligo.sequence.length} nt, 5' to 3': ${t.oligo.sequence}`, `tile ${t.number} of ${t.of} of ${a.name}, ${t.strand === 1 ? 'top' : 'bottom'} strand (overlap extension)`]
      add({ name: t.oligo.name, type: 'PCR_primer', start: o + t.start, end: o + t.end, strand: t.strand, notes: { note } }, t.oligo)
    }
    for (const x of layout.overlaps) {
      add({ name: `${x.end - x.start + 1} nt overlap`, type: 'misc_feature', start: o + x.start, end: o + x.end, strand: 1, notes: { note: [`shared by ${overlapParties(x, layout.tiles.length)} of ${a.name}`] } })
    }
  }

  // which bases of the product belong to the molecule it was made from, and which a primer put there (a part's last bases can be missing from
  // its own product: see originStretch.ts)
  const span = spanOfAmplicon(plan, a)
  if (span) {
    const molecule = circSlice(plan.target, span.start, span.length).toUpperCase()
    // each end by the enzyme of ITS primer: in a one-pot tube the two ends of a product are cut by different enzymes
    const found = moleculeStretch(seq, molecule, outerNonNative(fwd, fwd?.enzyme), L - outerNonNative(rev, rev?.enzyme))
    if (found) {
      const { start, end, shift } = found
      // The annotations of the original plasmid, at their place in this product (issue #192). A member's annotations are relative to the
      // member's first base; the member lies at (m.start - span.start) in the molecule (counted round the construct, so a molecule across the
      // origin is right), the molecule at `shift` in the product. Only the portion actually in this product is drawn: a part's first or last
      // bases can be carried by a neighbour's primer (see originStretch.ts). A primer annotation that is cut is dropped: half a primer is not
      // a smaller truth. A member that is only a piece of a part (a part carried half on each neighbour) stands `from` bases into its part, so the part
      // starts that much before the piece, and the annotations of the part are cut to the bases of this product as for any part.
      const n = plan.target.length
      const restored: ProductFeatureOut[] = []
      for (const m of span.members ?? [{ id: span.id, name: span.name, start: span.start, length: span.length, carried: false }]) {
        const memRel = mod(m.start - span.start, n) - (m.from ?? 0)
        for (const an of annotationsOf.get(m.id) ?? []) {
          const at = o + shift + memRel
          const fs = at + an.start
          const fe = at + an.end
          const s = Math.max(fs, o + start)
          const e = Math.min(fe, o + end - 1)
          if (e < s) continue // the whole annotation is on bases a neighbour's primer carries, not in this product
          // this product holds every base of the annotation, or it holds a piece of it (a primer annotation that is cut is dropped)
          const whole = s === fs && e === fe
          if (isHalfAPrimer({ type: an.type }, whole)) continue
          // a joined feature: the exons that lie in this product; the feature runs from the first to the last of them, and with none of them here it is not in this product
          const exons = an.locations?.map((l) => ({ start: Math.max(at + l.start, o + start), end: Math.min(at + l.end, o + end - 1) })).filter((l) => l.end >= l.start)
          if (exons && !exons.length) continue
          const from = exons ? exons[0].start : s
          const to = exons ? exons[exons.length - 1].end : e
          // cut short by the part's own cut (an.clipped*) or by this product (s > fs, e < fe): the sign by the name and the note say so
          const cut = { start: an.clippedStart || s > fs, end: an.clippedEnd || e < fe, shown: exons ? bpOf({ start: from, end: to, locations: exons }) : e - s + 1 }
          restored.push(productFeatureOf(an, { start: from, end: to, locations: exons && exons.length > 1 ? exons : undefined }, 'product', cut))
        }
      }
      // The bar that marks where in the source this part came from (kept, issue #192). Where the part IS one of its own features (same name,
      // same stretch: it was taken from that feature) the feature is that bar, and a second one of the same name over it says nothing more
      // (the finished construct leaves it out for the same reason, cloningProduct.ts).
      if (!restored.some((f) => f.name === span.name && f.start === o + start && f.end === o + end - 1)) {
        add({ name: span.name, type: 'misc_feature', start: o + start, end: o + end - 1, strand: 1, notes: { note: [`${end - start} of the ${molecule.length} bp of ${span.name} are in this product`] } })
      }
      // Type IIS: the oligo can carry bases of the neighbouring part after the spacer (the overhang lies inside the neighbour): the last bases of the left neighbour in front, the first of the right one behind. They are
      // the construct's own bases, named after their part like the stretches of the oligo diagram, and only the rest (clamp, site, spacer) is "added".
      const target = plan.target.toUpperCase()
      const ownFront = fwd?.enzyme ? neighbourOwnBases(seq, target, start, start - outerNonNative(fwd, fwd.enzyme), span.start, true) : 0
      const ownBack = rev?.enzyme ? neighbourOwnBases(seq, target, end, L - end - outerNonNative(rev, rev.enzyme), span.start + span.length, false) : 0
      const named = (from: number, len: number, at: number) => partsOfStretch(plan.parts, from, len, n).map((s) => ({ name: `${s.name}, ${s.length} nt`, type: 'misc_feature', start: o + at + s.offset, end: o + at + s.offset + s.length - 1, strand: 1 as const, notes: { note: [oligoTailNote(s.length, s.name, false)] } }))
      const frontNamed = ownFront ? named(span.start - ownFront, ownFront, start - ownFront) : []
      const backNamed = ownBack ? named(span.start + span.length, ownBack, end) : []
      const front = frontNamed.length ? ownFront : 0
      const back = backNamed.length ? ownBack : 0
      if (start - front > 0) add({ name: `${start - front} nt added`, type: 'misc_feature', start: o, end: o + start - front - 1, strand: 1, notes: { note: [`not part of ${span.name}; from ${fName}`] } })
      for (const f of frontNamed) add(f)
      for (const f of backNamed) add(f)
      if (L - end - back > 0) add({ name: `${L - end - back} nt added`, type: 'misc_feature', start: o + end + back, end: o + L - 1, strand: 1, notes: { note: [`not part of ${span.name}; from ${rName}`] } })
      for (const f of restored) add(f)
    }
  }

  // Type IIS: the recognition sites, the overhangs they leave, and what is kept after the digest; of every enzyme the tails of this product carry
  // (one in a tube of one enzyme, two in a one-pot tube where the ends of a product are cut by different ones)
  const geometries = [...new Set([fwd?.enzyme, rev?.enzyme])].map((e) => (e ? enzymeGeometry(e) : null)).filter((g): g is NonNullable<typeof g> => !!g)
  for (const g of geometries) {
    const sl = g.site.length
    const fSites = indicesOf(seq, g.site)
    const rSites = indicesOf(seq, revComp(g.site))
    for (const p of fSites) add({ name: `${g.name} site`, type: 'misc_feature', start: o + p, end: o + p + sl - 1, strand: 1, notes: { note: [`recognition site of ${g.name}`] } })
    for (const q of rSites) add({ name: `${g.name} site`, type: 'misc_feature', start: o + q, end: o + q + sl - 1, strand: -1, notes: { note: [`recognition site of ${g.name}`] } })
    for (const p of fSites) {
      const cut = p + sl + g.spacerLen
      add({ name: `${seq.slice(cut, cut + g.overhangLen)} overhang`, type: 'misc_feature', start: o + cut, end: o + cut + g.overhangLen - 1, strand: 1, notes: { note: [`overhang left by ${g.name}`] } })
    }
    for (const q of rSites) {
      const cut = q - g.spacerLen - g.overhangLen
      if (cut < 0) continue
      add({ name: `${seq.slice(cut, cut + g.overhangLen)} overhang`, type: 'misc_feature', start: o + cut, end: o + cut + g.overhangLen - 1, strand: -1, notes: { note: [`overhang left by ${g.name}`] } })
    }
  }
  return out
}
