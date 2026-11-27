// issue #47 — every restriction enzyme that cuts INSIDE a selected range, and where. Runs OVE's own cut
// algorithm (getCutsitesFromSequence) over the full enzyme universe, then keeps the cuts whose
// position falls in the selection. The range filter is pure + unit-tested; the cut computation is
// OVE's (the same primitive the maps use).
import { getCutsitesFromSequence } from '@teselagen/sequence-utils'
import { sharedCutsites } from '../seqview/cutsiteCacheBridge'
import type { CutsitesByName, EnzymeDef } from '../seqview/cutsiteTypes'
import { cutPositionIn } from './cutPosition'
import { getAllEnzymeDefs } from './enzymeData'
import { getCustomEnzymes } from './enzymeStorage'

export interface EnzymeCutInRange {
  name: string
  position: number // 0-based bp where the top strand is cut
  totalCuts: number // how many times this enzyme cuts the WHOLE construct (1 = unique cutter)
  // Cut geometry, carried so interchangeable enzymes can be collapsed into one row
  // (isoschizomers.ts). Undefined when the enzyme is not in our definition set.
  site?: string
  topSnipOffset?: number
  bottomSnipOffset?: number
  /** First and last base the cut site occupies (recognition site AND snips), in either orientation, as OVE reports it. A linear stretch
   *  shows the cut only when it holds all of these bases (the "Enzymes cutting here" preview; whole-app review packet 3). */
  extentStart?: number
  extentEnd?: number
}

interface RawCutsite {
  topSnipPosition: number
  start?: number
  end?: number
  restrictionEnzyme?: { name?: string }
}

/**
 * PURE: keep the cuts whose position lies in [start, end] (0-based inclusive). An origin-spanning
 * selection (start > end on a circular construct) matches positions >= start OR <= end. Sorted by
 * position, then name. Exported for direct unit testing.
 */
export function enzymesCuttingInRange(
  byName: Record<string, RawCutsite[]>,
  start: number,
  end: number,
  /** name (lower-case) → cut geometry, so interchangeable enzymes can be grouped downstream. */
  geometry: Record<string, { site?: string; topSnipOffset?: number; bottomSnipOffset?: number }> = {},
  /** The construct, so a cut reported at the length itself is read as the origin it is (`cutPosition.ts`). Omitted: positions are taken as given. */
  molecule: { seqLen?: number; circular?: boolean } = {},
): EnzymeCutInRange[] {
  const at = (p: number) => (molecule.circular && molecule.seqLen ? cutPositionIn(p, molecule.seqLen) : p)
  const inRange = end >= start ? (p: number) => p >= start && p <= end : (p: number) => p >= start || p <= end
  const out: EnzymeCutInRange[] = []
  for (const [name, cuts] of Object.entries(byName)) {
    for (const c of cuts) {
      const p = typeof c.topSnipPosition === 'number' ? at(c.topSnipPosition) : null
      if (p !== null && inRange(p)) {
        const display = c.restrictionEnzyme?.name ?? name
        const g = geometry[display.toLowerCase()] ?? geometry[name.toLowerCase()]
        out.push({
          name: display,
          position: p,
          totalCuts: cuts.length,
          site: g?.site,
          topSnipOffset: g?.topSnipOffset,
          bottomSnipOffset: g?.bottomSnipOffset,
          extentStart: c.start,
          extentEnd: c.end,
        })
      }
    }
  }
  out.sort((a, b) => a.position - b.position || a.name.localeCompare(b.name))
  return out
}

/** Compute the enzymes cutting in [start, end] of the construct (all enzymes, incl. custom). */
export function computeEnzymesInRange(
  sequence: string | undefined,
  circular: boolean,
  start: number,
  end: number,
): EnzymeCutInRange[] {
  if (!sequence) return []
  const defs = getAllEnzymeDefs(getCustomEnzymes())
  let byName: Record<string, RawCutsite[]>
  try {
    // Shared cut-site cache (issue #150): the construct's universe is usually already scanned.
    const full = (seq: string, circ: boolean, enz: EnzymeDef[]) =>
      getCutsitesFromSequence(seq, circ, enz as never) as unknown as CutsitesByName
    byName = (sharedCutsites(sequence, !!circular, defs as unknown as EnzymeDef[], full) ?? {}) as unknown as Record<string, RawCutsite[]>
  } catch {
    return []
  }
  const geometry: Record<string, { site?: string; topSnipOffset?: number; bottomSnipOffset?: number }> = {}
  for (const d of defs) {
    if (d?.name) geometry[d.name.toLowerCase()] = { site: d.site, topSnipOffset: d.topSnipOffset, bottomSnipOffset: d.bottomSnipOffset }
  }
  return enzymesCuttingInRange(byName, start, end, geometry, { seqLen: sequence.length, circular: !!circular })
}
