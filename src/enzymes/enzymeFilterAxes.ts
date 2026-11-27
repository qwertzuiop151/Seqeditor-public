// issue #47 round 3 — the filter model for "Enzymes cutting here…".
//
// The complaint about the first cut of this dialog: it threw every enzyme that cuts in the
// selection at you with no way to narrow it down: two enzymes chosen, and they
// cut five times somewhere in the whole construct. Colour-coding the cut count was too subtle
// and, worse, not actionable: you could see it but not filter on it.
//
// So filtering runs on FOUR independent axes, each of which answers a real question when you are
// picking an enzyme to cut with:
//   totalCuts   — does it linearise cleanly, or shred the plasmid?
//   cutsInRange — one cut into the region, or two to excise a fragment?
//   ends        — blunt / 5' overhang / 3' overhang decides the ligation strategy
//   siteLength  — a rough handle on how often it will cut at all; Type IIS is its own category
// plus a restriction to the user's own working set and a name search.
//
// Pure and tested: the UI only renders what this returns.
import type { EnzymeGroup } from './isoschizomers'

export type CutCountFilter = 'unique' | 'max2' | 'max3' | 'any'
export type InRangeFilter = 'exactly1' | 'atLeast2' | 'any'
export type EndKind = 'blunt' | 'five-prime' | 'three-prime'
/** 4/5/6/7(+) recognition-site length, or Type IIS as its own category. */
export type SiteCategory = 4 | 5 | 6 | 7 | 'iis'

export interface EnzymeFilterState {
  totalCuts: CutCountFilter
  inRange: InRangeFilter
  /** Empty set = no restriction (all end types pass). */
  ends: Set<EndKind>
  /**
   * Recognition-site categories to keep: 4, 5, 6, 7 (meaning 7+) and 'iis' for Type IIS.
   * ONE axis, not two: Type IIS is a category alongside the lengths, so asking for 4 bp sites must
   * not also hand you BsaI (a 6 bp site that happens to cut downstream) — the test caught exactly
   * that when Type IIS was exempt from this axis. Empty = no restriction.
   */
  siteLengths: Set<SiteCategory>
  search: string
}

/**
 * The state the dialog opens with: unique cutters only (by decision: the ones worth cloning
 * with), everything else unrestricted. Deliberately NOT persisted; each invocation starts here.
 */
export function defaultFilterState(): EnzymeFilterState {
  return {
    totalCuts: 'unique',
    inRange: 'any',
    ends: new Set(),
    siteLengths: new Set(),
    search: '',
  }
}

/**
 * Which end an enzyme leaves, from the two snip offsets. The top strand is cut at topSnipOffset and
 * the bottom at bottomSnipOffset, both measured from the start of the recognition site:
 *   equal            → blunt              (SmaI  3/3)
 *   top < bottom     → 5' overhang        (BamHI 1/5, EcoRI 1/5)
 *   top > bottom     → 3' overhang        (KpnI  5/1, PstI 5/1)
 */
export function endKind(topSnipOffset?: number, bottomSnipOffset?: number): EndKind | null {
  if (topSnipOffset == null || bottomSnipOffset == null) return null
  if (topSnipOffset === bottomSnipOffset) return 'blunt'
  return topSnipOffset < bottomSnipOffset ? 'five-prime' : 'three-prime'
}

/**
 * Site length bucket: 4, 5, 6 or 7 (for 7 and longer). null when the site is unknown.
 * Returns the SiteCategory type so it can be tested against the filter set directly — a plain
 * `number` here is what the typecheck rejected.
 */
export function siteBucket(site?: string): SiteCategory | null {
  if (!site) return null
  const n = site.replace(/[^a-z]/gi, '').length
  if (n <= 0) return null
  if (n >= 7) return 7
  return n === 4 || n === 5 || n === 6 ? n : null
}

/**
 * A cut that starts OUTSIDE the recognition site marks a Type IIS enzyme (BsaI, BbsI, …) — the
 * cut outside their recognition site, which is why they get their own category rather than being lumped in by
 * site length.
 */
export function isTypeIIS(site?: string, topSnipOffset?: number, bottomSnipOffset?: number): boolean {
  const len = site ? site.replace(/[^a-z]/gi, '').length : 0
  if (!len || topSnipOffset == null || bottomSnipOffset == null) return false
  return topSnipOffset > len || bottomSnipOffset > len || topSnipOffset < 0 || bottomSnipOffset < 0
}

/** What the filter needs to know about one row; a superset of EnzymeGroup. */
export interface FilterableGroup extends EnzymeGroup {
  site?: string
  topSnipOffset?: number
  bottomSnipOffset?: number
}

export interface FilterResult {
  kept: FilterableGroup[]
  /** How many rows the filters removed — always reported, never silently swallowed. */
  hidden: number
}

/** Apply every axis. (An "only my enzymes" axis, the window's displayed set, existed until
 *  2026-10-11 and was removed: never used, "Schwachsinn".) */
export function applyEnzymeFilters(groups: FilterableGroup[], f: EnzymeFilterState): FilterResult {
  const needle = f.search.trim().toLowerCase()

  const kept = groups.filter((g) => {
    if (f.totalCuts === 'unique' && g.totalCuts !== 1) return false
    if (f.totalCuts === 'max2' && g.totalCuts > 2) return false
    if (f.totalCuts === 'max3' && g.totalCuts > 3) return false

    if (f.inRange === 'exactly1' && g.positions.length !== 1) return false
    if (f.inRange === 'atLeast2' && g.positions.length < 2) return false

    if (f.ends.size > 0) {
      const kind = endKind(g.topSnipOffset, g.bottomSnipOffset)
      // Unknown geometry is kept rather than hidden: dropping a row we simply know nothing about
      // would quietly remove a real option.
      if (kind && !f.ends.has(kind)) return false
    }

    if (f.siteLengths.size > 0) {
      const typeIIS = isTypeIIS(g.site, g.topSnipOffset, g.bottomSnipOffset)
      const bucket = siteBucket(g.site)
      if (typeIIS) {
        if (!f.siteLengths.has('iis')) return false
      } else if (bucket != null && !f.siteLengths.has(bucket)) {
        return false
      }
    }

    if (needle && !g.members.some((m) => m.toLowerCase().includes(needle))) return false

    return true
  })

  return { kept, hidden: groups.length - kept.length }
}

/** Human-readable cut summary for a row, e.g. "1× in construct · 1× in selection". */
// Both counts, always, in the filter bar's own words (module review 2026-10-11): the bar separates
// "Cuts in construct" from "Cuts in selection", and a row that named only the construct read as if
// the one cut in the construct were somewhere else than in the selection.
export function describeCuts(g: FilterableGroup): string {
  return `${g.totalCuts}× in construct · ${g.positions.length}× in selection`
}
