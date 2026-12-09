// Overlap-extension PCR (assembly PCR) for a part that no PCR makes from a template: the part is built from overlapping oligos (tiles) and amplified with its two outer primers, which carry the
// junction tails to the neighbours (the planner designs them as for any part). This file is the tiler and its simulation, pure.
//
// THE GEOMETRY. Along the part the oligos are F (the outer forward primer), the tiles T1 ... Tk, and R (the outer reverse primer). Neighbouring oligos overlap and lie on opposite strands:
// F +, T1 -, T2 +, ..., R -. Two oligos on the same strand never lie over the same bases (the lab's rule), so
//   - T1 starts inside F (its 3' end lies inside F's footprint, the overlap F/T1 is the stretch both cover), T2 starts behind F's end, and the last tile that lies on the strand of R ends before R starts;
//   - consecutive windows (the overlaps of tiles) are at least one overlap apart, so the tiles of one strand never touch;
//   - k is EVEN (2, 4, 6): with F on the + strand and R on the - strand the strands alternate over k + 2 oligos only if k is even. An odd count puts R (or F) on the strand of the terminal tile over the same bases.
// Overlaps are of two kinds. A CONVERGENT overlap (F/T1, T2/T3, ..., Tk/R) holds the 3' ends of both oligos at its two ends, so both need the clamp; a DIVERGENT overlap (T1/T2, T3/T4, ...) holds
// the 5' ends of both and is where two double-stranded intermediates meet: no oligo has its 3' end there. Every window is ONE stretch of `tileOverlap` nt (20) that occurs once on the finished construct
// and once in the pool of the tube (the part and the tails of the outer primers), on both strands, overlapping occurrences counted.
//
// No Tm anywhere: nothing here reads one (the rule of the lab), the window and the tiling are chosen by length, uniqueness and the clamp only.
import { revComp, gcCount, indicesOf } from '../../util/dna'
import { circularCopies, isPalindrome } from './cloningMath'
import { CLAMP_WINDOW } from './shortParts'
import type { CloningRules } from './cloningTypes'

export interface OuterPrimer {
  /** The whole oligo, 5' to 3'. */
  sequence: string
}

/** Where an outer primer pairs on the part, from the primer itself: the stretch of the oligo's 3' end that equals the part (annealing part and the native bases of the tail). */
export interface Pairing {
  /** The part's bases the primer pairs with, `[start, end)` on the part. */
  start: number
  end: number
  /** The 5' part of the primer that does not pair with the part (clamp, site, spacer, an overlap or carried bases of the neighbour): it goes into the pool as it is. */
  tail: string
}

/**
 * Where the forward primer `oligo` pairs on `part`: its 3' end anneals at `annealing` (the annealing part the planner chose) and the stretch is extended to the left while the bases of the oligo
 * equal the bases of the part (a window of the junction that lies inside the part is native in the tail). Null where the annealing part is not on the part exactly once.
 */
export function forwardPairing(part: string, oligo: string, annealing: string): Pairing | null {
  const at = indicesOf(part, annealing)
  if (at.length !== 1) return null
  const end = at[0] + annealing.length
  let start = at[0]
  while (start > 0 && oligo.length - (end - start) - 1 >= 0 && oligo[oligo.length - (end - start) - 1] === part[start - 1]) start--
  return { start, end, tail: oligo.slice(0, oligo.length - (end - start)) }
}

/** Where the reverse primer `oligo` (5' to 3', as ordered) pairs on `part`: its 3' end is the reverse complement of the part at `annealing`, and the stretch grows to the right while the oligo's 5' side equals the part. */
export function reversePairing(part: string, oligo: string, annealing: string): Pairing | null {
  const top = revComp(annealing)
  const at = indicesOf(part, top)
  if (at.length !== 1) return null
  const start = at[0]
  let end = start + top.length
  // the oligo read from its 3' end runs along the part to the right; its bases in front of the annealing part pair with the part's bases behind the annealing site
  while (end < part.length && oligo.length - (end - start) - 1 >= 0 && oligo[oligo.length - (end - start) - 1] === revComp(part[end])) end++
  return { start, end, tail: oligo.slice(0, oligo.length - (end - start)) }
}

export interface Tile {
  /** 1-based position along the part. */
  index: number
  strand: 1 | -1
  /** The stretch of the assembled region the oligo covers, `[start, end)`. */
  start: number
  end: number
  /** The oligo, 5' to 3'. */
  sequence: string
  /** What the clamp rule says of its 3' end: the G/C among the last five bases. */
  clampGc: number
}

export interface TileDesign {
  /** The assembled region: the part from where the forward primer pairs to where the reverse primer pairs. */
  region: string
  tiles: Tile[]
  /** The windows (starts, in the region), k + 1 of them: window i is the overlap of oligo i and oligo i + 1 along F, T1 ... Tk, R. */
  windows: number[]
  longest: number
  /** Rule misses that were accepted (only where the rules allow it), one sentence each. */
  notes: string[]
}

export type TileResult = { ok: true; design: TileDesign } | { ok: false; blocker: string; details: string[] }

export interface TileInput {
  /** The part's bases (upper case ACGT). */
  part: string
  /** The finished construct, a circle, in which every window must be unique. */
  target: string
  forward: OuterPrimer & { pairing: Pairing }
  reverse: OuterPrimer & { pairing: Pairing }
  rules: CloningRules
  /**
   * The stretch of the part (`[from, to)`, on the part) that the tiles may lie over: the primer of a neighbour that carries the overhang window of a Type IIS junction pairs with the part over the window
   * and the bases between it and the end of the part, so a tile over those bases would point the same way over the same bases (the lab's rule). Absent: the whole part.
   */
  clear?: { from: number; to: number }
}

const gcOf = (s: string): number => gcCount(s)
const lastFive = (s: string): string => s.slice(-CLAMP_WINDOW)

/** How often `q` or its reverse complement occurs in `hay` (a stretch that is its own reverse complement counts once per place), overlapping occurrences counted. */
function copiesIn(hay: string, q: string): number {
  const fwd = indicesOf(hay, q).length
  return revComp(q) === q ? fwd : fwd + indicesOf(hay, revComp(q)).length
}

/**
 * The starts of the windows that can be an overlap: the 20 nt stretch is not its own reverse complement, occurs once on the finished construct, and occurs once in the pool of the tube (the region
 * and the tails of the two outer primers, both strands, overlapping occurrences counted). Also says how many were rejected and why (the numbers of a blocker).
 */
export function uniqueWindows(region: string, target: string, poolTails: string[], overlap: number): { starts: number[]; rejected: { palindromic: number; construct: number; pool: number } } {
  const starts: number[] = []
  const rejected = { palindromic: 0, construct: 0, pool: 0 }
  for (let w = 0; w + overlap <= region.length; w++) {
    const q = region.slice(w, w + overlap)
    if (isPalindrome(q)) rejected.palindromic++
    else if (circularCopies(target, q) !== 1) rejected.construct++
    else if (copiesIn(region, q) + poolTails.reduce((n, t) => n + copiesIn(t, q), 0) !== 1) rejected.pool++
    else starts.push(w)
  }
  return { starts, rejected }
}

/** The numbers an unfeasible part is named by. */
const bp = (n: number): string => `${n} bp`

/** The assembled region of a part: from where the forward primer pairs to where the reverse primer pairs, and the footprints of the two outer primers inside it. */
export function regionOf(part: string, forward: Pairing, reverse: Pairing): { region: string; forwardEnd: number; reverseStart: number } {
  return { region: part.slice(forward.start, reverse.end), forwardEnd: forward.end - forward.start, reverseStart: reverse.start - forward.start }
}

interface Search {
  /** The window starts that are allowed at each stage of a chain of k + 1 windows, with the cost of a clamp miss there (0 where the clamp is required to hold). */
  allowed: (stage: number, w: number) => boolean
  misses: (stage: number, w: number) => number
}

/**
 * The cheapest chain of `k` + 1 windows whose tiles are all at most `limit` long: the least number of clamp misses first (always 0 where the clamp is required), then the smallest sum of lengths.
 * Null where none exists. Exact: dynamic programming over the windows, stage by stage.
 */
function bestChain(starts: number[], k: number, overlap: number, limit: number, s: Search): { windows: number[]; misses: number; sum: number } | null {
  const BIG = 1e7
  let prev = new Map<number, { cost: number; from: number }>()
  const stages: Map<number, { cost: number; from: number }>[] = []
  for (let stage = 0; stage <= k; stage++) {
    const cur = new Map<number, { cost: number; from: number }>()
    for (const w of starts) {
      if (!s.allowed(stage, w)) continue
      const miss = s.misses(stage, w) * BIG
      if (stage === 0) {
        cur.set(w, { cost: miss, from: -1 })
        continue
      }
      let best: { cost: number; from: number } | null = null
      for (const [p, rec] of prev) {
        if (w - p < overlap) continue
        // the tile between window stage - 1 (at p) and window stage (at w) runs from p to w + overlap
        const len = w + overlap - p
        if (len > limit) continue
        const cost = rec.cost + len + miss
        if (!best || cost < best.cost) best = { cost, from: p }
      }
      if (best) cur.set(w, best)
    }
    stages.push(cur)
    prev = cur
    if (!cur.size) return null
  }
  // the last stage: the best end of a chain, walked back
  let endW = -1
  let endRec: { cost: number; from: number } | null = null
  for (const [w, rec] of stages[k]) {
    if (!endRec || rec.cost < endRec.cost) {
      endW = w
      endRec = rec
    }
  }
  if (!endRec) return null
  const windows = new Array<number>(k + 1)
  let w = endW
  for (let stage = k; stage >= 0; stage--) {
    windows[stage] = w
    w = stages[stage].get(w)!.from
  }
  return { windows, misses: Math.floor(endRec.cost / BIG), sum: endRec.cost % BIG }
}

/**
 * The tiles of an overlap-extension part. The outer primers are the planner's own (their footprints are in `forward` and `reverse`); the tiles lie between them, k of them (even, 2 up to
 * `maxTiles`), every oligo at most `maxPrimerLen`. Of the counts that can be made the fewest tiles whose longest oligo is within `preferredOligoLen` win (then the fewest within `maxPrimerLen`);
 * among equal counts the shortest longest oligo, then the smallest sum of lengths. A part that cannot be made is a BLOCKER that names the number and the limit it fails.
 */
export function designTiles(input: TileInput): TileResult {
  const { part, target, rules } = input
  const W = rules.tileOverlap
  const { region, forwardEnd: fe, reverseStart: rs } = regionOf(part, input.forward.pairing, input.reverse.pairing)
  const n = region.length
  const details: string[] = []
  // where the first window may start and where the last window must end: clear of the bases that the primers of the neighbours carry (region coordinates)
  const lo = Math.max(0, (input.clear?.from ?? 0) - input.forward.pairing.start)
  const hi = Math.min(n, (input.clear?.to ?? part.length) - input.forward.pairing.start)
  if (!/^[ACGT]+$/.test(part)) {
    const at = part.search(/[^ACGT]/)
    return { ok: false, blocker: `an open or ambiguous base lies at position ${at + 1} of the part`, details }
  }
  if (part.length > rules.maxOverlapExtensionPart) return { ok: false, blocker: `the part is ${bp(part.length)}, ${bp(part.length - rules.maxOverlapExtensionPart)} over the limit of ${bp(rules.maxOverlapExtensionPart)}`, details }
  if (rs - fe < W) {
    return { ok: false, blocker: `the two outer primers leave ${bp(Math.max(0, rs - fe))} between them, less than the ${W} bp that two tiles need to overlap in (the part is ${bp(part.length)})`, details }
  }
  const tails = [input.forward.pairing.tail, input.reverse.pairing.tail]
  const { starts, rejected } = uniqueWindows(region, target, tails, W)
  details.push(`${starts.length} of ${Math.max(0, n - W + 1)} windows of ${W} nt are unique on the construct and in the pool (${rejected.construct} occur more than once on the construct, ${rejected.pool} more than once in the pool, ${rejected.palindromic} are palindromic)`)
  if (lo > 0 || hi < n) details.push(`the tiles keep clear of the ${lo} bases at the start and the ${n - hi} at the end of the assembled region that the primers of the neighbours carry`)
  if (!starts.length) return { ok: false, blocker: `no window of ${W} nt is unique: ${details[0]}`, details }
  const left5 = (w: number) => gcOf(region.slice(w, w + CLAMP_WINDOW))
  const right5 = (w: number) => gcOf(region.slice(w + W - CLAMP_WINDOW, w + W))
  const soft = rules.allowRuleMisses
  const counts: number[] = []
  for (let k = 2; k <= rules.maxTiles; k += 2) counts.push(k)
  if (!counts.length) return { ok: false, blocker: `the limit of tiles (${rules.maxTiles}) leaves no even count of 2 or more`, details }
  // what each stage of a chain of k + 1 windows needs: stage 0 starts inside the forward primer (its tile T1 pairs with it) and needs the clamp at the left of the window (the 3' end of T1);
  // an even stage inside the chain is a convergent overlap (the clamp at both ends); an odd stage is divergent (no 3' end); the last stage lies inside the reverse primer and needs the clamp at its right
  const searchFor = (k: number): Search => ({
    allowed: (stage, w) => {
      if (stage === 0) return w >= lo && w + W <= fe && (soft || left5(w) >= rules.clampGc)
      if (stage === k) return w >= rs && w + W <= hi && (soft || right5(w) >= rules.clampGc)
      if (stage === 1 && w < fe) return false // T2 (the same strand as the forward primer) starts behind the forward primer
      if (stage === k - 1 && w + W > rs) return false // the tile before the last lies on the strand of the reverse primer and ends before it starts
      if (stage % 2 === 0) return soft || (left5(w) >= rules.clampGc && right5(w) >= rules.clampGc)
      return true
    },
    misses: (stage, w) => {
      if (!soft) return 0
      if (stage === 0) return left5(w) >= rules.clampGc ? 0 : 1
      if (stage === k) return right5(w) >= rules.clampGc ? 0 : 1
      if (stage % 2 === 0) return (left5(w) >= rules.clampGc ? 0 : 1) + (right5(w) >= rules.clampGc ? 0 : 1)
      return 0
    },
  })
  // the chain of windows for a count at a limit of the longest oligo, with at most `maxMisses` clamp misses (a chain that has more is no chain)
  const chainFor = (k: number, limit: number, maxMisses = Infinity) => {
    const c = bestChain(starts, k, W, limit, searchFor(k))
    return c && c.misses <= maxMisses ? c : null
  }
  // the smallest longest oligo that makes a count feasible (feasibility only grows with the limit), searched up to `ceiling`; Infinity where even that is too short
  const smallestLongest = (k: number, ceiling: number, maxMisses = Infinity): number => {
    if (!chainFor(k, ceiling, maxMisses)) return Infinity
    let lo = 2 * W
    let hi = ceiling
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2)
      if (chainFor(k, mid, maxMisses)) hi = mid
      else lo = mid + 1
    }
    return lo
  }
  // The rule comes first, the count and the length after it: the fewest clamp misses that any count can have within the limit (none where the rules are strict: a chain with a miss is no chain),
  // and among the counts that reach it the choice below.
  const missesFor = new Map<number, number>()
  for (const k of counts) {
    const c = chainFor(k, rules.maxPrimerLen)
    if (c) missesFor.set(k, c.misses)
  }
  if (!missesFor.size) {
    // the number a blocker needs: how long the oligos of the best count would have to be, against the limit
    const needed = Math.min(...counts.map((k) => smallestLongest(k, 4 * rules.maxPrimerLen)))
    const why = Number.isFinite(needed)
      ? `the longest oligo of a tiling with ${counts.join(', ').replace(/, (\d+)$/, ' or $1')} tiles is at least ${needed} nt, ${needed - rules.maxPrimerLen} nt over the limit of ${rules.maxPrimerLen} nt`
      : `no chain of windows with the clamp and the spacing fits between the two outer primers (${starts.length} unique windows)`
    return { ok: false, blocker: `no tiling of ${bp(part.length)} within the limits: ${why}`, details }
  }
  const fewest = Math.min(...missesFor.values())
  const longestFor = new Map<number, number>()
  for (const k of counts) if (missesFor.get(k) === fewest) longestFor.set(k, smallestLongest(k, rules.maxPrimerLen, fewest))
  // the fewest tiles whose longest oligo is within the preferred length; failing that, the fewest within the limit
  const within = (limit: number) => [...longestFor.keys()].filter((k) => (longestFor.get(k) ?? Infinity) <= limit)
  const k = (within(rules.preferredOligoLen)[0] ?? within(rules.maxPrimerLen)[0])!
  const limit = longestFor.get(k)!
  const chain = chainFor(k, limit, fewest)!
  const windows = chain.windows
  // the tiles from the windows: tile i runs from the window before it to the end of the window behind it, on the - strand for an odd i and the + strand for an even one
  const tiles: Tile[] = []
  const notes: string[] = []
  for (let i = 1; i <= k; i++) {
    const start = windows[i - 1]
    const end = windows[i] + W
    const strand: 1 | -1 = i % 2 === 1 ? -1 : 1
    const top = region.slice(start, end)
    const sequence = strand === 1 ? top : revComp(top)
    const clamp = gcOf(lastFive(sequence))
    tiles.push({ index: i, strand, start, end, sequence, clampGc: clamp })
    if (clamp < rules.clampGc) notes.push(`tile ${i}: the last five nt carry ${clamp} G/C (minimum ${rules.clampGc})`)
  }
  return { ok: true, design: { region, tiles, windows, longest: Math.max(...tiles.map((t) => t.sequence.length)), notes } }
}

/** One strand of the oligo pool of an overlap-extension reaction. */
export interface PoolStrand {
  /** 5' to 3'. */
  sequence: string
}

export interface OeSimulation {
  /** Both strands of the whole assembled region came out. */
  fullLength: boolean
  /** Strands that are not a stretch of the region (or of its reverse complement): a misassembly. */
  strangers: string[]
  /** How many different strands the pool held at the end. */
  strands: number
}

/**
 * The assembly of the oligos in one tube, by exact matches: an oligo (or a product) primes on every strand where its last `anchor` bases are the reverse complement of a stretch of that strand,
 * and is extended to the end of the strand it primed on; the new strands are fed back until nothing new forms. The verdict: the full region on both strands, and nothing that is not a stretch of it.
 * `anchor` is the overlap (a window is the shortest stretch that primes).
 */
export function simulateOverlapExtension(oligos: readonly PoolStrand[], region: string, anchor: number, maxStrands = 400): OeSimulation {
  const strands = new Set<string>(oligos.map((o) => o.sequence))
  const queue = [...strands]
  let guard = 0
  while (queue.length && strands.size < maxStrands && guard++ < 20000) {
    const x = queue.pop()!
    // the strand x primes on, and the strands that prime on x: every pair in both roles
    for (const y of [...strands]) {
      for (const [primer, template] of [[x, y], [y, x]] as const) {
        if (primer.length < anchor) continue
        const site = revComp(primer.slice(-anchor))
        for (const at of indicesOf(template, site)) {
          // the primer pairs with the template over [at, at + anchor); extension copies what lies before `at` on the template
          const grown = primer + revComp(template.slice(0, at))
          if (!strands.has(grown)) {
            strands.add(grown)
            queue.push(grown)
          }
        }
      }
    }
  }
  const rc = revComp(region)
  const strangers = [...strands].filter((s) => !region.includes(s) && !rc.includes(s))
  return { fullLength: strands.has(region) && strands.has(rc), strangers, strands: strands.size }
}

/**
 * The words of the steps for a part made by overlap extension (the lab's protocol, 30.11.2026): the overlap extension IS the PCR, the tiles diluted 1:100 and the two outer primers at working concentration. The line of
 * the steps (madeParts.ts) and the row of the part in the section Steps of the window (PlanSteps.tsx) say it in these words, defined once here.
 */
export const overlapExtensionStepText = (tileNames: readonly string[]): string => `at working concentration with ${tileNames.join(' + ')} diluted 1:100 (overlap extension)`
