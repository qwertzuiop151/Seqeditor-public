// Shared TypeScript types for the restriction-enzyme workflow (BL-06).
//
// These mirror the enzyme object shape that @teselagen/ove and
// @teselagen/sequence-utils use internally (verified against the OVE bundle's
// CreateCustomEnzyme builder and sequence-utils' aliasedEnzymesByName). Keeping
// them here lets the pure logic modules stay decoupled from the (CSS-heavy) OVE
// bundle so they remain unit-testable in a plain node vitest environment.

/** A restriction enzyme as OVE/sequence-utils represent it. */
export interface Enzyme {
  /** Canonical display name, e.g. "BsaI". */
  name: string
  /** Recognition sequence, lower-case IUPAC, e.g. "ggtctc". */
  site: string
  /** Regex (string form) matching the top strand. */
  forwardRegex: string
  /** Regex (string form) matching the bottom strand. */
  reverseRegex: string
  /** Top-strand cut offset relative to the recognition site. */
  topSnipOffset: number
  /** Bottom-strand cut offset relative to the recognition site. */
  bottomSnipOffset: number
  /** Upstream forward distance (Type IIS enzymes cut outside their site). */
  usForward?: number
  /** Upstream reverse distance. */
  usReverse?: number
  /** OVE cutType (1 = cuts outside the recognition site). */
  cutType?: number
  /** True for Type IIS enzymes (BsaI, BbsI, ...). */
  isType2S?: boolean
  /** Optional display colour. */
  color?: string
  /** Known aliases from REBASE (isoschizomers). */
  aliases?: string[]
}

/** A map keyed by lower-cased enzyme name, as OVE stores enzyme collections. */
export type EnzymesByName = Record<string, Enzyme>

/**
 * A single entry in OVE's `filteredRestrictionEnzymes` array (the "Filter Cut
 * Sites" set). Either a special group (single/double/triple/type2s) or an
 * individual enzyme reference. Only `value` is load-bearing for OVE's cut-site
 * selector; `label` drives display.
 */
export interface FilterEntry {
  value: string
  label: string
  cutsThisManyTimes?: number
  isSpecialGroup?: boolean
  isHidden?: boolean
}

/** OVE's native enzyme-group store shape (localStorage "enzymeGroups"). */
export type EnzymeGroups = Record<string, string[]>
