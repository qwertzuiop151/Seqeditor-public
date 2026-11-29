// Oligos that already exist (the shared oligo tables) and anneal at the two ends of a part, found with the same matcher the Annotate
// primers route uses (io/oligoMatch.ts). A reaction that has a part at the end of a chain can use such an oligo as its outer primer
// instead of a new one: the lab did exactly that for pDC143 (the Gibson primers stayed the outer primers of the first step).
import { matchOligos, type Oligo, type OligoHit } from '../../io/oligoMatch'
import type { CloningPart } from './cloningTypes'
import { OLIGO_REACH, positionInPart } from './primerDesign'

interface ExistingEnds {
  /** The outer primer of a chain at the part's first / last base: its footprint may start before the part or lie past it, and its 5' bases may be a tail (Type IIS, see the doc of `findExistingOligos`). */
  forward?: Oligo
  reverse?: Oligo
  /** The oligo that IS the plain primer of the part's first / last base: its whole sequence is the part's own bases, no tail, nothing before or past the part (Gibson, see the doc). */
  plainForward?: Oligo
  plainReverse?: Oligo
}

/** An oligo counts when its 3' end (at least this many nt) matches the part's template. */
export const MIN_EXISTING_ANCHOR = 18

/**
 * For a part: the table oligo that anneals at its first base (forward) and the one at its last base (reverse). Only an oligo that
 * binds the part's template exactly once qualifies (an oligo with a second site would make a second product), and the longest
 * match wins.
 *
 * Two readings of "at the end", both from the same matches. `forward` / `reverse` is the OUTER PRIMER of a chain: the footprint may begin before the part's first base (or lie just past
 * the last one) and the oligo may carry a 5' tail, because a reaction that makes a chain keeps those bases in its product (Type IIS). `plainForward` / `plainReverse` is the PLAIN PRIMER of
 * the end: the whole oligo (18 bases or more) is the part's first bases (the reverse complement of its last ones), so a PCR with it makes exactly the part, which is what an end needs where
 * the other primer of its junction carries the overlap (Gibson). The two are not the same oligo: of the oligos next to one end the outer-primer rule takes the one nearest to the part's
 * edge, and one that lies just past the part beats the exact one (found 29.11.2026 with a lab's oligo list: an oligo three bases past the last base of a part beat the oligo that ends exactly there).
 */
export function findExistingOligos(part: CloningPart, oligos: readonly Oligo[]): ExistingEnds {
  if (!oligos.length) return {}
  const t = part.template ?? { sequence: part.sequence, circular: false, start: 0 }
  const seq = t.sequence.toUpperCase()
  const len = part.sequence.length
  // The matcher knows an oligo by its name, and two oligos may carry one name (the lab's tables are merged, a name can be typed twice): each is matched under its place in the
  // list, so that the hits of one never count for the other and the oligo that binds is the one that is returned, whatever the order of the list.
  const { hits } = matchOligos(seq, t.circular, oligos.map((o, i) => ({ ...o, name: String(i) })), { mode: 'anchored3', minAnchor: MIN_EXISTING_ANCHOR })
  const perOligo = new Map<string, number>()
  for (const h of hits) perOligo.set(h.name, (perOligo.get(h.name) ?? 0) + 1)
  // position relative to the part's first base (primerDesign.positionInPart, which the use of the oligo as a primer reads too)
  const rel = positionInPart({ seq, circular: t.circular, offset: t.start, length: len })
  const pick = (cands: { h: OligoHit; dist: number }[]): Oligo | undefined => {
    cands.sort((a, b) => b.h.matchLen - a.h.matchLen || a.dist - b.dist)
    return cands.length ? oligos[Number(cands[0].h.name)] : undefined
  }
  const forward: { h: OligoHit; dist: number }[] = []
  const reverse: { h: OligoHit; dist: number }[] = []
  const plainForward: { h: OligoHit; dist: number }[] = []
  const plainReverse: { h: OligoHit; dist: number }[] = []
  for (const h of hits) {
    if (perOligo.get(h.name) !== 1) continue
    const start = rel(h.start)
    // the whole oligo lies on the template (no 5' tail of its own) and is long enough to prime a PCR by itself
    const whole = h.matchLen === h.oligoLen && h.oligoLen >= MIN_EXISTING_ANCHOR
    if (h.strand === 1) {
      // the footprint begins at or before the part's first base and the 3' end is not far upstream of it
      if (start <= 0 && start + h.matchLen - 1 >= -OLIGO_REACH) forward.push({ h, dist: Math.abs(start + h.matchLen) })
      // the plain primer: the oligo starts AT the first base and ends inside the part, so the first bases of its product are the part's
      if (whole && start === 0 && h.matchLen <= len) plainForward.push({ h, dist: h.matchLen })
    } else {
      if (start + h.matchLen - 1 >= len - 1 && start <= len + OLIGO_REACH) reverse.push({ h, dist: Math.abs(start - len) })
      // the plain primer: the oligo's 5' end pairs with the last base, and it does not reach back past the part's first base
      if (whole && start >= 0 && start + h.matchLen === len) plainReverse.push({ h, dist: h.matchLen })
    }
  }
  return { forward: pick(forward), reverse: pick(reverse), plainForward: pick(plainForward), plainReverse: pick(plainReverse) }
}
