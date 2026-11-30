// An annealed oligo duplex for a Type IIS slot: a part made from two synthetic oligos that anneal and present the sticky ends its two neighbours need, so that no PCR makes it. Pure.
//
// THE GEOMETRY. The part lies between two junctions of a Type IIS reaction, each with an overhang window the planner chose (the planner reads the windows off the construct; the neighbours' primers carry the
// bases of the part that the windows leave to them). The duplex is
//     top    = left overhang + core                       (5' to 3', the strand of the construct)
//     bottom = reverse complement of (core + right overhang)
// so each end presents a 5' single-stranded overhang (the top oligo at the left end, the bottom oligo at the right end) and the double-stranded part is the core. The top oligo is cut from the construct
// from the start of the left window to the start of the right window; the bottom oligo covers the core and the right window. Ligated, the finished strand reads the construct.
//
// THE RULES it keeps, as numbers: each oligo at most `maxPrimerLen`; the core at least `minAnnealLen` (the shortest stretch that pairs) and at most `maxDuplexCore`; the 3' end of each oligo (the
// last five nt) carries at least `clampGc` G/C; no recognition site of an enzyme of the tube lies in the oligos or across their ends. No Tm is read: the oligos are cut from the construct, and the
// windows are the planner's.
import { circSlice } from '../../util/circular'
import { gcCount, indicesOf, revComp } from '../../util/dna'
import { positionOnCircle } from './primerDesign'
import { CLAMP_WINDOW } from './shortParts'
import type { CloningRules } from './cloningTypes'
import type { Molecule } from './typeIISPrimers'

/** An overhang window of a junction: where it starts on the construct (0-based, a circle) and its bases. */
export interface DuplexWindow {
  start: number
  seq: string
}

export interface Duplex {
  /** 5' to 3'. */
  top: string
  bottom: string
  leftOverhang: string
  rightOverhang: string
  /** The double-stranded part. */
  core: string
}

/**
 * The duplex of `m` between the two windows, or null where they leave no core (the windows overlap or stand the wrong way round). The windows may lie inside the part or beyond its ends (within the
 * reach the planner allows): the duplex then holds a few bases of a neighbour, and the neighbour's primer carries the bases of the part that lie outside the windows.
 */
export function duplexOf(target: string, m: Molecule, left: DuplexWindow, right: DuplexWindow): Duplex | null {
  const n = target.length
  const relLeft = positionOnCircle(left.start, m.start, m.length, n)
  const relRight = positionOnCircle(right.start, m.start, m.length, n)
  const kL = left.seq.length
  const kR = right.seq.length
  if (relRight - (relLeft + kL) < 1) return null
  const top = circSlice(target, left.start, relRight - relLeft)
  const core = top.slice(kL)
  const rightOverhang = circSlice(target, right.start, kR)
  return { top, bottom: revComp(core + rightOverhang), leftOverhang: top.slice(0, kL), rightOverhang, core }
}

export interface DuplexProblems {
  /** What no setting turns into a label: the oligos or the core are too long or too short, or a recognition site lies in them. */
  hard: string[]
  /** The clamp of a 3' end that misses the rule (a label where the rules allow a miss, else a reason to refuse the windows). */
  clamp: string[]
}

/**
 * What is wrong with a duplex, with the numbers. `sites` are the recognition sites of every enzyme of the tube (upper case): none may lie in the oligos or across their ends, which is read on
 * `around` (the construct from `longest site - 1` bases before the start of the left window to as many behind the end of the bottom oligo).
 */
export function duplexProblems(d: Duplex, around: string, sites: readonly string[], rules: CloningRules): DuplexProblems {
  const hard: string[] = []
  const clamp: string[] = []
  if (d.core.length < rules.minAnnealLen) hard.push(`the core of ${d.core.length} nt is shorter than the ${rules.minAnnealLen} nt that the two oligos pair`)
  if (d.core.length > rules.maxDuplexCore) hard.push(`the core of ${d.core.length} nt is ${d.core.length - rules.maxDuplexCore} nt over the limit of ${rules.maxDuplexCore} nt`)
  for (const [which, oligo] of [['top', d.top], ['bottom', d.bottom]] as const) {
    if (oligo.length > rules.maxPrimerLen) hard.push(`the ${which} oligo of ${oligo.length} nt is ${oligo.length - rules.maxPrimerLen} nt over the limit of ${rules.maxPrimerLen} nt`)
    const gc = gcCount(oligo.slice(-CLAMP_WINDOW))
    if (gc < rules.clampGc) clamp.push(`the last five nt of the ${which} oligo carry ${gc} G/C (minimum ${rules.clampGc})`)
  }
  for (const site of sites) {
    const both = [site, revComp(site)]
    const hits = new Set(both.flatMap((s) => indicesOf(around, s)))
    if (hits.size) hard.push(`a recognition site (${site}) lies in the oligos or across their ends`)
  }
  return { hard, clamp }
}

/** The construct around a duplex as `duplexProblems` reads it: from `reach` bases before its top oligo to `reach` bases behind its bottom oligo (a site of `reach + 1` bases that crosses an end shows). */
export function contextOf(target: string, left: DuplexWindow, d: Duplex, reach: number): string {
  return circSlice(target, left.start - reach, d.top.length + d.rightOverhang.length + 2 * reach)
}
