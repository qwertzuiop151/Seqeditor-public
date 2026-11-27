// The groupings of a circle of parts into arcs, which the planners that search them share: how many there are, every one of them one at a time in the order the planners try them
// (and until the time budget of a planner is spent), the molecule a part or an arc is, and the letters of the tubes.
import type { PartSpan } from './cloningTypes'
import type { Molecule } from './typeIISPrimers'

/** The molecule a part is in a reaction. */
export const moleculeOfSpan = (s: PartSpan): Molecule => ({ id: s.id, name: s.name, start: s.start, length: s.length })

/** The molecule an arc of parts is: one part itself, or the parts joined in an earlier reaction. */
export function arcMolecule(spans: PartSpan[], idx: number[], arcNo: number): Molecule {
  if (idx.length === 1) return moleculeOfSpan(spans[idx[0]])
  return {
    id: `arc ${arcNo}`,
    name: idx.map((i) => spans[i].name).join(' + '),
    start: spans[idx[0]].start,
    length: idx.reduce((s, i) => s + spans[i].length, 0),
  }
}

/** How many ways there are to cut the circle of n parts into 2 or more arcs: 2^n - n - 1 (a number, however large). */
export const groupingCount = (n: number): number => 2 ** n - n - 1

/** The ways to choose `a` of the `n` junctions, in the order of the number that has exactly those bits set (the last, highest junction changes slowest). */
function* choicesOfJunctions(n: number, a: number): Generator<number[]> {
  const c = Array.from({ length: a }, (_, i) => i)
  for (;;) {
    yield c.slice()
    let i = 0
    while (i < a && c[i] + 1 === (i + 1 < a ? c[i + 1] : n)) i++
    if (i === a) return
    c[i]++
    for (let j = 0; j < i; j++) c[j] = j
  }
}

/**
 * Every way to cut the circle of n parts into >= 2 arcs, fewest arcs first, then the shortest longest arc, then by the number of the junction set, ONE AT A TIME
 * (cc2-03: all 2^n of them as arrays were 2 GB for 20 parts and more than the heap of the window for 22, before anything was planned and before the time budget
 * could be looked at). Arcs are lists of part indices, the arc holding part 0 leads. Junction i lies after part i.
 */
export function* groupingsInOrder(n: number): Generator<number[][]> {
  const arcsOf = (bounds: number[]): number[][] => {
    const arcs: number[][] = []
    for (let b = 0; b < bounds.length; b++) {
      const from = (bounds[b] + 1) % n
      const to = bounds[(b + 1) % bounds.length]
      const arc: number[] = []
      for (let i = from; ; i = (i + 1) % n) {
        arc.push(i)
        if (i === to) break
      }
      arcs.push(arc)
    }
    // rotate so that the arc holding part 0 leads (a stable order)
    const lead = arcs.findIndex((a) => a.includes(0))
    return [...arcs.slice(lead), ...arcs.slice(0, lead)]
  }
  const longestArc = (bounds: number[]): number => {
    let longest = bounds[0] + n - bounds[bounds.length - 1]
    for (let b = 1; b < bounds.length; b++) longest = Math.max(longest, bounds[b] - bounds[b - 1])
    return longest
  }
  for (let a = 2; a <= n; a++) {
    // with `a` arcs the longest one has at least ceil(n / a) parts and at most n - a + 1
    for (let longest = Math.ceil(n / a); longest <= n - a + 1; longest++) {
      for (const bounds of choicesOfJunctions(n, a)) if (longestArc(bounds) === longest) yield arcsOf(bounds)
    }
  }
}

/** All ways to cut the circle of n parts into >= 2 arcs as an array (for small n: tests and scripts; the planners take them one at a time). */
export function groupings(n: number): number[][][] {
  return Array.from(groupingsInOrder(n))
}

export const TUBE_LABELS = 'ABCDEFGH'

/**
 * The groupings a planner tries, one at a time, until its time budget is spent: the arcs the caller chose (one way), or `searched` (every way, in the order the planners try them).
 * The clock is read before each grouping and not after the last one, so a search that ends in time says nothing; one that the budget stops says in `reasons` how many of the ways it got through.
 */
export function* groupingsWithinBudget(
  groups: number[][] | undefined,
  partCount: number,
  deadline: number,
  reasons: string[],
  searched: () => Iterable<number[][]> = () => groupingsInOrder(partCount),
): Generator<number[][]> {
  const candidates = groups ? [groups] : searched()
  const total = groups ? 1 : groupingCount(partCount)
  let tried = 0
  for (const arcs of candidates) {
    if (Date.now() > deadline) {
      reasons.push(`stopped after ${tried} of ${total} ways to group the parts (time budget)`)
      return
    }
    tried++
    yield arcs
  }
}
