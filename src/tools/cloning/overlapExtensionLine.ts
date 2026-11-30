// The row of a part made by overlap extension in the junction area of the Custom cloning window (the real embedded sequence view, one row each like a junction): its PCR product with the outer
// primers, the tiles on their strands and the stretches that two neighbouring tiles share, and what the assembly map says about that product (the part, what the primers added to it, the recognition sites and
// overhangs, the annotations of the plasmid it was taken from). The features are those of the assembly map (assemblyMap.ts featuresOfAmplicon: ONE definition, #57), so the row says what the map says; here they
// get the colours and arrows of the junction rows. Pure.
import { APPEARANCE_PALETTE } from '../../editor/appearance'
import type { CloningPlan, DesignedPrimer, MadePart } from './cloningTypes'
import { featuresOfAmplicon } from './assemblyMap'
import { OLIGO_ROLE_COLOR } from './cloningViewModel'
import type { JunctionFeature, JunctionLine } from './junctionLine'
import type { PartAnnotation } from './partAnnotations'

/** The colour of a bar that is no oligo: by what it is, as the junction rows colour the stretches of an oligo. */
function colourOfStretch(name: string): string {
  if (/ site$/.test(name)) return OLIGO_ROLE_COLOR.site
  if (/ overhang$/.test(name)) return OLIGO_ROLE_COLOR.overhang
  if (/nt added$/.test(name)) return OLIGO_ROLE_COLOR.tail
  if (/nt overlap$/.test(name)) return OLIGO_ROLE_COLOR.overlap
  return OLIGO_ROLE_COLOR.template
}

/**
 * The row of `made` (a part made by overlap extension), or null where the plan holds no product of that part (it then has no row; nothing is drawn that the plan does not say). The line has the shape of a
 * junction line, so that the same view copies a clicked oligo whole and renames it (`primerAtRange`, `renamableOligoOfBar`).
 */
export function overlapExtensionLine(plan: CloningPlan, made: MadePart, parts: readonly { id: string; annotations?: PartAnnotation[] }[] = []): JunctionLine | null {
  if (made.mode !== 'overlap') return null
  const amplicon = plan.amplicons.find((a) => a.moleculeId === made.id)
  if (!amplicon) return null
  const annotationsOf = new Map(parts.map((p) => [p.id, p.annotations ?? []]))
  const features: Record<string, JunctionFeature> = {}
  const oligoOfBar: Record<string, DesignedPrimer> = {}
  featuresOfAmplicon(plan, amplicon, 0, annotationsOf).forEach(({ feature: f, oligo }, k) => {
    const id = `overlap-extension-${k}`
    const primer = f.type === 'PCR_primer'
    features[id] = {
      id,
      name: f.name,
      type: f.type,
      start: f.start,
      end: f.end,
      strand: f.strand,
      forward: f.strand === 1,
      color: primer ? (f.strand === 1 ? APPEARANCE_PALETTE.primerForward : APPEARANCE_PALETTE.primerReverse) : colourOfStretch(f.name),
      // one arrowhead on an oligo, at its 3' end: to the right for a top-strand oligo, to the left for a bottom-strand one
      arrowheadType: primer ? (f.strand === 1 ? 'TOP' : 'BOTTOM') : 'NONE',
      notes: f.notes,
    }
    if (oligo) oligoOfBar[id] = oligo
  })
  return { name: amplicon.name, sequence: amplicon.sequence.toUpperCase(), circular: false, features, ownBases: false, oligoOfBar }
}
