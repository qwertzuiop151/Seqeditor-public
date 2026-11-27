// Oligos that already exist (the shared oligo tables) and anneal at the two ends of a part, found with the same matcher the Annotate
// primers route uses (io/oligoMatch.ts). A reaction that has a part at the end of a chain can use such an oligo as its outer primer
// instead of a new one: the lab did exactly that for pDC143 (the Gibson primers stayed the outer primers of the first step).
import { matchOligos, type Oligo, type OligoHit } from '../../io/oligoMatch'
import { mod } from './cloningMath'
import type { CloningPart } from './cloningTypes'

export interface ExistingEnds {
  forward?: Oligo
  reverse?: Oligo
}

/** An oligo counts when its 3' end (at least this many nt) matches the part's template. */
export const MIN_EXISTING_ANCHOR = 18
/** How far from the part's end the oligo's footprint may lie (a cassette whose template carries a bit of the neighbour). */
const REACH = 300

/**
 * For a part: the table oligo that anneals at its first base (forward) and the one at its last base (reverse). Only an oligo that
 * binds the part's template exactly once qualifies (an oligo with a second site would make a second product), and the longest
 * match wins.
 */
export function findExistingOligos(part: CloningPart, oligos: Oligo[]): ExistingEnds {
  if (!oligos.length) return {}
  const t = part.template ?? { sequence: part.sequence, circular: false, start: 0 }
  const seq = t.sequence.toUpperCase()
  const N = seq.length
  const len = part.sequence.length
  // The matcher knows an oligo by its name, and two oligos may carry one name (the lab's tables are merged, a name can be typed twice): each is matched under its place in the
  // list, so that the hits of one never count for the other and the oligo that binds is the one that is returned, whatever the order of the list.
  const { hits } = matchOligos(seq, t.circular, oligos.map((o, i) => ({ ...o, name: String(i) })), { mode: 'anchored3', minAnchor: MIN_EXISTING_ANCHOR })
  const perOligo = new Map<string, number>()
  for (const h of hits) perOligo.set(h.name, (perOligo.get(h.name) ?? 0) + 1)
  // position relative to the part's first base; the rest of a circular template is shared before and behind the part
  const behind = len + Math.floor((N - len) / 2)
  const rel = (x: number) => {
    if (!t.circular) return x - t.start
    const r = mod(x - t.start, N)
    return r > behind ? r - N : r
  }
  const pick = (cands: { h: OligoHit; dist: number }[]): Oligo | undefined => {
    cands.sort((a, b) => b.h.matchLen - a.h.matchLen || a.dist - b.dist)
    return cands.length ? oligos[Number(cands[0].h.name)] : undefined
  }
  const forward: { h: OligoHit; dist: number }[] = []
  const reverse: { h: OligoHit; dist: number }[] = []
  for (const h of hits) {
    if (perOligo.get(h.name) !== 1) continue
    const start = rel(h.start)
    if (h.strand === 1) {
      // the footprint begins at or before the part's first base and the 3' end is not far upstream of it
      if (start <= 0 && start + h.matchLen - 1 >= -REACH) forward.push({ h, dist: Math.abs(start + h.matchLen) })
    } else if (start + h.matchLen - 1 >= len - 1 && start <= len + REACH) {
      reverse.push({ h, dist: Math.abs(start - len) })
    }
  }
  return { forward: pick(forward), reverse: pick(reverse) }
}
