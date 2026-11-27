// Mirror of OVE's `specialCutsiteFilterOptions` (index.es.js) so the enzyme
// panel, the persisted default, and the storage layer do not need to import the
// (CSS-heavy) OVE bundle. Values MUST match OVE exactly — the `value` field is
// what OVE's filteredCutsitesSelector keys on.

import type { FilterEntry } from './enzymeTypes'

export const SPECIAL_FILTERS = {
  /** Show cut sites for ALL Type IIS enzymes (BsaI, BbsI, BsmBI, SapI, ...). */
  type2s: { value: 'type2s', label: 'Type IIS Enzymes', isSpecialGroup: true },
  /** Enzymes that cut exactly once (OVE's stock default). */
  single: { value: 'single', label: 'Single cutters', cutsThisManyTimes: 1 },
  double: { value: 'double', label: 'Double cutters', cutsThisManyTimes: 2 },
  triple: { value: 'triple', label: 'Triple cutters', cutsThisManyTimes: 3 },
} as const satisfies Record<string, FilterEntry>

export type SpecialFilterKey = keyof typeof SPECIAL_FILTERS

/**
 * Default displayed cut-site set when the user has never chosen one.
 *
 * EMPTY by author decision (2026-07-14): NO cut sites are shown until the user
 * explicitly ticks enzymes (or a special group) in the Enzyme panel. An empty
 * real set is applied through the NONE sentinel (see enzymeFilterController), so
 * it means "show nothing" — NOT OVE's "empty ⇒ show all". (A prior default of
 * single-cutters + Type IIS was rejected: the author wants a clean map by
 * default and opts into cut sites deliberately.)
 */
export const DEFAULT_FILTER: FilterEntry[] = []
