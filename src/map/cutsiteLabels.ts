// Making restriction cut-site labels READABLE on the circular and linear maps (issue #71).
//
// Both maps drew one `<text>` per cut mark at the cut position. Measured on pDC128 with the whole
// enzyme universe displayed: 606 distinct cut positions carrying 1441 labels, with up to TWELVE
// names on a single base — every one of them at identical coordinates. The result is an unreadable
// smear exactly where the user is trying to read.
//
// Two separate causes, and neither fixes the other:
//
//   1. The SAME cut under many names. Isoschizomers are separate entries in the enzyme universe, so
//      one cut appears as `MspI`, `HpaII`, `HapII`, `UbaN13I`, … once all of them are displayed.
//      Renaming them to the lab's kit sheet used to fold some of those together (measured 1441 →
//      1278 labels) — that is GONE since 2026-07-29 (issue #82): a label now says the name that was
//      ticked, never a substitute. The clustering below does the collapsing on its own, by POSITION,
//      which is the honest version of the same reduction: the names stay distinct, they just share
//      one label with a "+n" and a tooltip listing every one of them.
//   2. DIFFERENT enzymes cutting at the same base. `AvaII`(ggwcc), `Cfr45I`(ggncc) and `Hin1II`(catg)
//      genuinely snip the same phosphate. No naming rule may merge those — they are different
//      enzymes — so after step 1, 334 of 606 positions still stacked more than one label.
//
// So this module does the two things that remain: collapse everything sharing a cut position into
// ONE cluster with a "+n" label, and hand the maps a tier assignment so clusters that are merely
// CLOSE (not equal) are drawn on staggered rows instead of on top of each other. The tiering is
// pure and scalar — the linear map feeds it pixel x, the circular map arc length — because a project
// rule wants one layer for all views, not a copy per map.
//
// The "+n" is a truncation, so it must not be a dead end: the full membership travels with the
// cluster (`names`) for the label's tooltip, and the same position's complete list is what the
// "Enzymes cutting here" dialog shows.

import type { CutsiteMark } from './useCutsites'
import { labStockNumber } from '../enzymes/labStockCatalog'
import { formatNumber } from '../util/formatNumber'

/** Cut-site label metrics, shared so the two maps cannot drift apart. */
export const CUT_FONT_SIZE = 9
/** How many staggered rows a map may spread labels over before it stops trying. */
export const CUT_LABEL_TIERS = 4
/**
 * Vertical (linear) / radial (circular) distance between two tiers, in pixels.
 *
 * MEASURED, not chosen: a 9 px SVG <text> reports a client rect about 11 px tall, so the first
 * value here (11) put consecutive tiers exactly edge to edge and they still overprinted — the live
 * harness found two overlapping pairs on the linear map while the unit tests were green, because
 * the tests assert the tier ASSIGNMENT and only the browser knows the glyph box.
 */
export const CUT_TIER_HEIGHT = 13

export interface CutsiteCluster {
  id: string
  /** The bp where the top strand is cut — every member shares it. */
  position: number
  /** Cut multiplicity of the leading enzyme, for the existing colour rule. */
  cuts: number
  /** What to draw: the leading name, plus "+n" when the cluster holds more. */
  label: string
  /** Every distinct display name at this position, leading name first. */
  names: string[]
}

/** Sort key for the name shown first: the lab's own enzymes lead, then alphabetical. */
function leadRank(name: string): [number, string] {
  return [labStockNumber(name) === undefined ? 1 : 0, name.toLowerCase()]
}

/**
 * Collapse cut marks into one cluster per cut position, named the way the user names enzymes.
 * Input order is irrelevant; output is sorted by position.
 */
export function clusterCutsites(marks: CutsiteMark[]): CutsiteCluster[] {
  const byPosition = new Map<number, { names: Map<string, number>; cuts: number }>()
  for (const mark of marks) {
    const entry = byPosition.get(mark.position) ?? { names: new Map<string, number>(), cuts: mark.cuts }
    // The enzyme's OWN name — the one the user ticked, which is what put this mark on the map.
    const shown = mark.name
    // Keep the LOWEST cut count seen for a name: that is what the colour rule means by
    // "single/double cutter", and a name that is a unique cutter should not be recoloured by an
    // isoschizomer that happens to cut more often.
    const prev = entry.names.get(shown)
    entry.names.set(shown, prev === undefined ? mark.cuts : Math.min(prev, mark.cuts))
    entry.cuts = Math.min(entry.cuts, mark.cuts)
    byPosition.set(mark.position, entry)
  }

  const out: CutsiteCluster[] = []
  for (const [position, entry] of byPosition) {
    const names = [...entry.names.keys()].sort((a, b) => {
      const [ra, na] = leadRank(a)
      const [rb, nb] = leadRank(b)
      return ra - rb || na.localeCompare(nb)
    })
    const extra = names.length - 1
    out.push({
      id: `cut:${position}`,
      position,
      cuts: entry.names.get(names[0]) ?? entry.cuts,
      label: extra > 0 ? `${names[0]} +${extra}` : names[0],
      names,
    })
  }
  out.sort((a, b) => a.position - b.position)
  return out
}

/** One label's placement need along a single scalar axis (pixels). */
export interface LabelExtent {
  /** Centre of the label on the axis. */
  at: number
  /** How much room it needs on that axis, in the same units. */
  size: number
}

/**
 * Assign each label a TIER (0 = nearest the map) such that no two labels in the same tier overlap.
 * Greedy over the axis: a label takes the lowest tier whose last occupant has already ended.
 *
 * Labels must be passed in axis order. When every tier is still occupied the label goes to the last
 * tier anyway rather than being dropped — a missing enzyme is a worse failure than a tight one, and
 * the caller cannot tell which name the user was looking for.
 */
export function assignLabelTiers(labels: LabelExtent[], tierCount: number): number[] {
  return assignIntervalTiers(labels.map(({ at, size }) => ({ from: at - size / 2, to: at + size / 2 })), tierCount)
}

/** The stretch of the axis one label covers (pixels). */
export interface LabelInterval {
  from: number
  to: number
}

/** `assignLabelTiers` for labels given by the stretch they cover; in axis order. */
export function assignIntervalTiers(labels: LabelInterval[], tierCount: number): number[] {
  const tiers = Math.max(1, tierCount)
  // The axis coordinate at which each tier becomes free again.
  const freeFrom = new Array<number>(tiers).fill(-Infinity)
  return labels.map(({ from, to }) => {
    let tier = tiers - 1
    for (let t = 0; t < tiers; t++) {
      if (freeFrom[t] <= from) {
        tier = t
        break
      }
    }
    freeFrom[tier] = Math.max(freeFrom[tier], to)
    return tier
  })
}

const TAU = Math.PI * 2

/**
 * Tiers for cut-site labels placed ROUND A CIRCLE (the Circular map), in the order the labels are given.
 * `angle` is the screen angle of the label point (0 = 3 o'clock, clockwise, as `geometry.bpToAngle` gives it).
 *
 * Two things a straight axis does not have (whole-app review 22.11.2026, both seen as overprinted names):
 *
 *  - THE ROOM A LABEL NEEDS ALONG THE CIRCLE DEPENDS ON WHERE IT STANDS. The text runs horizontally.
 *    At 3 and 9 o'clock the circle runs vertically there and a label needs its line height; at 12 and
 *    6 o'clock the circle runs horizontally and the label needs its whole WIDTH, on the side it is
 *    anchored to (it starts at its point right of the centre and ends at it left of the centre).
 *    Packing every label as 12 px of arc put five sites near 12 o'clock onto tiers 0, 1, 2, 3, 0 with
 *    the two tier-0 names 14 px apart and 21 to 26 px wide.
 *  - THE AXIS HAS NO END. Sorted by angle, the first and the last label are neighbours across the
 *    place where the angle jumps back to 0. The sweep therefore starts behind the WIDEST empty gap
 *    between two labels, so the jump lies where nothing can collide.
 */
export function circularLabelTiers(labels: { angle: number; text: string }[], radius: number, fontSize: number, tierCount: number): number[] {
  const n = labels.length
  if (n === 0) return []
  const norm = (a: number) => ((a % TAU) + TAU) % TAU
  const order = labels.map((l, i) => ({ i, angle: norm(l.angle) })).sort((a, b) => a.angle - b.angle)
  // behind the widest gap
  let first = 0
  let widest = -1
  for (let k = 0; k < n; k++) {
    const prev = order[(k - 1 + n) % n].angle
    const gap = norm(order[k].angle - prev) || (n === 1 ? TAU : 0)
    if (gap > widest) {
      widest = gap
      first = k
    }
  }
  const lineHeight = fontSize + 3
  const base = order[first].angle
  const sweep = Array.from({ length: n }, (_, k) => order[(first + k) % n])
  const intervals = sweep.map(({ i, angle }) => {
    const at = norm(angle - base) * radius
    const along = Math.abs(Math.sin(angle)) // how far the circle runs horizontally here: 1 at 12 and 6 o'clock
    const width = labelWidth(labels[i].text, fontSize) * along
    const height = lineHeight * Math.abs(Math.cos(angle))
    // The text grows away from its point: to the right when the point is right of the centre. Along
    // the circle (clockwise) that is forward where clockwise runs to the right, i.e. in the upper half.
    const rightOfCentre = Math.cos(angle) >= 0
    const clockwiseRunsRight = -Math.sin(angle) >= 0
    const forward = rightOfCentre === clockwiseRunsRight
    return { from: at - height / 2 - (forward ? 0 : width), to: at + height / 2 + (forward ? width : 0) }
  })
  const tiers = assignIntervalTiers(intervals, tierCount)
  const out = new Array<number>(n).fill(0)
  sweep.forEach(({ i }, k) => (out[i] = tiers[k]))
  return out
}

/**
 * The hover text for a cluster: where it cuts and EVERY enzyme there, with the kit number when the
 * lab stocks it. This is what keeps the "+n" from being a dead end — a truncated list that offers
 * no way to the rest is a wrong answer that looks right.
 */
export function cutsiteTitle(cluster: CutsiteCluster): string {
  const where = `Cuts at ${formatNumber(cluster.position)}`
  const listed = cluster.names.map((name) => {
    const nr = labStockNumber(name)
    return nr === undefined ? name : `${name} (#${nr})`
  })
  return `${where}\n${listed.join(', ')}`
}

/** Rough on-screen width of a label, without measuring the DOM (SVG text at a known font size). */
export function labelWidth(text: string, fontSize: number): number {
  // 0.58 em per character is a good average for the digits/letters enzyme names are made of; it is
  // only used to decide whether two labels would touch, so a few percent either way is harmless.
  return text.length * fontSize * 0.58
}
