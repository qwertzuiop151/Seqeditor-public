// What the sequence view under the blocks of a Designer window shows for the selected block that holds a sequence (issue #219, 29.11.2026): the block's bases AS THE DESIGN USES THEM (the reverse
// complement where the block is reversed: the same bases Export GenBank writes and Send to Custom cloning hands over) with the annotations of the part's source that lie in it, mirrored with them.
// Pure: OVE's sequence data in the shape the embedded view takes (enzymes/EmbeddedSequenceView.tsx), no React and no store, so it is tested without a window.
import { APPEARANCE_PALETTE } from '../editor/appearance'
import { productFeatureOf } from '../tools/cloning/partAnnotations'
import { blockPartInDesign } from './blockPart'
import type { DesignBox } from './designTypes'

interface ViewAnnotation {
  id: string
  name: string
  type: string
  start: number
  end: number
  strand: 1 | -1
  forward: boolean
  locations?: { start: number; end: number }[]
  notes: Record<string, string[]>
  color?: string
}

export interface BlockSequenceData {
  name: string
  sequence: string
  circular: false
  features: ViewAnnotation[]
  primers: ViewAnnotation[]
}

/** The primers of a part are annotations of a primer type (primer_bind, PCR_primer): the view draws them in its primer track, in the colours of the app's maps. */
const isPrimerType = (type: string): boolean => /primer/i.test(type)

/** The data of the view of `box`, or null for a block that holds no sequence (nothing is shown for it). */
export function blockSequenceData(box: DesignBox): BlockSequenceData | null {
  const held = blockPartInDesign(box)
  if (!held) return null
  const features: ViewAnnotation[] = []
  const primers: ViewAnnotation[] = []
  held.annotations.forEach((a, i) => {
    // the one function every product writes an annotation through: the sign of a cut annotation, its notes, the /direction of two arrowheads or none
    const f = productFeatureOf(a, { start: a.start, end: a.end, locations: a.locations }, 'part')
    const shown: ViewAnnotation = {
      id: `block-annotation-${i}`,
      name: f.name,
      type: f.type,
      start: f.start,
      end: f.end,
      strand: f.strand,
      forward: f.strand !== -1,
      ...(f.locations ? { locations: f.locations } : {}),
      notes: f.notes,
    }
    if (isPrimerType(f.type)) primers.push({ ...shown, color: f.strand === -1 ? APPEARANCE_PALETTE.primerReverse : APPEARANCE_PALETTE.primerForward })
    else features.push(shown)
  })
  return { name: box.name, sequence: held.sequence, circular: false, features, primers }
}
