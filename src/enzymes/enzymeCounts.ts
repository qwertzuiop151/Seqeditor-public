// FB-6c — count how many times each enzyme cuts the loaded sequence, so the panel can
// show "BsaI (2)". Uses OVE's OWN cut algorithm (getCutsitesFromSequence from
// @teselagen/sequence-utils — the exact function the map renders from), so the counts
// match the cut sites drawn on the map, Type IIS included.

//
// Through the SHARED cut-site cache (issue #150): the panel used to run its own scan of all 353
// enzymes on every open, ~1.2 s on a 364 kb genome. The cache holds the universe once per
// construct (filled in the background) and keeps it current through the local pass.
import { getCutsitesFromSequence } from '@teselagen/sequence-utils'
import { sharedCutsites } from '../seqview/cutsiteCacheBridge'
import type { CutsitesByName, EnzymeDef } from '../seqview/cutsiteTypes'
import type { Enzyme } from './enzymeTypes'

const full = (seq: string, circ: boolean, enz: EnzymeDef[]) =>
  getCutsitesFromSequence(seq, circ, enz as never) as unknown as CutsitesByName

/**
 * Map of lower-cased enzyme name → number of cut sites in `sequence`. Enzymes that
 * don't cut are omitted. Returns {} for an empty sequence / enzyme list.
 */
export function cutCountsFor(enzymes: Enzyme[], sequence: string | undefined, circular: boolean): Record<string, number> {
  if (!sequence || enzymes.length === 0) return {}
  try {
    const byName = (sharedCutsites(sequence, !!circular, enzymes as unknown as EnzymeDef[], full) ?? {}) as Record<string, unknown[]>
    const out: Record<string, number> = {}
    for (const [name, cuts] of Object.entries(byName)) {
      if (Array.isArray(cuts) && cuts.length > 0) out[name.toLowerCase()] = cuts.length
    }
    return out
  } catch {
    return {}
  }
}
