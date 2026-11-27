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

export const DESIGN_VERSION = 1 as const

// RELATIVE orientation of a box (author decision 2026-07-15): boxes read relative to
// each other (some point →, some ←) — there is no design-wide/global direction. Carried
// in the model now so a future pass can draw orientation arrows and set the GenBank
// strand on export without a data migration; v1 renders plain rectangles regardless.
export type Direction = 'forward' | 'reverse' | 'none'

export interface DesignBox {
  id: string
  name: string
  length: number // ABSTRACT units (purely visual/relative, not bp, not px); clamped to >= MIN_BOX_LENGTH
  type?: string // high-level MODULE type (promoter/CDS/terminator/UTR/origin/tag/…) — drives colour later.
  // NOT primers/enzyme-sites/oligos: those are sequence-level details for the real editor, not here.
  direction?: Direction // relative-orientation arrow later; treated as 'none' when absent
  color?: string // optional explicit fill; else a by-index palette colour
  note?: string // optional free text
}

export interface Design {
  designVersion: typeof DESIGN_VERSION
  title: string
  boxes: DesignBox[] // ordered left-to-right
}
