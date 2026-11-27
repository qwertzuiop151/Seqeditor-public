// BL-11 — pure drawing helpers (shapes + origin splitting). No React/store.

import type { Directionality } from './directionality'

export interface BpSpan {
  from: number // bp, inclusive start
  to: number // bp, EXCLUSIVE end (so a 1bp feature is [n, n+1))
}

/**
 * Convert an inclusive [start,end] annotation into one or two half-open bp spans
 * for drawing. A wrapping annotation (end < start on a circular sequence) splits
 * into a tail [start, seqLen) and a head [0, end+1).
 */
export function splitAcrossOrigin(start: number, end: number, seqLen: number): BpSpan[] {
  if (end >= start) return [{ from: start, to: end + 1 }]
  return [
    { from: start, to: seqLen },
    { from: 0, to: end + 1 },
  ]
}

/**
 * SVG path for an annotation block between x0 and x1 at vertical band [y, y+height], drawn for the
 * given directionality (issue #88):
 *   'uni'  — one arrowhead, pointing right for forward and left for reverse (the default)
 *   'bi'   — an arrowhead at BOTH ends
 *   'none' — a plain rectangle, square at both ends
 * Both heads are taken from the SAME `headPx`, so a bidirectional block loses twice as much body as
 * a unidirectional one and the two read as the same family of glyph.
 */
export function annotationPath(
  x0: number,
  x1: number,
  y: number,
  height: number,
  forward: boolean,
  headPx: number,
  directionality: Directionality = 'uni',
): string {
  const yTop = y
  const yBot = y + height
  const yMid = y + height / 2
  if (directionality === 'none') {
    return [`M ${x0} ${yTop}`, `L ${x1} ${yTop}`, `L ${x1} ${yBot}`, `L ${x0} ${yBot}`, 'Z'].join(' ')
  }
  if (directionality === 'bi') {
    // Half the width at most per head, so the two heads can never cross over each other.
    const head = Math.max(0, Math.min(headPx, (x1 - x0) / 2))
    return [
      `M ${x0} ${yMid}`,
      `L ${x0 + head} ${yTop}`,
      `L ${x1 - head} ${yTop}`,
      `L ${x1} ${yMid}`,
      `L ${x1 - head} ${yBot}`,
      `L ${x0 + head} ${yBot}`,
      'Z',
    ].join(' ')
  }
  return arrowPath(x0, x1, y, height, forward, headPx)
}

/**
 * SVG path for a strand-directional arrow block between x0 and x1 at vertical
 * band [y, y+height]. The arrowhead points right for forward, left for reverse.
 * If the block is narrower than the head, it degrades to a plain triangle/rect.
 */
export function arrowPath(
  x0: number,
  x1: number,
  y: number,
  height: number,
  forward: boolean,
  headPx: number,
): string {
  const yTop = y
  const yBot = y + height
  const yMid = y + height / 2
  const w = x1 - x0
  const head = Math.max(0, Math.min(headPx, w))
  if (forward) {
    const bodyEnd = x1 - head
    return [
      `M ${x0} ${yTop}`,
      `L ${bodyEnd} ${yTop}`,
      `L ${x1} ${yMid}`,
      `L ${bodyEnd} ${yBot}`,
      `L ${x0} ${yBot}`,
      'Z',
    ].join(' ')
  }
  const bodyStart = x0 + head
  return [
    `M ${x1} ${yTop}`,
    `L ${bodyStart} ${yTop}`,
    `L ${x0} ${yMid}`,
    `L ${bodyStart} ${yBot}`,
    `L ${x1} ${yBot}`,
    'Z',
  ].join(' ')
}

/* ----------------------------------------------------------------------- */
/* Per-type / per-strand shape selection (BL-04 / BL-11)                     */
/* ----------------------------------------------------------------------- */

// Which glyph an annotation is drawn as, by feature TYPE / kind:
//   thin-line   — a `source`-type feature: a thin 2pt directional line (drawn
//                 as a fat block it would dominate the whole map).
//   block-arrow — a primer, a CDS or any other feature: the full-height directional arrow.
//
// There used to be a third kind, `thin-arrow` (a thin bar with an arrowhead) for primers.
// FB-5b made primers render as the same block arrow as features, so shapeKindFor stopped
// returning it — but the kind, its 42-line path builder and the branches in four views all
// stayed, dead. Removed 2026-07-25; see git history if the thin primer glyph is ever wanted back.
export type ShapeKind = 'thin-line' | 'block-arrow'

// Pure classifier: depends only on the annotation's `type` string and `kind`.
// Order matters — `source` wins first, then primers, then the block default
// (which also covers `cds` and every type with no dedicated rule yet).
export function shapeKindFor(a: { type?: string; kind?: string }): ShapeKind {
  const t = (a.type ?? '').toLowerCase()
  if (t === 'source') return 'thin-line'
  // FB-5b (2026-07-15): match the Sequence View (OVE PointedAnnotation) — primers render
  // as the SAME rectangle-body + triangular-point glyph as features (differing only by
  // colour), NOT the thin bar we used to draw. So primers get the block arrow too.
  return 'block-arrow'
}

/**
 * SVG path (meant to be STROKED, `fill="none"`) for a `source`-type glyph: a
 * thin directional line along `yMid` from x0..x1 with a chevron arrowhead at the
 * 5'->3' tip. An optional `gap` (in the same x-space) interrupts the line body,
 * leaving room for the feature's name label so it stays readable over the line.
 */
export function thinLinePath(
  x0: number,
  x1: number,
  yMid: number,
  forward: boolean,
  headPx: number,
  gap?: { start: number; end: number } | null,
): string {
  const w = x1 - x0
  const head = Math.max(0, Math.min(headPx, w))
  const headH = Math.min(4, head)
  const bodyStart = forward ? x0 : x0 + head
  const bodyEnd = forward ? x1 - head : x1
  const parts: string[] = []
  // Body, split around the label gap if it overlaps.
  const g = gap && gap.end > gap.start ? gap : null
  const segs: Array<[number, number]> =
    g && g.start > bodyStart && g.end < bodyEnd
      ? [
          [bodyStart, g.start],
          [g.end, bodyEnd],
        ]
      : g && g.start > bodyStart && g.start < bodyEnd
        ? [[bodyStart, g.start]]
        : g && g.end > bodyStart && g.end < bodyEnd
          ? [[g.end, bodyEnd]]
          : [[bodyStart, bodyEnd]]
  for (const [sx, ex] of segs) {
    if (ex > sx) parts.push(`M ${sx} ${yMid} L ${ex} ${yMid}`)
  }
  // Chevron arrowhead at the tip.
  if (forward) {
    parts.push(`M ${x1 - head} ${yMid - headH} L ${x1} ${yMid} L ${x1 - head} ${yMid + headH}`)
  } else {
    parts.push(`M ${x0 + head} ${yMid - headH} L ${x0} ${yMid} L ${x0 + head} ${yMid + headH}`)
  }
  return parts.join(' ')
}

/**
 * Radial thickness (px) of a feature's ring on the CIRCULAR map, by shape kind.
 * Block arrows fill the whole ring band; the thin `source` line is drawn as a
 * thinner annular sector centered in the band. Callers pair
 * this with `ringOffsetForThickness` and geometry's `describeAnnularSector`.
 */
export function ringThicknessForShape(kind: ShapeKind, ringH: number): number {
  if (kind === 'thin-line') return Math.min(3, ringH)
  // FB-5 (2026-07-15): primers read as a RECTANGLE (+ directional triangle) like the Sequence
  // View, not a thin line — so they fill the band exactly like any other feature.
  return ringH
}

// Radial offset that centers a `thickness`-tall ring inside a `ringH` band.
export function ringOffsetForThickness(ringH: number, thickness: number): number {
  return Math.max(0, (ringH - thickness) / 2)
}

// A "nice" ruler step (1/2/5 * 10^n) for roughly `target` ticks over `span` bp.
export function niceTickStep(span: number, target = 8): number {
  if (span <= 0) return 1
  const raw = span / target
  const mag = Math.pow(10, Math.floor(Math.log10(raw)))
  const norm = raw / mag
  const step = norm >= 5 ? 5 : norm >= 2 ? 2 : 1
  return step * mag
}

/**
 * The step between labelled ticks round the CIRCULAR map: the smallest 1-2-5 step that gives at most
 * 12 labels. `niceTickStep` rounds DOWN and suits the Linear Map's scrolling ruler, but on a ring it
 * put 22 labels round 4,477 bp; twelve equal divisions before that printed 373, 746, 1,119 … (newcomer
 * audit 2026-10-10). Strictly increasing candidates, so it always terminates.
 */
export function ringTickStep(seqLen: number, maxLabels = 12): number {
  if (seqLen <= 0) return 1
  let step = 1
  for (let i = 0; seqLen / step > maxLabels && i < 40; i++) {
    const mag = Math.pow(10, Math.floor(Math.log10(step)))
    const n = Math.round(step / mag)
    step = (n < 2 ? 2 : n < 5 ? 5 : 10) * mag
  }
  return step
}

// issue #20: fit a feature name into `widthPx`, truncating with an ellipsis when it doesn't fit, so a
// name is ALWAYS shown (cut off) rather than hidden. Returns '' only when the block is too narrow
// for even one glyph. ~LABEL_CHAR_PX px per character at the map's label font size.
export const LABEL_CHAR_PX = 6
export function fitLabel(name: string, widthPx: number): string {
  const avail = widthPx - 6 // small inset so text doesn't touch the block edges
  if (!name || avail < LABEL_CHAR_PX) return ''
  const maxChars = Math.floor(avail / LABEL_CHAR_PX)
  if (name.length <= maxChars) return name
  if (maxChars <= 1) return name.slice(0, 1)
  return name.slice(0, maxChars - 1) + '…'
}

// Cut-site colour by how often the enzyme cuts the WHOLE construct: a unique cutter is the one that
// matters for cloning, so it reads warm; two cuts read blue; anything more is muted. Lived as a
// copy-pasted ternary in LinearMap and CircularMap — now one definition, so a third view (the issue #47
// selection map) cannot drift from the maps.
export function cutsiteColor(cuts: number): string {
  return cuts === 1 ? '#F2795A' : cuts === 2 ? '#7FB2E5' : '#B7BEC9'
}
