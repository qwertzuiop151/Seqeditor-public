// BL-11 — pure coordinate / geometry math for the linear + circular maps.
//
// Kept free of React and the store so the zoom/pan/rotate math is unit-testable.
// Two coordinate models:
//   LINEAR  — a horizontal viewport showing [viewStartBp, viewStartBp+span];
//             zoom = pxPerBp (pixels per base), pan = viewStartBp. Zoom is
//             CONTINUOUS (float pxPerBp) and anchored on the cursor bp.
//   CIRCULAR— bp mapped to an angle around a centered ring; zoom scales the
//             radius (the plasmid grows gradually), rotation spins the map.

import { mod } from '../util/circular'
import { clamp } from '../util/num'

export const TAU = Math.PI * 2

/** Two angles this close to a full turn apart are the whole circle (what is left is rounding). */
const FULL_TURN_EPSILON = 1e-9
/** How far short of a full turn a text path round the whole circle stops (about 0.06 degrees). */
const FULL_TURN_SHORTFALL = 1e-3

/**
 * The selection a drag round the Circular map gives: pressed at `startBp`, then `travel` radians
 * round the circle (clockwise positive, at most one turn either way). Start and end are inclusive
 * bases in the order OVE wants them (start > end = across the origin).
 *
 * A FULL TURN IS THE WHOLE SEQUENCE AND STAYS IT. The end used to be `start + travel` taken modulo
 * the length, which for a whole turn is the start itself: the selection grew to all but one base
 * and then, as the turn completed, fell to a single base (whole-app review 22.11.2026). The travel
 * is now counted in bases and stops one short of the length, where the selection is everything.
 */
export function circleDragSelection(startBp: number, travel: number, seqLen: number, circular = true): { start: number; end: number } {
  if (seqLen <= 0) return { start: 0, end: 0 }
  const steps = Math.min(seqLen - 1, Math.round((Math.abs(travel) / TAU) * seqLen))
  // A LINEAR molecule drawn as a circle has two ends where the circle closes: a drag stops there instead of running on across it.
  // A linear sequence can hold no origin-wrapping selection (the fork's seqEditorNoWrapWhileDragging says the same for OVE's own
  // drag; whole-app review, map-04).
  if (!circular) {
    return travel >= 0
      ? { start: startBp, end: Math.min(seqLen - 1, startBp + steps) }
      : { start: Math.max(0, startBp - steps), end: startBp }
  }
  return travel >= 0 ? { start: mod(startBp, seqLen), end: mod(startBp + steps, seqLen) } : { start: mod(startBp - steps, seqLen), end: mod(startBp, seqLen) }
}

// Re-exported so existing `import { clamp } from './geometry'` call sites keep working;
// the implementation now lives in the shared util/num.
export { clamp }

/* ----------------------------------------------------------------------- */
/* Linear                                                                   */
/* ----------------------------------------------------------------------- */

export interface LinearView {
  viewStartBp: number // leftmost visible base (float allowed)
  pxPerBp: number // zoom
  widthPx: number // viewport width
}

export function bpToX(bp: number, v: LinearView): number {
  return (bp - v.viewStartBp) * v.pxPerBp
}

export function xToBp(x: number, v: LinearView): number {
  return v.viewStartBp + x / v.pxPerBp
}

// How many bases are visible at the current zoom. The pan/scroll step is kept
// <= this so no position is ever skipped over (BL-11 reachability requirement).
export function visibleBpSpan(v: Pick<LinearView, 'widthPx' | 'pxPerBp'>): number {
  return v.pxPerBp > 0 ? v.widthPx / v.pxPerBp : 0
}

// pxPerBp that fits the whole sequence into width (the zoomed-all-the-way-out
// floor for zoom).
export function fitPxPerBp(seqLen: number, widthPx: number): number {
  return seqLen > 0 && widthPx > 0 ? widthPx / seqLen : 1
}

// Clamp viewStart so the visible window stays within [0, seqLen]; when the whole
// sequence fits, center it.
export function clampViewStart(
  viewStartBp: number,
  v: Pick<LinearView, 'widthPx' | 'pxPerBp'>,
  seqLen: number,
): number {
  const span = visibleBpSpan(v)
  if (span >= seqLen) return (seqLen - span) / 2
  return clamp(viewStartBp, 0, seqLen - span)
}

// Continuous zoom keeping the base under `anchorX` fixed on screen.
export function zoomLinear(
  v: LinearView,
  factor: number,
  anchorX: number,
  bounds: { min: number; max: number },
): LinearView {
  const anchorBp = xToBp(anchorX, v)
  const pxPerBp = clamp(v.pxPerBp * factor, bounds.min, bounds.max)
  const viewStartBp = anchorBp - anchorX / pxPerBp
  return { viewStartBp, pxPerBp, widthPx: v.widthPx }
}

/* ----------------------------------------------------------------------- */
/* Circular                                                                 */
/* ----------------------------------------------------------------------- */

// bp -> angle (radians). 0 bp sits at 12 o'clock (top) and bases increase
// clockwise; rotationRad spins the whole map.
export function bpToAngle(bp: number, seqLen: number, rotationRad = 0): number {
  if (seqLen <= 0) return -Math.PI / 2 + rotationRad
  return (bp / seqLen) * TAU + rotationRad - Math.PI / 2
}

export interface Point {
  x: number
  y: number
}

export function pointOnCircle(cx: number, cy: number, r: number, angle: number): Point {
  return { x: cx + r * Math.cos(angle), y: cy + r * Math.sin(angle) }
}

// SVG path for an annular sector (a "thick arc" ring segment) from a0 to a1
// (a1 >= a0), between rInner and rOuter. Used to draw a stacked feature ring.
export function describeAnnularSector(
  cx: number,
  cy: number,
  rInner: number,
  rOuter: number,
  a0: number,
  a1: number,
): string {
  // THE WHOLE CIRCLE (Select all, a selection round the whole plasmid, a feature from the first to
  // the last base) cannot be one arc: its start and end are the same point, and SVG leaves out an
  // arc whose two ends coincide, so the band shrank to a radial line and nothing was drawn
  // (whole-app review 22.11.2026). A full ring is two half circles outside and, running the other
  // way so that it cuts the hole, two half circles inside.
  if (a1 - a0 >= TAU - FULL_TURN_EPSILON) {
    const half = (r: number, sweep: 0 | 1) => {
      const p0 = pointOnCircle(cx, cy, r, a0)
      const p1 = pointOnCircle(cx, cy, r, a0 + Math.PI)
      return `M ${p0.x} ${p0.y} A ${r} ${r} 0 1 ${sweep} ${p1.x} ${p1.y} A ${r} ${r} 0 1 ${sweep} ${p0.x} ${p0.y} Z`
    }
    return `${half(rOuter, 1)} ${half(rInner, 0)}`
  }
  const largeArc = a1 - a0 > Math.PI ? 1 : 0
  const oStart = pointOnCircle(cx, cy, rOuter, a0)
  const oEnd = pointOnCircle(cx, cy, rOuter, a1)
  const iEnd = pointOnCircle(cx, cy, rInner, a1)
  const iStart = pointOnCircle(cx, cy, rInner, a0)
  return [
    `M ${oStart.x} ${oStart.y}`,
    `A ${rOuter} ${rOuter} 0 ${largeArc} 1 ${oEnd.x} ${oEnd.y}`,
    `L ${iEnd.x} ${iEnd.y}`,
    `A ${rInner} ${rInner} 0 ${largeArc} 0 ${iStart.x} ${iStart.y}`,
    'Z',
  ].join(' ')
}

// SVG path for a DIRECTIONAL annular sector: like describeAnnularSector, but the
// strand-appropriate angular END tapers to a point at the band's mid-radius, giving
// the ring segment an arrowhead (issue #43 — circular primers/features show direction like
// the linear + sequence maps, a project rule). forward → the arrowhead is at the a1 end
// (points clockwise / 5'->3'); reverse → at the a0 end (points counter-clockwise). The
// head spans ~headPx of arc length at the mid-radius, capped to the sector's own span so
// a tiny feature degrades to a plain wedge. a1 >= a0.
export function describeDirectionalAnnularSector(
  cx: number,
  cy: number,
  rInner: number,
  rOuter: number,
  a0: number,
  a1: number,
  forward: boolean,
  headPx: number,
): string {
  const total = a1 - a0
  if (total <= 0) return describeAnnularSector(cx, cy, rInner, rOuter, a0, a1)
  const rMid = (rInner + rOuter) / 2
  const headAngle = Math.min(total, headPx / Math.max(rMid, 1))
  if (forward) {
    const aBody = a1 - headAngle
    const largeArc = aBody - a0 > Math.PI ? 1 : 0
    const oStart = pointOnCircle(cx, cy, rOuter, a0)
    const oBody = pointOnCircle(cx, cy, rOuter, aBody)
    const tip = pointOnCircle(cx, cy, rMid, a1)
    const iBody = pointOnCircle(cx, cy, rInner, aBody)
    const iStart = pointOnCircle(cx, cy, rInner, a0)
    return [
      `M ${oStart.x} ${oStart.y}`,
      `A ${rOuter} ${rOuter} 0 ${largeArc} 1 ${oBody.x} ${oBody.y}`,
      `L ${tip.x} ${tip.y}`,
      `L ${iBody.x} ${iBody.y}`,
      `A ${rInner} ${rInner} 0 ${largeArc} 0 ${iStart.x} ${iStart.y}`,
      'Z',
    ].join(' ')
  }
  const aBody = a0 + headAngle
  const largeArc = a1 - aBody > Math.PI ? 1 : 0
  const tip = pointOnCircle(cx, cy, rMid, a0)
  const oBody = pointOnCircle(cx, cy, rOuter, aBody)
  const oEnd = pointOnCircle(cx, cy, rOuter, a1)
  const iEnd = pointOnCircle(cx, cy, rInner, a1)
  const iBody = pointOnCircle(cx, cy, rInner, aBody)
  return [
    `M ${tip.x} ${tip.y}`,
    `L ${oBody.x} ${oBody.y}`,
    `A ${rOuter} ${rOuter} 0 ${largeArc} 1 ${oEnd.x} ${oEnd.y}`,
    `L ${iEnd.x} ${iEnd.y}`,
    `A ${rInner} ${rInner} 0 ${largeArc} 0 ${iBody.x} ${iBody.y}`,
    'Z',
  ].join(' ')
}

// SVG path for a BIDIRECTIONAL annular sector (issue #88): like describeDirectionalAnnularSector,
// but BOTH angular ends taper to a point at the band's mid-radius. Independent of strand — a feature
// that points both ways points both ways whichever strand it sits on. Each head is capped to half
// the sector so the two can never cross; below that the shape degrades to a plain lens.
export function describeBidirectionalAnnularSector(
  cx: number,
  cy: number,
  rInner: number,
  rOuter: number,
  a0: number,
  a1: number,
  headPx: number,
): string {
  const total = a1 - a0
  if (total <= 0) return describeAnnularSector(cx, cy, rInner, rOuter, a0, a1)
  const rMid = (rInner + rOuter) / 2
  const headAngle = Math.min(total / 2, headPx / Math.max(rMid, 1))
  const aBodyStart = a0 + headAngle
  const aBodyEnd = a1 - headAngle
  const largeArc = aBodyEnd - aBodyStart > Math.PI ? 1 : 0
  const tipStart = pointOnCircle(cx, cy, rMid, a0)
  const oBodyStart = pointOnCircle(cx, cy, rOuter, aBodyStart)
  const oBodyEnd = pointOnCircle(cx, cy, rOuter, aBodyEnd)
  const tipEnd = pointOnCircle(cx, cy, rMid, a1)
  const iBodyEnd = pointOnCircle(cx, cy, rInner, aBodyEnd)
  const iBodyStart = pointOnCircle(cx, cy, rInner, aBodyStart)
  return [
    `M ${tipStart.x} ${tipStart.y}`,
    `L ${oBodyStart.x} ${oBodyStart.y}`,
    `A ${rOuter} ${rOuter} 0 ${largeArc} 1 ${oBodyEnd.x} ${oBodyEnd.y}`,
    `L ${tipEnd.x} ${tipEnd.y}`,
    `L ${iBodyEnd.x} ${iBodyEnd.y}`,
    `A ${rInner} ${rInner} 0 ${largeArc} 0 ${iBodyStart.x} ${iBodyStart.y}`,
    'Z',
  ].join(' ')
}

// A single-radius arc path (for an SVG <textPath>) so a feature's NAME can be drawn
// curving ALONG its ring, inside the feature — matching the linear/sequence maps which
// show the name in the feature band. On the bottom half of the circle a
// left→right arc would render the glyphs upside-down, so we reverse the sweep there
// (`reversed`) to keep the text upright. Pair with dominantBaseline="middle" +
// startOffset="50%" + textAnchor="middle" to center the label on the band.
export function arcPathForText(
  cx: number,
  cy: number,
  r: number,
  a0: number,
  a1: number,
): { d: string; reversed: boolean } {
  // A path round the whole circle would start and end on one point, which SVG leaves out (see
  // describeAnnularSector): it stops a hair short, so the name of a full-length feature has a path.
  if (Math.abs(a1 - a0) >= TAU - FULL_TURN_EPSILON) a1 = a0 + Math.sign(a1 - a0) * (TAU - FULL_TURN_SHORTFALL)
  const mid = normalizeAngle((a0 + a1) / 2)
  const reversed = mid > 0 && mid < Math.PI // bottom half (screen y-down → sin>0)
  const largeArc = Math.abs(a1 - a0) > Math.PI ? 1 : 0
  const from = pointOnCircle(cx, cy, r, reversed ? a1 : a0)
  const to = pointOnCircle(cx, cy, r, reversed ? a0 : a1)
  const sweep = reversed ? 0 : 1
  return { d: `M ${from.x} ${from.y} A ${r} ${r} 0 ${largeArc} ${sweep} ${to.x} ${to.y}`, reversed }
}

// Normalize an angle into [0, TAU).
export function normalizeAngle(a: number): number {
  const m = a % TAU
  return m < 0 ? m + TAU : m
}
