// The linear map in the OGDRAW look, with frames (25.11.2026: "ok the og draw adaptation is bad. it cant handle overlapping features",
// then "1" of three drawn variants). Boxes stand on a thick line, forward annotations above it and reverse ones below it, as OGDRAW draws a
// linear map; what OGDRAW 1.1.1 cannot do is overlap, so the rules of the "Boxes to scale" map (2026-11-19) carry over:
//  - every box is exactly as wide as its bases, never widened;
//  - where two chosen annotations overlap, the larger stays visible as a FRAME and the smaller lie on it (rule C, `stackOverlaps`, the one
//    rule of both maps: a flank lowest, then the longest first), the frame taller by the row its name stands in;
//  - the scale is ONE dot-ended length line over the whole map with "N bp" under it, not OGDRAW's 100 bp bar; there is no legend;
//  - a name stands inside its box when it fits, otherwise horizontally outside on a thin line, kept clear of boxes, frames and other names.
// Colours are the window's Colour column (class colours), a frame is that colour lightened with an outline in the colour (darkened when the
// colour is light), so a gene that shares its frame's colour still reads. The output is the OGDRAW drawing model (ogdrawModel.ts), so the
// window's SVG preview and the editable PowerPoint shapes (ogdrawSlide.ts) work unchanged. It is not a port: the Perl-checked
// drawLinearMap (ogdraw/ogdrawLinear.ts) stays as it is.
import { helveticaWidth } from '../ogdraw/ogdrawSvg'
import { usFormatNumber, type OgdrawDrawing, type OgdrawPrim, type Rgb } from '../ogdraw/ogdrawModel'
import { MAP_CLASSES, stackOverlaps, type MapFeature, type MapInput, type Stackable } from './linearMap'
import { formatScaleBarLabel, usableOgdrawPt } from './linearMapScale'

/** The page: the same 1,200 pt wide page OGDRAW's linear map uses; the slide scales it to its width. */
export const FRAMED = {
  PAGE_W: 1200, MARGIN: 44, STUB: 26, AXIS: 5, LEAF_H: 46, ROW: 31, PAD: 10, LEAD: 13, GAP: 4,
} as const
const { PAGE_W, MARGIN, STUB, AXIS, LEAF_H, ROW, PAD, LEAD, GAP } = FRAMED
const AXIS_HALF = AXIS / 2
const PAGE_EDGE = 10
const SIZES = [16, 15, 14, 13, 12, 11, 10]
const INSIDE_PAD = 5
const FRAME_NAME_PAD = 10
const BOLD = 1.1 // Arial Bold is about this much wider than the regular widths the metrics table holds
const SLIDE_STEP = 4
const MAX_SLIDE = 80
const MAX_ROW = 8
const OPPOSITE_ROWS = 2.5 // a name on the far side of the axis costs as much as this many rows further out on its own side
const FRAME_LINE = 3
const LEAF_LINE = 1.2
const LEADER_LINE = 1
const TITLE_PT = 28
const LENGTH_PT = 20

interface VerticalMetrics {
  leafH: number
  row: number
  pad: number
  lead: number
  gap: number
  axis: number
  axisHalf: number
  stub: number
  insidePad: number
  frameNamePad: number
  sizes: readonly number[]
  minBold: number
  rowStepPad: number
  titlePt: number
  titlePtLeft: number
  lengthPt: number
  contentTop: number
  contentTopLeft: number
  titleBaseline: number
  titleBaselineLeft: number
  lengthGap: number
  bottomPad: number
  lengthLabelDrop: number
  scaleLineW: number
  scaleDotR: number
  frameLine: number
  leafLine: number
}

const LEGACY_METRICS: VerticalMetrics = {
  leafH: LEAF_H, row: ROW, pad: PAD, lead: LEAD, gap: GAP, axis: AXIS, axisHalf: AXIS_HALF, stub: STUB,
  insidePad: INSIDE_PAD, frameNamePad: FRAME_NAME_PAD, sizes: SIZES, minBold: 10, rowStepPad: 8,
  titlePt: TITLE_PT, titlePtLeft: 22, lengthPt: LENGTH_PT,
  contentTop: 90, contentTopLeft: 68, titleBaseline: 42, titleBaselineLeft: 36,
  lengthGap: 44, bottomPad: 52, lengthLabelDrop: 30, scaleLineW: 3, scaleDotR: 5,
  frameLine: FRAME_LINE, leafLine: LEAF_LINE,
}

// Slide-ready vertical proportions when drawing to an explicit physical cm/kb scale:
// ~0.68 cm box height per strand (1.36 cm forward+reverse), crisp 8-10.4 pt Arial labels,
// and tight vertical margins so a 10 cm construct is a sleek horizontal map rather than a square
// and 3-4 stacked constructs fit comfortably on one 16:9 PowerPoint slide.
const SCALED_METRICS: VerticalMetrics = {
  leafH: 24, row: 19, pad: 6, lead: 9, gap: 3, axis: 3.5, axisHalf: 1.75, stub: 16,
  insidePad: 4, frameNamePad: 7, sizes: [13, 12, 11, 10, 9], minBold: 9, rowStepPad: 5,
  titlePt: 20, titlePtLeft: 17, lengthPt: 14,
  contentTop: 46, contentTopLeft: 38, titleBaseline: 28, titleBaselineLeft: 24,
  lengthGap: 22, bottomPad: 30, lengthLabelDrop: 20, scaleLineW: 2.4, scaleDotR: 4,
  frameLine: 2.2, leafLine: 1.0,
}
const FRAME_LIGHT = 0.8 // relative luminance a frame's fill is lightened to
const FRAME_DARK = 0.3 // relative luminance an outline is darkened to when its colour is lighter than that

export interface FramedFeature extends Stackable {
  label: string
  type: string
  strand: number
  parts: { start: number; end: number; strand: number }[]
}
export interface FramedColours { fill: Rgb; text: Rgb }
export interface FramedOptions {
  /** Bases of the drawn stretch (the whole sequence, or the selection the window was opened with). */
  length: number
  /** The title over the map; empty = none. */
  title: string
  /** The chosen annotations, in the stretch's coordinates (1-based inclusive); `klass` keys `colours`. */
  features: FramedFeature[]
  colours: Record<string, FramedColours>
  width?: number
  /** Physical scale on the PowerPoint slide (cm per kb). When set, box width is exact to this scale and the map starts at MARGIN. */
  scaleCmPerKb?: number
  /** Left-align the construct title above the backbone (used when stacking multiple constructs on one slide). */
  alignTitleLeft?: boolean
  /** Draw the dot-ended length line under the map (default true; set false on multi-construct slides that share one scale bar). */
  showLengthLine?: boolean
}
export interface FramedResult {
  drawing: OgdrawDrawing
  /** The size the names were set in, in points. */
  size: number
  /** True when a name found no allowed place even at the smallest size and was set wherever it fit (a line may then cross a name). */
  forced: boolean
}

interface Rect { x0: number; x1: number; y0: number; y1: number }
interface Obstacle extends Rect { kind: 'leaf' | 'frame' | 'label'; item: number }
interface Item {
  f: FramedFeature
  bases: [number, number][]
  pieces: { x0: number; x1: number }[]
  main: number
  /** Items lying on this one: a later one that overlaps it. */
  kids: number[]
  frame: boolean
  reverse: boolean
}
type Side = 'up' | 'down'
interface Name { item: number; text: string; x: number; y: number; align: 'left' | 'center'; size: number; bold: boolean; ink: boolean }
interface Outside { item: number; text: string; cx: number; rect: Rect; side: Side; size: number; bold: boolean }
interface Leader { ax: number; ay: number; bx: number; by: number; item: number }
interface Arranged {
  items: Item[]
  rects: Obstacle[]
  inside: boolean[]
  names: Name[]
  outside: Outside[]
  leaders: Leader[]
  frameNames: Rect[]
  top: number
  bottom: number
  forced: boolean
  worstExtra: number
}

// ---------------------------------------------------------------- colours
const lin = (v: number) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4 }
const luminance = (c: Rgb) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2])
const mix = (c: Rgb, to: number, a: number): Rgb => [0, 1, 2].map((i) => Math.round(c[i] + (to - c[i]) * a)) as unknown as Rgb
/** The colour mixed with white until its luminance reaches `target` (unchanged when it is already lighter). */
function lighten(c: Rgb, target: number): Rgb {
  if (luminance(c) >= target) return c
  let lo = 0, hi = 1
  for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; if (luminance(mix(c, 255, m)) >= target) hi = m; else lo = m }
  return mix(c, 255, hi)
}
/** The colour mixed with black until its luminance is at most `max` (unchanged when it is already darker). */
function darken(c: Rgb, max: number): Rgb {
  if (luminance(c) <= max) return c
  let lo = 0, hi = 1
  for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; if (luminance(mix(c, 0, m)) <= max) hi = m; else lo = m }
  return mix(c, 0, hi)
}

// ---------------------------------------------------------------- geometry helpers
const hits = (a: Rect, b: Rect, pad = 0) => a.x0 < b.x1 + pad && a.x1 > b.x0 - pad && a.y0 < b.y1 + pad && a.y1 > b.y0 - pad
/** Liang-Barsky: does the segment touch the rectangle grown by `pad`? */
function segHitsRect(ax: number, ay: number, bx: number, by: number, r: Rect, pad = 0): boolean {
  let t0 = 0, t1 = 1
  const dx = bx - ax, dy = by - ay
  const clip = (p: number, q: number): boolean => {
    if (p === 0) return q >= 0
    const t = q / p
    if (p < 0) { if (t > t1) return false; if (t > t0) t0 = t } else { if (t < t0) return false; if (t < t1) t1 = t }
    return true
  }
  return clip(-dx, ax - (r.x0 - pad)) && clip(dx, r.x1 + pad - ax) && clip(-dy, ay - (r.y0 - pad)) && clip(dy, r.y1 + pad - ay)
}
function segsCross(a: Leader, b: Leader): boolean {
  const o = (px: number, py: number, qx: number, qy: number, rx: number, ry: number) => (qx - px) * (ry - py) - (qy - py) * (rx - px)
  const d1 = o(a.ax, a.ay, a.bx, a.by, b.ax, b.ay), d2 = o(a.ax, a.ay, a.bx, a.by, b.bx, b.by)
  const d3 = o(b.ax, b.ay, b.bx, b.by, a.ax, a.ay), d4 = o(b.ax, b.ay, b.bx, b.by, a.bx, a.by)
  return d1 * d2 < 0 && d3 * d4 < 0
}

// ---------------------------------------------------------------- arranging the annotations at one name size
function arrange(items: Item[], S: number, W: number, m: VerticalMetrics): Arranged {
  const n = items.length
  const bold = Math.max(m.minBold, S - 1)
  const inside: boolean[] = []
  const nameW: number[] = []
  items.forEach((it, i) => {
    const mp = it.pieces[it.main]
    nameW[i] = it.frame ? helveticaWidth(it.f.label, bold) * BOLD : helveticaWidth(it.f.label, S)
    inside[i] = it.f.label !== '' && nameW[i] + 2 * (it.frame ? m.frameNamePad : m.insidePad) <= mp.x1 - mp.x0
  })
  // how far each one reaches above and below the axis: what lies on a frame is done first (items run from the lowest to the highest z)
  const up: number[] = [], down: number[] = []
  for (let i = n - 1; i >= 0; i--) {
    const it = items[i]
    if (!it.frame) { up[i] = it.reverse ? 0 : m.leafH; down[i] = it.reverse ? m.leafH : 0 }
    else {
      up[i] = Math.max(...it.kids.map((k) => up[k])) + (inside[i] ? m.row : m.pad)
      down[i] = Math.max(...it.kids.map((k) => down[k]))
    }
  }
  const rects: Obstacle[] = []
  items.forEach((it, i) => {
    for (const p of it.pieces) {
      if (!it.frame) rects.push({ x0: p.x0, x1: p.x1, y0: it.reverse ? m.axisHalf : -(m.axisHalf + m.leafH), y1: it.reverse ? m.axisHalf + m.leafH : -m.axisHalf, kind: 'leaf', item: i })
      else rects.push({ x0: p.x0, x1: p.x1, y0: -(m.axisHalf + up[i]), y1: down[i] > 0 ? m.axisHalf + down[i] : -m.axisHalf, kind: 'frame', item: i })
    }
  })

  const names: Name[] = []
  const frameNames: Rect[] = []
  items.forEach((it, i) => {
    if (!inside[i]) return
    const mp = it.pieces[it.main]
    if (!it.frame) {
      const r = rects.find((o) => o.kind === 'leaf' && o.item === i && o.x0 === mp.x0) as Obstacle
      names.push({ item: i, text: it.f.label, x: (mp.x0 + mp.x1) / 2, y: (r.y0 + r.y1) / 2 + 0.34 * S, align: 'center', size: S, bold: false, ink: false })
    } else {
      const r = rects.find((o) => o.kind === 'frame' && o.item === i && o.x0 === mp.x0) as Obstacle
      const y = r.y0 + m.row / 2 + 0.35 * bold
      const x = mp.x0 + m.frameNamePad
      names.push({ item: i, text: it.f.label, x, y, align: 'left', size: bold, bold: true, ink: true })
      frameNames.push({ x0: x, x1: x + nameW[i], y0: y - 0.8 * bold, y1: y + 0.2 * bold })
    }
  })

  // the names that do not fit inside: the narrower one first, so a short name keeps its place over its box and a long one moves out
  const obstacles: Obstacle[] = [...rects]
  const leaders: Leader[] = []
  const outside: Outside[] = []
  let forced = false, worstExtra = 0
  const ROWH = S + m.rowStepPad
  const todo = items.map((_, i) => i).filter((i) => !inside[i] && items[i].f.label !== '')
    .sort((a, b) => nameW[a] - nameW[b] || items[a].pieces[items[a].main].x0 - items[b].pieces[items[b].main].x0)
  const offsets: number[] = [0]
  for (let k = SLIDE_STEP; k <= MAX_SLIDE; k += SLIDE_STEP) offsets.push(k, -k)

  for (const i of todo) {
    const it = items[i]
    const mp = it.pieces[it.main]
    const ax = (mp.x0 + mp.x1) / 2
    const w = nameW[i]
    const size = it.frame ? bold : S
    const sides: Side[] = it.frame ? ['up'] : it.reverse ? ['down', 'up'] : ['up', 'down']
    const free = (rect: Rect): boolean => !obstacles.some((o) => hits(rect, o, m.gap)) && !leaders.some((l) => segHitsRect(l.ax, l.ay, l.bx, l.by, rect, m.gap))
    /** The line from the anchor to the name; crossed = frames it passes through (allowed, but costly); null = it would cross something. */
    const leaderTo = (ayy: number, rect: Rect, side: Side): { l: Leader; crossed: number } | null => {
      const bx = Math.min(rect.x1 - 3, Math.max(rect.x0 + 3, ax))
      const by = side === 'up' ? rect.y1 : rect.y0
      const l: Leader = { ax, ay: ayy, bx, by, item: i }
      let crossed = 0
      for (const o of obstacles) {
        if (o.item === i && o.kind !== 'label') continue
        if (!segHitsRect(l.ax, l.ay, l.bx, l.by, o, 0.5)) continue
        // a frame the box stands under may be crossed; nothing else may
        if (o.kind === 'frame' && o.x0 <= ax && o.x1 >= ax) crossed++
        else return null
      }
      if (frameNames.some((r) => segHitsRect(l.ax, l.ay, l.bx, l.by, r, 1))) return null
      if (leaders.some((m2) => segsCross(l, m2))) return null
      return { l, crossed }
    }
    let best: { cost: number; extra: number; out: Outside; lead: Leader } | null = null
    for (const side of sides) {
      const natural = side === sides[0]
      const ay = natural ? (it.frame ? -(m.axisHalf + up[i]) : side === 'up' ? -(m.axisHalf + m.leafH) : m.axisHalf + m.leafH) : side === 'up' ? -m.axisHalf : m.axisHalf
      const baseDist = natural ? (it.frame ? up[i] : m.leafH) + m.lead : 0
      for (const dx of offsets) {
        const c = Math.min(W - PAGE_EDGE - w / 2, Math.max(PAGE_EDGE + w / 2, ax + dx))
        if (dx !== 0 && c === Math.min(W - PAGE_EDGE - w / 2, Math.max(PAGE_EDGE + w / 2, ax + (dx > 0 ? dx - SLIDE_STEP : dx + SLIDE_STEP)))) continue // clamped to the same place as the step before
        const x0 = c - w / 2, x1 = c + w / 2
        // the slot nearest the axis on this side that nothing in the way occupies
        let edge = side === 'up' ? -m.axisHalf : m.axisHalf
        for (const o of obstacles) {
          if (o.x1 <= x0 - m.gap || o.x0 >= x1 + m.gap) continue
          if (side === 'up' && o.y0 < -m.axisHalf) edge = Math.min(edge, o.y0)
          if (side === 'down' && o.y1 > m.axisHalf) edge = Math.max(edge, o.y1)
        }
        for (let row = 0; row <= MAX_ROW; row++) {
          const rect: Rect = side === 'up'
            ? { x0, x1, y1: edge - m.lead - row * ROWH, y0: edge - m.lead - row * ROWH - size }
            : { x0, x1, y0: edge + m.lead + row * ROWH, y1: edge + m.lead + row * ROWH + size }
          if (!free(rect)) continue
          const lead = leaderTo(ay, rect, side)
          if (!lead) continue
          const dist = side === 'up' ? -m.axisHalf - rect.y1 : rect.y0 - m.axisHalf
          // crowding = rows further out than the first free one on that side; the far side of the axis costs extra when it is CHOSEN, but
          // a name there is not crowded, so it must not make every name smaller
          const crowd = natural ? Math.max(0, dist - baseDist) / ROWH : Math.max(0, dist - m.lead) / ROWH
          const cost = (natural ? crowd : OPPOSITE_ROWS + crowd) * 10 + Math.abs(c - ax) * 0.15 + lead.crossed * 30
          if (!best || cost < best.cost - 1e-9) best = { cost, extra: crowd, out: { item: i, text: it.f.label, cx: c, rect, side, size, bold: it.frame }, lead: lead.l }
          break
        }
      }
    }
    if (!best) {
      // nothing allowed: the natural side, as far out as it takes, lines wherever they fall (a name is never dropped)
      forced = true
      const side = sides[0]
      const ay = it.frame ? -(m.axisHalf + up[i]) : side === 'up' ? -(m.axisHalf + m.leafH) : m.axisHalf + m.leafH
      const c = Math.min(W - PAGE_EDGE - w / 2, Math.max(PAGE_EDGE + w / 2, ax))
      let edge = side === 'up' ? -m.axisHalf : m.axisHalf
      for (const o of obstacles) {
        if (o.x1 <= c - w / 2 - m.gap || o.x0 >= c + w / 2 + m.gap) continue
        if (side === 'up' && o.y0 < -m.axisHalf) edge = Math.min(edge, o.y0)
        if (side === 'down' && o.y1 > m.axisHalf) edge = Math.max(edge, o.y1)
      }
      for (let row = 0; row < 200; row++) {
        const rect: Rect = side === 'up'
          ? { x0: c - w / 2, x1: c + w / 2, y1: edge - m.lead - row * ROWH, y0: edge - m.lead - row * ROWH - size }
          : { x0: c - w / 2, x1: c + w / 2, y0: edge + m.lead + row * ROWH, y1: edge + m.lead + row * ROWH + size }
        if (!free(rect)) continue
        const bx = Math.min(rect.x1 - 3, Math.max(rect.x0 + 3, ax))
        best = { cost: 0, extra: 99, out: { item: i, text: it.f.label, cx: c, rect, side, size, bold: it.frame }, lead: { ax, ay, bx, by: side === 'up' ? rect.y1 : rect.y0, item: i } }
        break
      }
    }
    if (!best) continue // unreachable: some row beyond everything is free
    worstExtra = Math.max(worstExtra, best.extra)
    outside.push(best.out)
    leaders.push(best.lead)
    obstacles.push({ ...best.out.rect, kind: 'label', item: i })
  }

  let top = -m.axisHalf, bottom = m.axisHalf
  for (const o of obstacles) { top = Math.min(top, o.y0); bottom = Math.max(bottom, o.y1) }
  for (const l of leaders) { top = Math.min(top, l.ay, l.by); bottom = Math.max(bottom, l.ay, l.by) }
  return { items, rects, inside, names, outside, leaders, frameNames, top, bottom, forced, worstExtra }
}

// ---------------------------------------------------------------- the drawing
export function drawFramedLinearMap(o: FramedOptions): FramedResult {
  const L = Math.max(1, o.length)
  const scaled = typeof o.scaleCmPerKb === 'number' && Number.isFinite(o.scaleCmPerKb) && o.scaleCmPerKb > 0
  const m = scaled ? SCALED_METRICS : LEGACY_METRICS
  const usable = scaled ? Math.max(24, usableOgdrawPt(L, o.scaleCmPerKb!)) : (o.width ?? PAGE_W) - 2 * MARGIN
  const W = o.width ?? (scaled ? Math.max(PAGE_W, usable + 2 * MARGIN) : PAGE_W)
  const Xb = (b: number) => MARGIN + ((b - 1) / L) * usable // where base b begins
  const { drawn } = stackOverlaps(o.features, 1, L)
  const items: Item[] = drawn.map((s) => {
    const pieces = s.pieces.map(([a, b]) => ({ x0: Xb(a), x1: Xb(b + 1) }))
    let main = 0
    pieces.forEach((p, k) => { if (p.x1 - p.x0 > pieces[main].x1 - pieces[main].x0) main = k })
    return { f: s.f, bases: s.pieces, pieces, main, kids: [], frame: false, reverse: s.f.strand === -1 }
  })
  items.forEach((a, i) => {
    items.forEach((b, k) => {
      if (k > i && a.bases.some((p) => b.bases.some((q) => Math.min(p[1], q[1]) >= Math.max(p[0], q[0])))) a.kids.push(k)
    })
    a.frame = a.kids.length > 0
  })

  // the largest name size at which every outside name finds its place within two rows of its box; failing that, the smallest
  let a: Arranged | null = null
  let size = m.sizes[m.sizes.length - 1]
  for (const S of m.sizes) {
    const t = arrange(items, S, W, m)
    a = t
    size = S
    if (!t.forced && t.worstExtra <= 2.2) break
  }
  const arr = a as Arranged

  const hasTitle = o.title.trim() !== ''
  const titlePt = o.alignTitleLeft ? m.titlePtLeft : m.titlePt
  const contentTop = hasTitle ? (o.alignTitleLeft ? m.contentTopLeft : m.contentTop) : 24
  const offset = contentTop - arr.top // page y (downwards) of the axis' centre line
  const showLength = o.showLengthLine !== false
  const lengthY = offset + arr.bottom + (showLength ? m.lengthGap : 12)
  const H = showLength ? lengthY + m.bottomPad : lengthY + 10
  const Y = (rel: number) => H - (offset + rel) // PostScript y (upwards) of a position below (+) or above (-) the axis
  const prims: OgdrawPrim[] = []
  const colourOf = (klass: string): FramedColours => o.colours[klass] ?? o.colours.other ?? { fill: [217, 217, 217], text: [26, 26, 26] }
  const BLACK: Rgb = [0, 0, 0], INK: Rgb = [17, 17, 17]

  const mapMidX = MARGIN + usable / 2
  if (hasTitle) {
    const titleText = o.title.trim()
    if (o.alignTitleLeft) {
      prims.push({ kind: 'text', x: MARGIN, y: H - m.titleBaselineLeft, text: titleText, rotate: 0, align: 'left', font: 'Helvetica-BoldOblique', size: titlePt, color: BLACK, role: 'title' })
    } else {
      const tw = helveticaWidth(titleText, titlePt) * BOLD
      const tx = scaled ? Math.min(W - MARGIN - tw / 2, Math.max(MARGIN + tw / 2, mapMidX)) : W / 2
      prims.push({ kind: 'text', x: tx, y: H - m.titleBaseline, text: titleText, rotate: 0, align: 'center', font: 'Helvetica-BoldOblique', size: titlePt, color: BLACK, role: 'title' })
    }
  }
  // frames first (lowest first), then the axis, then the boxes lying on them: the smaller on the larger
  for (const r of arr.rects) {
    if (r.kind !== 'frame') continue
    const base = colourOf(arr.items[r.item].f.klass).fill
    prims.push({
      kind: 'box', x1: r.x0, y1: Y(r.y1), x2: r.x1, y2: Y(r.y0), lineWidth: m.frameLine, fill: true, color: lighten(base, FRAME_LIGHT),
      outline: { color: darken(base, FRAME_DARK), width: m.frameLine }, role: 'region', name: arr.items[r.item].f.label,
    })
  }
  prims.push({ kind: 'polyline', points: [[Xb(1) - m.stub, Y(0)], [Xb(L + 1) + m.stub, Y(0)]], lineWidth: m.axis, color: BLACK, role: 'strand' })
  for (const r of arr.rects) {
    if (r.kind !== 'leaf') continue
    const it = arr.items[r.item]
    prims.push({
      kind: 'box', x1: r.x0, y1: Y(r.y1), x2: r.x1, y2: Y(r.y0), lineWidth: m.leafLine, fill: true, color: colourOf(it.f.klass).fill,
      outline: { color: BLACK, width: m.leafLine }, role: 'feature', name: it.f.label,
    })
  }
  for (const t of arr.names) {
    const it = arr.items[t.item]
    prims.push({
      kind: 'text', x: t.x, y: Y(t.y), text: t.text, rotate: 0, align: t.align, font: t.bold ? 'Helvetica-Bold' : 'Helvetica', size: t.size,
      color: t.ink ? INK : colourOf(it.f.klass).text, role: 'label', name: it.f.label,
    })
  }
  const lineOf = new Map(arr.leaders.map((l) => [l.item, l]))
  for (const q of arr.outside) {
    const it = arr.items[q.item]
    prims.push({
      kind: 'text', x: q.cx, y: Y(q.side === 'up' ? q.rect.y1 - 0.2 * q.size : q.rect.y0 + 0.8 * q.size), text: q.text, rotate: 0, align: 'center',
      font: q.bold ? 'Helvetica-Bold' : 'Helvetica', size: q.size, color: BLACK, role: 'label', name: it.f.label,
    })
    const l = lineOf.get(q.item)
    if (l) prims.push({ kind: 'polyline', points: [[l.ax, Y(l.ay)], [l.bx, Y(l.by)]], lineWidth: LEADER_LINE, color: BLACK, role: 'label-line', name: it.f.label })
  }
  if (showLength) {
    // the scale: one length line over the whole map, a dot at each end, the length under it
    prims.push({ kind: 'polyline', points: [[Xb(1), H - lengthY], [Xb(L + 1), H - lengthY]], lineWidth: m.scaleLineW, color: BLACK, role: 'scale' })
    for (const x of [Xb(1), Xb(L + 1)]) prims.push({ kind: 'circle', cx: x, cy: H - lengthY, r: m.scaleDotR, lineWidth: 1, fill: true, color: BLACK, role: 'scale' })
    prims.push({ kind: 'text', x: scaled ? mapMidX : W / 2, y: H - (lengthY + m.lengthLabelDrop), text: `${usFormatNumber(L)} bp`, rotate: 0, align: 'center', font: 'Helvetica', size: m.lengthPt, color: BLACK, role: 'scale' })
  }
  return { drawing: { width: W, height: H, primitives: prims }, size, forced: arr.forced }
}

/** One shared scale bar at the bottom of a multi-construct OGDRAW linear slide, drawn to the exact same cm/kb scale. */
export function drawSharedScaleBar(o: { barBp: number; scaleCmPerKb: number; pageWidth?: number }): OgdrawDrawing {
  const m = SCALED_METRICS
  const barW = Math.max(12, usableOgdrawPt(o.barBp, o.scaleCmPerKb))
  const W = o.pageWidth ?? Math.max(PAGE_W, barW + 2 * MARGIN)
  const H = 48
  const y = 30
  const x0 = MARGIN
  const x1 = MARGIN + barW
  const BLACK: Rgb = [0, 0, 0]
  const label = formatScaleBarLabel(o.barBp)
  const prims: OgdrawPrim[] = [
    { kind: 'polyline', points: [[x0, y], [x1, y]], lineWidth: m.scaleLineW, color: BLACK, role: 'scale' },
    { kind: 'circle', cx: x0, cy: y, r: m.scaleDotR, lineWidth: 1, fill: true, color: BLACK, role: 'scale' },
    { kind: 'circle', cx: x1, cy: y, r: m.scaleDotR, lineWidth: 1, fill: true, color: BLACK, role: 'scale' },
    { kind: 'text', x: (x0 + x1) / 2, y: y - m.lengthLabelDrop, text: label, rotate: 0, align: 'center', font: 'Helvetica', size: m.lengthPt, color: BLACK, role: 'scale' },
  ]
  return { width: W, height: H, primitives: prims }
}

const hexRgb = (hex: string): Rgb => [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)) as unknown as Rgb

/**
 * The framed map of what the "Linear map" window has chosen: the annotations (`selected`), the colour class of each (its Colour column),
 * the name the list shows, and the title. Colours and text colours are the module's classes (MAP_CLASSES), the same as on the box map.
 */
export function framedMapOfSelection(
  input: MapInput,
  o: {
    selected: readonly MapFeature[]
    classOf: (f: MapFeature) => string
    labelOf: (f: MapFeature) => string
    title: string
    scaleCmPerKb?: number
    pageWidth?: number
    alignTitleLeft?: boolean
    showLengthLine?: boolean
  },
): FramedResult {
  const colours: Record<string, FramedColours> = {}
  for (const [k, [fill, text]] of Object.entries(MAP_CLASSES)) colours[k] = { fill: hexRgb(fill), text: hexRgb(text) }
  const features: FramedFeature[] = o.selected.map((f) => ({ index: f.index, label: o.labelOf(f), type: f.type, strand: f.strand, parts: f.parts, klass: o.classOf(f) }))
  return drawFramedLinearMap({
    length: input.length,
    title: o.title,
    features,
    colours,
    scaleCmPerKb: o.scaleCmPerKb,
    width: o.pageWidth,
    alignTitleLeft: o.alignTitleLeft,
    showLengthLine: o.showLengthLine,
  })
}
