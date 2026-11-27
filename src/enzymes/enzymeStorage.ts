// localStorage-backed persistence for the enzyme workflow (BL-06).
//
// Three stores are involved:
//   * "customEnzymes"  (OVE-native) — { nameLower: Enzyme }. OVE's
//     getAdditionalEnzymesSelector auto-merges this into the enzyme universe on
//     every reload, so institute enzymes written here survive restarts and show
//     up in the filter dropdown + cut-site computation with NO prop wiring.
//   * "enzymeGroups"   (OVE-native) — { groupName: string[] }. Read by OVE's
//     window.getExistingEnzymeGroups(); lets a whole named set (e.g. the
//     institute list) be toggled at once in the cut-site filter.
//   * FILTER_KEY        (ours)      — FilterEntry[]. OVE keeps the displayed
//     cut-site set (filteredRestrictionEnzymes) in session-only redux; we
//     persist it here so it survives a reload ("extrem wichtig").

import type { Enzyme, EnzymesByName, EnzymeGroups, FilterEntry } from './enzymeTypes'
import { readJSON, writeJSON, removeKey } from '../util/localStore'

export const CUSTOM_ENZYMES_KEY = 'customEnzymes' // OVE-native
const ENZYME_GROUPS_KEY = 'enzymeGroups' // OVE-native
// v2 (2026-07-14): default changed to "show nothing". Bumping the key discards the
// old auto-persisted default (single + Type IIS) so existing installs start clean.
export const FILTER_KEY = 'seqeditor.enzymeFilter.v2' // ours
export const INSTITUTE_GROUP_NAME = 'Institute'

// ---- custom / institute enzymes (OVE-native "customEnzymes") ---------------

export function getCustomEnzymes(): EnzymesByName {
  return readJSON<EnzymesByName>(CUSTOM_ENZYMES_KEY, {})
}

function setCustomEnzymes(map: EnzymesByName): void {
  writeJSON(CUSTOM_ENZYMES_KEY, map)
}

/**
 * Merge a batch of enzymes into the persisted custom set (keyed by lower-cased
 * name). Returns the merged map.
 */
export function mergeCustomEnzymes(incoming: EnzymesByName): EnzymesByName {
  const merged: EnzymesByName = { ...getCustomEnzymes() }
  for (const enz of Object.values(incoming)) {
    if (!enz?.name) continue
    merged[enz.name.toLowerCase()] = enz
  }
  setCustomEnzymes(merged)
  return merged
}

// ---- enzyme groups (OVE-native "enzymeGroups") -----------------------------

export function getEnzymeGroups(): EnzymeGroups {
  return readJSON<EnzymeGroups>(ENZYME_GROUPS_KEY, {})
}

function setEnzymeGroups(groups: EnzymeGroups): void {
  writeJSON(ENZYME_GROUPS_KEY, groups)
}

/** Create/replace a named enzyme group (list of enzyme names). */
export function upsertEnzymeGroup(name: string, enzymeNames: string[]): EnzymeGroups {
  const groups = getEnzymeGroups()
  groups[name] = Array.from(new Set(enzymeNames))
  setEnzymeGroups(groups)
  return groups
}

// ---- displayed cut-site filter (ours) --------------------------------------

export function getStoredFilter(): FilterEntry[] | null {
  // null = "nothing stored" (distinct from an empty array, which OVE reads as "show all");
  // a non-array stored value also degrades to null.
  const parsed = readJSON<unknown>(FILTER_KEY, null)
  return Array.isArray(parsed) ? (parsed as FilterEntry[]) : null
}

export function setStoredFilter(entries: FilterEntry[]): void {
  writeJSON(FILTER_KEY, entries)
}

export function clearStoredFilter(): void {
  removeKey(FILTER_KEY)
}

export type { Enzyme, EnzymesByName, EnzymeGroups, FilterEntry }
