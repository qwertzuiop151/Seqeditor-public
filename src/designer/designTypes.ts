// FB-18 Designer — data model for the abstract construct designer.
//
// A Design is a schematic, SEQUENCE-LESS sketch of a construct: an ordered row of
// named "boxes" laid out left-to-right. There is NO concrete DNA — a box's `length`
// is an ABSTRACT width unit (not bp, not px); on-screen width = length * pxPerUnit
// (pxPerUnit is view/zoom state, never saved). Deliberately independent of OVE (OVE
// is sequence-bound). See docs/plans/SeqEditor_Designer_Spec.md.
//
// Pure type declarations only — no runtime code — so the pure model helpers
// (designModel.ts) and the React component (DesignEditor.tsx) share one definition.
//
// Since issue #219 (29.11.2026) a block can also HOLD a real sequence (`part`): a stretch taken from a map, with the annotations of its source
// that lie in it. Its WIDTH stays the abstract `length` (relative, never bp); the sequence only changes what the block exports and hands over.
import type { PartTemplate } from '../tools/cloning/cloningTypes'
import type { PartAnnotation } from '../tools/cloning/partAnnotations'

export const DESIGN_VERSION = 1 as const

// RELATIVE orientation of a box (author decision 2026-07-15): boxes read relative to
// each other (some point →, some ←) — there is no design-wide/global direction. Carried
// in the model now so a future pass can draw orientation arrows and set the GenBank
// strand on export without a data migration; v1 renders plain rectangles regardless.
export type Direction = 'forward' | 'reverse' | 'none'

/**
 * The sequence a block holds: what "Add to Custom cloning" takes from a map (`addToAssembly.partOfRange`), without the part's name (the block has its own) and id.
 * The bases and the annotations are the stretch AS THE SOURCE MAP SHOWS IT (forward strand); a block with the orientation `reverse` uses the reverse
 * complement (`reversedPart`), in the export and in the hand-over alike, so the annotations are mirrored with it.
 */
export interface BlockPart {
  /** Upper case bases. */
  sequence: string
  /** Where it came from, as the part list words it ("pDC070: 120-980"). */
  source: string
  /** The name the range had on the map, where it was a feature, a primer or a part (absent for a plain selection). */
  feature?: string
  /** The construct it was taken from, the molecule a PCR of the part runs on. */
  template?: PartTemplate
  /** The features and primers of the source that lie in it, relative to its first base. */
  annotations?: PartAnnotation[]
}

export interface DesignBox {
  id: string
  name: string
  length: number // ABSTRACT units (purely visual/relative, not bp, not px); clamped to >= MIN_BOX_LENGTH
  type?: string // high-level MODULE type (promoter/CDS/terminator/UTR/origin/tag/…) — drives colour later.
  // NOT primers/enzyme-sites/oligos: those are sequence-level details for the real editor, not here.
  direction?: Direction // relative-orientation arrow later; treated as 'none' when absent
  color?: string // optional explicit fill; else a by-index palette colour
  note?: string // optional free text
  part?: BlockPart // the real sequence of the block, absent while the block is a placeholder (issue #219)
  /** Set where a block that holds a sequence is NOT written as a feature named after the block (the sequence's own annotation stands for it). Absent = written. */
  unmarked?: boolean
}

export interface Design {
  designVersion: typeof DESIGN_VERSION
  title: string
  boxes: DesignBox[] // ordered left-to-right
  /**
   * The setting "Annotate blocks" of the design: false where the blocks are NOT written as features named after them (the button turns every block, and a block filled later follows it); absent = on.
   * The switch of a single block (`unmarked`) is the exception to it.
   */
  annotateBlocks?: boolean
}
