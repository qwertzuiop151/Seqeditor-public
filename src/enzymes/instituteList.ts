// Institute enzyme-list loader (BL-06).
//
// The lab will upload its restriction-enzyme list. We accept several shapes so
// the author does not have to reformat:
//   * JSON array of enzyme objects   [{ name, site, topSnipOffset, ... }]
//   * JSON object map                { "BsaI": { site, ... }, ... }
//   * JSON array of names            ["BsaI", "EcoRI", ...]
//   * Plain text, one entry per line:
//       - "BsaI"                     (name only -> resolved from REBASE data)
//       - "MyEnz  GGTCTC  1  5"      (name, site, topSnip, bottomSnip; tab or
//                                     comma separated)
//     Blank lines and lines starting with '#' are ignored.
//
// Name-only entries are resolved to canonical definitions via sequence-utils;
// entries that carry a site are built as custom enzymes. Unresolved names are
// reported, never silently dropped.

import type { Enzyme, EnzymesByName } from './enzymeTypes'
import { isValidSite } from './bpsToRegex'
import { buildEnzyme, getKnownEnzyme } from './enzymeData'
import {
  INSTITUTE_GROUP_NAME,
  mergeCustomEnzymes,
  upsertEnzymeGroup,
} from './enzymeStorage'

export interface ParsedInstituteList {
  /** Successfully resolved/built enzymes, keyed by lower-cased name. */
  enzymes: EnzymesByName
  /** Canonical names that resolved. */
  resolvedNames: string[]
  /** Input tokens that could not be resolved to an enzyme. */
  unresolved: string[]
}

function resolveEntry(
  name: string,
  site?: string,
  topSnip?: number,
  bottomSnip?: number,
): Enzyme | undefined {
  const trimmed = name.trim()
  if (!trimmed) return undefined
  if (site && isValidSite(site)) {
    return buildEnzyme({
      name: trimmed,
      site,
      topSnipOffset: Number.isFinite(topSnip) ? (topSnip as number) : 0,
      bottomSnipOffset: Number.isFinite(bottomSnip) ? (bottomSnip as number) : 0,
    })
  }
  return getKnownEnzyme(trimmed)
}

function fromRawObject(raw: Record<string, unknown>): Enzyme | undefined {
  const name = typeof raw.name === 'string' ? raw.name : undefined
  const site = typeof raw.site === 'string' ? raw.site : undefined
  if (name && site && isValidSite(site) && raw.forwardRegex && raw.reverseRegex) {
    // Already a full enzyme object — trust it as-is.
    return {
      name,
      site: site.toLowerCase(),
      forwardRegex: String(raw.forwardRegex),
      reverseRegex: String(raw.reverseRegex),
      topSnipOffset: Number(raw.topSnipOffset) || 0,
      bottomSnipOffset: Number(raw.bottomSnipOffset) || 0,
      usForward: raw.usForward != null ? Number(raw.usForward) : undefined,
      usReverse: raw.usReverse != null ? Number(raw.usReverse) : undefined,
      isType2S: Boolean(raw.isType2S) || undefined,
      color: typeof raw.color === 'string' ? raw.color : undefined,
    }
  }
  if (name) {
    return resolveEntry(
      name,
      site,
      raw.topSnipOffset != null ? Number(raw.topSnipOffset) : undefined,
      raw.bottomSnipOffset != null ? Number(raw.bottomSnipOffset) : undefined,
    )
  }
  return undefined
}

/** Parse an institute list without touching storage (pure, testable). */
export function parseInstituteList(text: string): ParsedInstituteList {
  const enzymes: EnzymesByName = {}
  const resolvedNames: string[] = []
  const unresolved: string[] = []

  const add = (enz: Enzyme | undefined, token: string) => {
    if (enz) {
      enzymes[enz.name.toLowerCase()] = enz
      resolvedNames.push(enz.name)
    } else if (token.trim()) {
      unresolved.push(token.trim())
    }
  }

  const trimmed = text.trim()
  if (!trimmed) return { enzymes, resolvedNames, unresolved }

  // Try JSON first.
  let parsedJson: unknown
  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    try {
      parsedJson = JSON.parse(trimmed)
    } catch {
      parsedJson = undefined
    }
  }

  if (Array.isArray(parsedJson)) {
    for (const item of parsedJson) {
      if (typeof item === 'string') add(resolveEntry(item), item)
      else if (item && typeof item === 'object')
        add(fromRawObject(item as Record<string, unknown>), JSON.stringify(item))
    }
    return { enzymes, resolvedNames, unresolved }
  }

  if (parsedJson && typeof parsedJson === 'object') {
    for (const [key, val] of Object.entries(parsedJson as Record<string, unknown>)) {
      if (val && typeof val === 'object') {
        const raw = { name: key, ...(val as Record<string, unknown>) }
        add(fromRawObject(raw), key)
      } else {
        add(resolveEntry(key), key)
      }
    }
    return { enzymes, resolvedNames, unresolved }
  }

  // Plain text, line-oriented.
  for (const line of trimmed.split(/\r?\n/)) {
    const row = line.trim()
    if (!row || row.startsWith('#')) continue
    const cols = row.split(/[,\t]+/).map((c) => c.trim()).filter(Boolean)
    if (cols.length === 0) continue
    const [name, site, topStr, bottomStr] = cols
    add(resolveEntry(name, site, Number(topStr), Number(bottomStr)), name)
  }

  return { enzymes, resolvedNames, unresolved }
}

export interface InstituteLoadResult extends ParsedInstituteList {
  /** Number of enzymes now persisted in the custom-enzyme store. */
  added: number
}

/**
 * Parse an institute list AND persist it: merge into OVE's "customEnzymes"
 * store (auto-loaded on reload) and register an "Institute" enzyme group so the
 * whole set can be toggled in the cut-site filter.
 */
export function loadInstituteEnzymes(text: string): InstituteLoadResult {
  const parsed = parseInstituteList(text)
  const added = Object.keys(parsed.enzymes).length
  if (added > 0) {
    mergeCustomEnzymes(parsed.enzymes)
    upsertEnzymeGroup(INSTITUTE_GROUP_NAME, parsed.resolvedNames)
  }
  return { ...parsed, added }
}
