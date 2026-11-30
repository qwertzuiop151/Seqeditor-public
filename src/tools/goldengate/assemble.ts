// Overhang assembly, pure: which fragment of each plasmid belongs in the product is decided by RING
// CLOSURE over the overhangs, never by a rule about roles.
//
// Why not "keep the fragment without a recognition site" (the first draft): the intermediate vectors
// of the original system keep their sites in the product, so that rule picks the wrong fragment
// there. Measured on the real kit (dev/golden-gate/overhang-ring-closure-probe-pgg-corpus.py): of the
// closed rings, the right one always has the FEWEST recognition sites left (0/14, 2/12, 2/14, 0/6).
//
// Nothing in here knows a system. A system supplies the enzyme and display names (overhangSystems.ts);
// the chain order is entirely in the overhang sequences, so any single-enzyme Golden Gate grammar,
// and any enzyme (the overhang length comes from the cut positions, not from a constant), goes
// through the same code.
import { getCutsitesFromSequence } from '@teselagen/sequence-utils'
import type { Enzyme } from '../../enzymes/enzymeTypes'
import type { Cutsite } from '../../seqview/cutsiteTypes'
import { revComp } from '../../util/dna'
import { joinedSegmentsOf } from '../../util/featureSpans'
import { annotationPieces, joinedAnnotationPieces } from '../../util/rangeGeometry'
import { isHalfAPrimer, productFeatureOf, reversedAnnotation, type PartAnnotation } from '../cloning/partAnnotations'
import { circSlice, mod } from '../../util/circular'

// ---- input / output shapes --------------------------------------------------

export interface SourceFeature {
  name: string
  type: string
  /** 0-based inclusive (OVE convention); `end < start` means the feature spans the origin. */
  start: number
  end: number
  /** A joined feature (the exons of a CDS, `join(...)`): its segments in the plasmid's coordinates, as the file lists them; `start` and `end` run from the first base of the first to the last base of the last. Absent for an ordinary range. */
  locations?: { start: number; end: number }[]
  strand: 1 | -1
  qualifiers: Record<string, string[]>
  /** `BOTH` or `NONE`: the feature is drawn with two arrowheads or none. */
  arrowheadType?: string
}

export interface SourcePart {
  /** Identity of the plasmid within the folders (folderIdx:rel). */
  id: string
  name: string
  sequence: string
  circular: boolean
  features: SourceFeature[]
}

/** One recognition site and the cut it makes, in top-strand coordinates (0-based). */
export interface CutPoint {
  top: number
  bottom: number
  /** Top-sense overhang bases between the two cuts. */
  overhang: string
  siteStart: number
}

/** Where a fragment lies in its plasmid, without its bases (what the folder index keeps). */
export interface FragmentSpan {
  index: number
  left: string
  right: string
  topStart: number
  topLen: number
  botStart: number
  botLen: number
  siteCount: number
}

export interface CutLayout {
  n: number
  sites: number
  /** True where a cut of the enzyme leaves no overhang: such ends join anything, so no ring is derived. Also set by a cut that lies off the end of a linear part for BarI and CspCI (see `takesPartInAnAssembly`). */
  blunt: boolean
  spans: FragmentSpan[]
}

export interface Fragment extends FragmentSpan {
  partId: string
  /** Top strand from the left cut: the bases it contributes to a product read in its own direction. */
  fwd: string
  /** The same fragment read from the other strand: what it contributes when reversed. */
  rev: string
  length: number
}

export interface PartDigest {
  part: SourcePart
  layout: CutLayout
  fragments: Fragment[]
}

export interface Placement {
  fragment: Fragment
  part: SourcePart
  flipped: boolean
  /** Overhangs in the direction of the ring. */
  left: string
  right: string
  seq: string
}

export interface Ring {
  placements: Placement[]
  sequence: string
  length: number
  /** Recognition sites the enzyme still has in the product (a ring with sites is cut again). */
  sites: number
  /** Parts lying the other way round relative to the majority. */
  reversed: number
}

export interface RingSearch {
  /** The best closed rings, best first (at most `maxRings` of them). */
  rings: Ring[]
  /** All closed rings the search found. */
  total: number
  /**
   * How many of them have no recognition site left, which are the rings the reaction leaves standing (a ring that still has a site is cut again). The count is exact for the
   * rings that were built (the best `maxRings`) and goes by the fragments' own site counts beyond them.
   */
  siteFree: number
  /** The search stopped before every arrangement was tried (step limit or ring limit), so `total` may be short and a better ring may exist. */
  truncated: boolean
}

// ---- cut layout ---------------------------------------------------------------

/** Offset of `pos` from `start` going forward on a circle of length `n`. */
const inExtent = (pos: number, start: number, len: number, n: number) => mod(pos - start, n) < len

export function cutPointsOf(seq: string, circular: boolean, enzyme: Enzyme): { cuts: CutPoint[]; blunt: boolean } {
  const n = seq.length
  const found = getCutsitesFromSequence(seq, circular, [enzyme as never]) as unknown as Record<string, Cutsite[]>
  const raw = Object.values(found).flat()
  const cuts: CutPoint[] = []
  let blunt = false
  for (const c of raw) {
    if (typeof c.topSnipPosition !== 'number' || typeof c.bottomSnipPosition !== 'number') continue
    const t = mod(c.topSnipPosition, n)
    const b = mod(c.bottomSnipPosition, n)
    const d = mod(b - t, n)
    if (d === 0) {
      blunt = true
      continue
    }
    // 5' overhang: the top strand is cut first, the overhang starts at the top cut. 3' overhang:
    // the bottom strand is cut first, the region starts at the bottom cut. Either way the region
    // is read in top-strand sense, which is what two ends are compared on.
    const fivePrime = d <= n / 2
    const regionStart = fivePrime ? t : b
    const regionLen = fivePrime ? d : n - d
    cuts.push({
      top: t,
      bottom: b,
      overhang: circSlice(seq, regionStart, regionLen),
      siteStart: c.recognitionSiteRange?.start ?? c.start,
    })
  }
  cuts.sort((x, y) => x.top - y.top)
  return { cuts, blunt }
}

/**
 * Fragments between consecutive cuts of one plasmid, as positions only.
 *
 * TWO SITES THAT MAKE THE VERY SAME CUT ARE ONE CUT of the molecule (whole-app review stage 2, gg-04): a circle cut once is one fragment of n, not two
 * fragments of n that every ring is found through twice. Each of the two stays a site of the fragment that carries it (`siteCount`, `sites`).
 *
 * A PIECE BETWEEN TWO CUTS IS A FRAGMENT ONLY WHERE ITS TWO STRANDS OVERLAP (ggB-02). The top strand of a piece runs from the top cut on its left to the top cut on its
 * right, the bottom strand from the bottom cut to the bottom cut, and the two lie shifted against each other by the overhang. Where the cuts are no further apart than
 * the overhang is long the strands do not meet: they are two single strands, not a double-stranded piece, and no ring can close through them. The piece is left out.
 */
export function cutLayout(sequence: string, circular: boolean, enzyme: Enzyme): CutLayout {
  const seq = sequence.toUpperCase()
  const n = seq.length
  if (!n) return { n, sites: 0, blunt: false, spans: [] }
  const { cuts: sites, blunt } = cutPointsOf(seq, circular, enzyme)
  const seen = new Set<string>()
  const cuts = sites.filter((c) => {
    const key = `${c.top}:${c.bottom}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
  const m = cuts.length
  const spans: FragmentSpan[] = []
  // A linear molecule has no fragment around the origin: its two end pieces carry a free end and
  // cannot close a ring.
  const count = circular ? m : Math.max(0, m - 1)
  for (let i = 0; i < count; i++) {
    const a = cuts[i]
    const b = cuts[(i + 1) % m]
    const topLen = m === 1 ? n : mod(b.top - a.top, n) || n
    const botLen = m === 1 ? n : mod(b.bottom - a.bottom, n) || n
    if (topLen <= a.overhang.length) continue
    let siteCount = 0
    for (const c of sites) if (inExtent(c.siteStart, a.top, topLen, n)) siteCount++
    spans.push({ index: spans.length, left: a.overhang, right: b.overhang, topStart: a.top, topLen, botStart: a.bottom, botLen, siteCount })
  }
  return { n, sites: sites.length, blunt, spans }
}

export function digestPart(part: SourcePart, enzyme: Enzyme): PartDigest {
  const seq = part.sequence.toUpperCase()
  const layout = cutLayout(seq, part.circular, enzyme)
  const fragments: Fragment[] = layout.spans.map((s) => {
    const fwd = circSlice(seq, s.topStart, s.topLen)
    return { ...s, partId: part.id, fwd, rev: revComp(circSlice(seq, s.botStart, s.botLen)), length: fwd.length }
  })
  return { part, layout, fragments }
}

/**
 * Whether a part takes part in an assembly: it leaves a fragment, and the cuts of its layout leave an overhang (a blunt end joins anything, so no ring is derived from it). The second half is not implied
 * by the first: for BarI and CspCI the cutsite finder reports a cut that lies off the end of a LINEAR part as a cut with both strands cut at the end of the sequence, `cutPointsOf` reads it as a blunt cut
 * beside the real ones, and the layout is blunt with a fragment (measured 27.11.2026 over 780 thousand layouts of the 353 enzymes of the app and 300 random ones: no other enzyme does). Such a part is not used.
 */
export const takesPartInAnAssembly = (d: PartDigest): boolean => d.fragments.length > 0 && !d.layout.blunt

// ---- ring closure --------------------------------------------------------------

function orientedEnds(f: Fragment, flipped: boolean): { left: string; right: string; seq: string } {
  return flipped ? { left: revComp(f.right), right: revComp(f.left), seq: f.rev } : { left: f.left, right: f.right, seq: f.fwd }
}

export function countSites(sequence: string, circular: boolean, enzyme: Enzyme): number {
  if (!sequence) return 0
  const found = getCutsitesFromSequence(sequence, circular, [enzyme as never]) as unknown as Record<string, Cutsite[]>
  return Object.values(found).reduce((s, list) => s + list.length, 0)
}

/**
 * Every closed ring that takes exactly ONE fragment from each plasmid, ranked: fewest recognition
 * sites left, then fewest parts reversed. More than one closed ring is normal when overhangs are
 * shared or are reverse complements of one another; the caller reports how many there are.
 *
 * THE RANKING COMES AFTER THE SEARCH, ON EVERYTHING IT FOUND (code review 12.11.2026). The search used to stop at the
 * first 200 closed rings and rank those, so the best ring could be missing; and a ring is only worth building (its
 * sequence, a count of the recognition sites in it) once it is among the best, so the search keeps the cheap form of
 * every closed ring (its fragments) and builds the `maxRings` best. The cheap key is the sum of the fragments' own site
 * counts, which is what `countSites` finds in the joined ring except where a junction makes or breaks a site; the
 * rings built are ranked again by the real count.
 */
export function solveRings(digests: PartDigest[], enzyme: Enzyme, opts: { maxRings?: number; maxSteps?: number; maxFound?: number } = {}): RingSearch {
  const maxRings = opts.maxRings ?? 200
  const maxSteps = opts.maxSteps ?? 400_000
  const maxFound = opts.maxFound ?? 20_000
  const usable = digests.filter(takesPartInAnAssembly)
  if (!usable.length || usable.length !== digests.length) return { rings: [], total: 0, siteFree: 0, truncated: false }
  const n = usable.length
  const found: { frag: Fragment; part: SourcePart; flipped: boolean }[][] = []
  let steps = 0
  let truncated = false
  const used = new Array<boolean>(n).fill(false)
  const chain: { frag: Fragment; part: SourcePart; flipped: boolean }[] = []

  const dfs = (end: string, startLeft: string, count: number) => {
    if (truncated) return
    if (++steps > maxSteps) {
      truncated = true
      return
    }
    if (count === n) {
      if (end === startLeft) {
        found.push(chain.slice())
        if (found.length >= maxFound) truncated = true
      }
      return
    }
    for (let k = 1; k < n; k++) {
      if (used[k]) continue
      for (const frag of usable[k].fragments) {
        for (const flipped of [false, true]) {
          const e = orientedEnds(frag, flipped)
          if (e.left !== end) continue
          used[k] = true
          chain.push({ frag, part: usable[k].part, flipped })
          dfs(e.right, startLeft, count + 1)
          chain.pop()
          used[k] = false
          if (truncated) return
        }
      }
    }
  }

  used[0] = true
  for (const frag of usable[0].fragments) {
    const e = orientedEnds(frag, false)
    chain.push({ frag, part: usable[0].part, flipped: false })
    dfs(e.right, e.left, 1)
    chain.pop()
    if (truncated) break
  }

  const cheap = found.map((links) => {
    const flips = links.filter((l) => l.flipped).length
    return { links, sites: links.reduce((s, l) => s + l.frag.siteCount, 0), reversed: Math.min(flips, n - flips) }
  })
  cheap.sort((a, b) => a.sites - b.sites || a.reversed - b.reversed) // stable: ties keep the order the search found them in
  const rings: Ring[] = cheap.slice(0, maxRings).map(({ links }) => {
    const placements: Placement[] = links.map((l) => {
      const e = orientedEnds(l.frag, l.flipped)
      return { fragment: l.frag, part: l.part, flipped: l.flipped, left: e.left, right: e.right, seq: e.seq }
    })
    return ringOf(placements, enzyme)
  })
  rings.sort((a, b) => a.sites - b.sites || a.reversed - b.reversed)
  const siteFree = rings.filter((r) => r.sites === 0).length + cheap.slice(maxRings).filter((c) => c.sites === 0).length
  return { rings, total: found.length, siteFree, truncated }
}

function ringOf(placements: Placement[], enzyme: Enzyme): Ring {
  const sequence = placements.map((p) => p.seq).join('')
  const flips = placements.filter((p) => p.flipped).length
  return {
    placements,
    sequence,
    length: sequence.length,
    sites: countSites(sequence, true, enzyme),
    reversed: Math.min(flips, placements.length - flips),
  }
}

/**
 * Read the ring in the direction a system names its overhangs (most named overhangs forward) and
 * start it at the first named overhang, so a GreenGate product begins at A. Without names the ring
 * is left as found.
 */
export function orientRing(ring: Ring, order: ReadonlyMap<string, number>): Ring {
  if (!order.size) return ring
  const named = (ps: Placement[]) => ps.reduce((s, p) => s + (order.has(p.left) ? 1 : 0) + (order.has(p.right) ? 1 : 0), 0)
  let ps = ring.placements
  const flipAll = (list: Placement[]): Placement[] =>
    list
      .slice()
      .reverse()
      .map((p) => {
        const flipped = !p.flipped
        const e = orientedEnds(p.fragment, flipped)
        return { ...p, flipped, left: e.left, right: e.right, seq: e.seq }
      })
  const reversedPs = flipAll(ps)
  if (named(reversedPs) > named(ps)) ps = reversedPs
  let first = 0
  let best = Infinity
  ps.forEach((p, i) => {
    const o = order.get(p.left)
    if (o !== undefined && o < best) {
      best = o
      first = i
    }
  })
  const rotated = first === 0 ? ps : [...ps.slice(first), ...ps.slice(0, first)]
  const sequence = rotated.map((p) => p.seq).join('')
  return { ...ring, placements: rotated, sequence, length: sequence.length }
}

// ---- product -------------------------------------------------------------------

export interface ProductFeature {
  name: string
  type: string
  start: number
  end: number
  /** A joined feature (the exons of a CDS): its segments in the product, 0-based inclusive and ascending; `start` and `end` are those of the first and the last. The GenBank writer makes `join(...)` of them. */
  locations?: { start: number; end: number }[]
  strand: 1 | -1
  notes: Record<string, string[]>
}

export interface ProductData {
  name: string
  sequence: string
  circular: true
  features: ProductFeature[]
}

export interface ExtentPiece {
  lo: number
  hi: number
  whole: boolean
  /** The feature goes on past the extent's first base / past its last base. */
  cutStart: boolean
  cutEnd: boolean
  /** Length of the whole feature: the bases of its exons where it is joined. */
  flen: number
  /** A joined feature: the exons that lie inside the extent (extent-relative, inclusive, ascending; two or more, absent where only one is inside, which is then the range from `lo` to `hi`). */
  exons?: { lo: number; hi: number }[]
}

/**
 * Pieces of a feature that lie inside an extent, in extent-relative coordinates (inclusive): `annotationPieces` (util/rangeGeometry.ts, the one clipping of an annotation to a stretch of a circle),
 * not joined, so a feature over the whole circle that begins inside the extent is two pieces, its end and its beginning, each saying that the feature goes on.
 *
 * A JOINED FEATURE (the exons of a CDS, `join(...)`) is clipped exon by exon (`joinedAnnotationPieces`, the same clipping the parts of Custom cloning get): of each piece the exons inside it are kept, the
 * piece runs from the first to the last of them, and a piece that holds none of them (the extent lies in an intron) is none. `flen` counts the bases of all its exons, so that a note says "920 of 2652 bp" and not
 * the stretch with its introns. Before this a joined feature was ONE range from its first base to its last, and a product drew and wrote the intron as coding.
 */
export function clipToExtent(f: SourceFeature, extStart: number, extLen: number, n: number): ExtentPiece[] {
  const pieces = annotationPieces(f.start, f.end, extStart, extLen, n)
  const exons = joinedSegmentsOf(f.locations)
  if (!exons.length) return pieces.map((p) => ({ lo: p.from, hi: p.to - 1, whole: p.to - p.from === p.length, cutStart: p.cutStart, cutEnd: p.cutEnd, flen: p.length }))
  return joinedAnnotationPieces(pieces, exons, extStart, extLen, n).map((j) => ({
    lo: j.from,
    hi: j.to - 1,
    whole: j.piece.to - j.piece.from === j.piece.length,
    cutStart: j.piece.cutStart,
    cutEnd: j.piece.cutEnd,
    flen: j.bases,
    ...(j.exons.length > 1 ? { exons: j.exons.map((e) => ({ lo: e.from, hi: e.to - 1 })) } : {}),
  }))
}

/** Does any part of the feature lie inside the extent? (What a fragment "contains", for searching.) */
export function featureTouchesExtent(f: SourceFeature, extStart: number, extLen: number, n: number): boolean {
  return clipToExtent(f, extStart, extLen, n).length > 0
}

/**
 * The product as a document: the sequence plus the annotations of every part, moved to product
 * coordinates, plus one annotation per part named after its plasmid (except the parts of `unmarked`, the ids the user switched off). A feature crossing a cut is
 * drawn up to the edge and says so (`productFeatureOf`: a sign by the name, a note), except a primer, which
 * is dropped: half a primer annotation is not a smaller truth (project catalogue, "Primer / oligo database").
 * A joined feature (the exons of a CDS, `join(...)`) keeps its exons: those inside the fragment are carried, each cut to the fragment's edge, mirrored with a part that lies reversed, and the sign
 * and the note count the bases of the exons (`clipToExtent`); where the fragment holds one exon only, the feature is that exon as an ordinary range.
 */
export function productOf(ring: Ring, label: (overhang: string) => string, name: string, unmarked: ReadonlySet<string> = new Set()): ProductData {
  const features: ProductFeature[] = []
  let offset = 0
  ring.placements.forEach((p, i) => {
    const n = p.part.sequence.length
    const [extStart, extLen] = p.flipped ? [p.fragment.botStart, p.fragment.botLen] : [p.fragment.topStart, p.fragment.topLen]
    const len = p.seq.length
    // `unmarked`: the ids of the parts that are NOT written as a feature named after their plasmid (the user's choice per part); the annotations of the plasmid stay either way
    if (!unmarked.has(p.part.id)) {
      features.push({
        name: p.part.name,
        type: 'misc_feature',
        start: offset,
        end: offset + len - 1,
        strand: p.flipped ? -1 : 1,
        notes: { note: [`assembly part ${i + 1} of ${ring.placements.length}; overhangs ${label(p.left)}-${label(p.right)}`] },
      })
    }
    for (const f of p.part.features) {
      if (f.type.toLowerCase() === 'source') continue
      for (const piece of clipToExtent(f, extStart, extLen, n)) {
        if (isHalfAPrimer(f, piece.whole)) continue
        // the piece as an annotation of the part, counted from the extent's first base; a part that lies reversed turns it round (positions, the exons of a joined feature, strand, a one-sided arrow, the cut ends)
        const own: PartAnnotation = {
          name: f.name,
          type: f.type,
          start: piece.lo,
          end: piece.hi,
          ...(piece.exons ? { locations: piece.exons.map((e) => ({ start: e.lo, end: e.hi })) } : {}),
          strand: f.strand,
          qualifiers: f.qualifiers,
          arrowheadType: f.arrowheadType,
          clipped: piece.whole ? undefined : true,
          clippedStart: piece.cutStart,
          clippedEnd: piece.cutEnd,
          fullLength: piece.flen,
        }
        const a = p.flipped ? reversedAnnotation(own, extLen) : own
        const exons = a.locations?.map((e) => ({ start: offset + e.start, end: offset + e.end }))
        features.push(productFeatureOf(a, { start: offset + a.start, end: offset + a.end, locations: exons }, 'part'))
      }
    }
    offset += len
  })
  return { name, sequence: ring.sequence, circular: true, features }
}

/**
 * The name the user typed for the product, as a safe file and window name: characters a file name cannot
 * hold become '_', leading dots and trailing dots or spaces go, the length is capped. Empty after cleaning
 * means "use the fallback" (the default name), never an empty file name.
 */
const INVALID_IN_FILE_NAMES = new Set(['<', '>', ':', '"', '/', '|', '?', '*', String.fromCharCode(92)])
export function productFileName(raw: string, fallback: string): string {
  const cleaned = [...raw]
    .map((c) => (INVALID_IN_FILE_NAMES.has(c) || c.charCodeAt(0) < 32 ? '_' : c))
    .join('')
    .trim()
    .replace(/^[.]+/, '')
    .replace(/[. ]+$/, '')
    .slice(0, 100)
  return cleaned || fallback
}

// ---- partial states: what is missing ---------------------------------------------

export interface ChainLink {
  partId: string
  left: string
  right: string
}

export interface Chain {
  /** The plasmids in chain order, with the overhangs they present in the chain's direction. */
  links: ChainLink[]
  left: string
  right: string
}

/**
 * Join the selected plasmids into chains by overhang identity, greedily, so the window can say what
 * is still missing. Fragments without a recognition site are preferred (a fresh insert or a vector
 * backbone); this is a hint, the exact answer is `solveRings`.
 */
export function chainsOf(digests: PartDigest[]): Chain[] {
  type Link = { id: string; left: string; right: string }
  const pool: { id: string; options: Fragment[] }[] = digests
    .filter(takesPartInAnAssembly)
    .map((d) => {
      const free = d.fragments.filter((f) => f.siteCount === 0)
      return { id: d.part.id, options: free.length ? free : d.fragments }
    })
  const chains: Chain[] = []
  const taken = new Set<string>()
  for (const seed of pool) {
    if (taken.has(seed.id)) continue
    taken.add(seed.id)
    const first = seed.options[0]
    const links: Link[] = [{ id: seed.id, left: first.left, right: first.right }]
    let grew = true
    while (grew) {
      grew = false
      for (const cand of pool) {
        if (taken.has(cand.id)) continue
        const match = ((): Link | null => {
          for (const f of cand.options)
            for (const flipped of [false, true]) {
              const e = orientedEnds(f, flipped)
              if (e.left === links[links.length - 1].right) return { id: cand.id, left: e.left, right: e.right }
              if (e.right === links[0].left) return { id: cand.id, left: e.left, right: e.right }
            }
          return null
        })()
        if (!match) continue
        taken.add(cand.id)
        if (match.left === links[links.length - 1].right) links.push(match)
        else links.unshift(match)
        grew = true
      }
    }
    chains.push({
      links: links.map((l) => ({ partId: l.id, left: l.left, right: l.right })),
      left: links[0].left,
      right: links[links.length - 1].right,
    })
  }
  return chains
}
