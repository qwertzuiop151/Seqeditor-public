// Type IIS digest and ligation on the sequence (pure). A linear molecule is cut at every site of the enzyme into pieces;
// each end of a piece is blunt (a molecule end) or carries a 5' overhang written on the top strand. Two ends ligate when
// the overhangs pair. The geometry of the cut (where the top and the bottom strand are cut) is the enzyme's own, read by
// the Golden Gate core (assemble.ts cutPointsOf), never typed in here.
import type { Enzyme } from '../../enzymes/enzymeTypes'
import { cutPointsOf, countSites } from '../goldengate/assemble'
import { revComp } from '../../util/dna'
import { pairKind, type PairKind } from './overhangPairing'

export interface Piece {
  /** The top strand of the piece, from the top cut on the left to the top cut on the right. */
  top: string
  /** Recognition sites of the enzyme inside the piece (a tail stub carries its site; a part must not). */
  sites: number
  /** Top-sense overhang at the left end, null where the end is blunt (a molecule end). */
  left: string | null
  right: string | null
  /** Where the top strand starts in the molecule that was cut. */
  start: number
}

interface Digest {
  pieces: Piece[]
  /** Recognition sites in the whole molecule, cut or not. */
  sites: number
  /** The enzyme leaves no overhang (blunt): nothing here ligates by overhang. */
  blunt: boolean
}

/** Cut with one enzyme or with several in the same tube (the cuts of all of them, in order along the top strand). */
export function digestLinear(seq: string, enzyme: Enzyme | readonly Enzyme[]): Digest {
  const s = seq.toUpperCase()
  const n = s.length
  const enzymes = Array.isArray(enzyme) ? (enzyme as readonly Enzyme[]) : [enzyme as Enzyme]
  const total = enzymes.reduce((sum, e) => sum + countSites(s, false, e), 0)
  const found = enzymes.map((e) => cutPointsOf(s, false, e))
  const blunt = found.some((f) => f.blunt)
  const cuts = found.flatMap((f) => f.cuts).sort((a, b) => a.top - b.top)
  const inside = cuts.filter((c) => c.top > 0 && c.top < n && c.bottom > 0 && c.bottom < n)
  const pieces: Piece[] = []
  for (let i = 0; i <= inside.length; i++) {
    const a = i === 0 ? null : inside[i - 1]
    const b = i === inside.length ? null : inside[i]
    const topStart = a ? a.top : 0
    const topEnd = b ? b.top : n
    // the footprint of the piece reaches to the bottom strand's cut as well
    const lo = Math.min(topStart, a ? a.bottom : 0)
    const hi = Math.max(topEnd, b ? b.bottom : n)
    const sites = cuts.filter((c) => c.siteStart >= lo && c.siteStart < hi).length
    pieces.push({ top: s.slice(topStart, topEnd), sites, left: a ? a.overhang : null, right: b ? b.overhang : null, start: topStart })
  }
  return { pieces, sites: total, blunt }
}

/** The pieces that carry no site: what is left of a molecule once its tails are cut off. */
export const mainPieces = (d: Digest): Piece[] => d.pieces.filter((p) => p.sites === 0)

/**
 * The piece an annealed duplex is in a ligation, made from its TWO OLIGOS (5' to 3', as ordered) and not from the design: `top` carries the overhang of the left end (its first `leftLen` bases) and
 * `bottom` the overhang of the right end (its first `rightLen` bases), the rest of the two oligos is the core they pair over. A sentence says why not where the two do not pair over their core or
 * a recognition site of an enzyme of the tube lies in the molecule they make. `molecule` is the duplex written on the top strand, the right overhang included.
 */
export function duplexPiece(top: string, bottom: string, leftLen: number, rightLen: number, enzymes: readonly Enzyme[]): { piece: Piece; molecule: string } | string {
  const t = top.toUpperCase()
  const b = bottom.toUpperCase()
  if (t.length <= leftLen || b.length <= rightLen) return `the oligos (${t.length} and ${b.length} nt) are not longer than their overhangs (${leftLen} and ${rightLen} nt)`
  const core = t.slice(leftLen)
  if (revComp(b.slice(rightLen)) !== core) return `the two oligos do not pair over their core (${core.length} nt on the top oligo, ${b.length - rightLen} nt on the bottom oligo)`
  const right = revComp(b.slice(0, rightLen))
  const molecule = t + right
  const sites = enzymes.reduce((n, e) => n + countSites(molecule, false, e), 0)
  if (sites) return `a recognition site of the enzyme lies in the molecule the two oligos make (${sites} site${sites === 1 ? '' : 's'})`
  return { piece: { top: t, sites: 0, left: t.slice(0, leftLen), right, start: 0 }, molecule }
}

interface Joined {
  /** The top strand of the joined molecule. */
  sequence: string
  /** The last right end meets the first left end: a ring. */
  circular: boolean
}

/** Ligate `chain` in order; null when a neighbouring pair of ends does not pair. */
export function joinInOrder(chain: readonly Piece[]): Joined | null {
  if (!chain.length) return null
  for (let i = 0; i + 1 < chain.length; i++) {
    const r = chain[i].right
    if (r === null || r !== chain[i + 1].left) return null
  }
  const first = chain[0]
  const last = chain[chain.length - 1]
  const circular = last.right !== null && first.left !== null && last.right === first.left
  return { sequence: chain.map((p) => p.top).join(''), circular }
}

interface EndPairing {
  a: string
  aSide: 'left' | 'right'
  b: string
  bSide: 'left' | 'right'
  /** The overhang of the first end, written on the top strand. */
  overhang: string
  /** The overhang of the second end, written on the top strand (differs from `overhang` for a pairing that is not a full one). */
  other: string
  kind: PairKind
}

/**
 * Every pair of ends in a tube that can pair (see overhangPairing.ts): right with left, or one piece turned round (right with right,
 * left with left), the overhangs of the same length or of different lengths when several enzymes work in the tube. An end with a
 * second copy of its own kind counts too (a palindromic overhang closes onto itself).
 */
export function endPairings(pieces: readonly { id: string; piece: Piece }[]): EndPairing[] {
  type End = { id: string; side: 'left' | 'right'; w: string }
  const ends: End[] = []
  for (const { id, piece } of pieces) {
    if (piece.left !== null) ends.push({ id, side: 'left', w: piece.left })
    if (piece.right !== null) ends.push({ id, side: 'right', w: piece.right })
  }
  // the overhang an end really carries: a left end carries it on the top strand, a right end on the bottom strand
  const physical = (e: End) => (e.side === 'left' ? e.w : revComp(e.w))
  const out: EndPairing[] = []
  for (let i = 0; i < ends.length; i++) {
    for (let j = i; j < ends.length; j++) {
      const x = ends[i]
      const y = ends[j]
      const kind = pairKind(physical(x), physical(y))
      if (!kind) continue
      out.push({ a: x.id, aSide: x.side, b: y.id, bSide: y.side, overhang: x.w, other: y.w, kind })
    }
  }
  return out
}
