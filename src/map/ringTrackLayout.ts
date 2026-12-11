// Pure geometry, graduation ticks, ribbon shapes, interval math, and anti-collision callout
// packing shared by the unified plasmid maps (Digest vector map + CircularMap + LinearMap).
// No React, no DOM, no OVE/CSS imports — fully unit-testable in Node.
import { mod } from '../util/circular'

export const TAU = Math.PI * 2
export { mod }

export type TrackMode = 'circular' | 'linear'
export type TrackDirection = 'cw' | 'ccw' | 'bi' | 'none'
export type TrackKind = 'band' | 'thin'

export interface TrackSegment {
  id: string
  name: string
  /** 0-based start coordinate (half-open span start: [start, end) in coordinate space 0..total). */
  start: number
  /** Exclusive end coordinate (wraps across origin when start > end, or full ring when start === end && wraps). */
  end: number
  wraps?: boolean
  row: number
  color: string
  direction: TrackDirection
  kind: TrackKind
  detail?: string
}

export interface TrackMarker {
  id: string
  position: number
  label: string
  tooltip: string
  count: number
  color: string
}

export interface Point {
  x: number
  y: number
}

export function clamp(v: number, lo: number, hi: number): number {
  return Math.min(Math.max(v, lo), hi)
}

const r2 = (v: number): number => Math.round(v * 100) / 100
const at = (a: readonly number[], i: number): number => a[i] ?? 0

/* ------------------------------------------------------------------ */
/* Coordinates on the domain 0..total                                  */
/* ------------------------------------------------------------------ */

export interface SegmentExtent {
  /** Clamped start coordinate. */
  start: number
  /** Length covered, measured in the direction of rising coordinates (through the origin when it wraps). */
  span: number
  wraps: boolean
}

/** A segment wraps when its start lies after its end; `wraps: true` with start === end means the full ring. */
export function segmentExtent(seg: Pick<TrackSegment, 'start' | 'end' | 'wraps'>, total: number): SegmentExtent {
  const start = clamp(seg.start, 0, total)
  const end = clamp(seg.end, 0, total)
  if (start > end) return { start, span: total - start + end, wraps: true }
  if (start === end && seg.wraps === true) return { start, span: total, wraps: true }
  return { start, span: end - start, wraps: false }
}

export function extentContains(ext: SegmentExtent, pos: number, total: number, circular: boolean): boolean {
  if (!circular && !ext.wraps) return pos >= ext.start && pos <= ext.start + ext.span
  if (ext.span >= total) return true
  return mod(pos - ext.start, total) <= ext.span
}

export interface TrackInterval {
  index: number
  from: number
  to: number
  span: number
  /** True when the piece runs through the origin of a ring. */
  wraps: boolean
}

/** The fragments that the cut positions divide the ring (or linear construct) into. No cuts: no fragments. */
export function buildIntervals(positions: readonly number[], total: number, circular: boolean): TrackInterval[] {
  const norm = positions.map((p) => {
    const c = clamp(p, 0, total)
    return circular && c === total ? 0 : c
  })
  const uniq = Array.from(new Set(norm)).sort((a, b) => a - b)
  if (uniq.length === 0) return []
  const out: TrackInterval[] = []
  if (circular) {
    if (uniq.length === 1) {
      const p = at(uniq, 0)
      return [{ index: 0, from: p, to: p, span: total, wraps: true }]
    }
    for (let i = 0; i < uniq.length; i++) {
      const from = at(uniq, i)
      const to = at(uniq, (i + 1) % uniq.length)
      out.push({ index: i, from, to, span: mod(to - from, total), wraps: to <= from })
    }
    return out
  }
  const bounds = [0, ...uniq.filter((p) => p > 0 && p < total), total]
  for (let i = 0; i + 1 < bounds.length; i++) {
    const from = at(bounds, i)
    const to = at(bounds, i + 1)
    if (to > from) out.push({ index: out.length, from, to, span: to - from, wraps: false })
  }
  return out
}

/** Whether two segments would touch in one row (closer than `gap`). A straight track treats a wrapping segment as its two pieces. */
export function extentsCollide(a: SegmentExtent, b: SegmentExtent, total: number, circular: boolean, gap: number): boolean {
  if (circular) {
    if (a.span + gap >= total || b.span + gap >= total) return true
    return mod(b.start - a.start, total) < a.span + gap || mod(a.start - b.start, total) < b.span + gap
  }
  const pieces = (e: SegmentExtent): Array<[number, number]> =>
    e.wraps
      ? [
          [e.start, total],
          [0, e.start + e.span - total],
        ]
      : [[e.start, e.start + e.span]]
  return pieces(a).some(([a0, a1]) => pieces(b).some(([b0, b1]) => a0 < b1 + gap && b0 < a1 + gap))
}

/**
 * Dynamic row compaction: never more rows than the segments need, dropping each segment into the
 * lowest free row. Used when rows are not pre-assigned via the fast O(N log N) sweep.
 */
export function compactRows(
  items: readonly { id: string; extent: SegmentExtent; row: number }[],
  total: number,
  circular: boolean,
  gap: number,
): Map<string, number> {
  const order = [...items].sort(
    (a, b) =>
      Number(b.extent.wraps) - Number(a.extent.wraps) ||
      (a.extent.wraps ? b.extent.span - a.extent.span : a.extent.start - b.extent.start) ||
      b.extent.span - a.extent.span ||
      a.row - b.row,
  )
  const rows: SegmentExtent[][] = []
  const out = new Map<string, number>()
  for (const item of order) {
    let row = rows.findIndex((taken) => !taken.some((other) => extentsCollide(item.extent, other, total, circular, gap)))
    if (row < 0) {
      row = rows.length
      rows.push([])
    }
    rows[row]?.push(item.extent)
    out.set(item.id, row)
  }
  return out
}

/** Whether a fragment interval and a segment share more than a single point. */
export function intervalOverlapsExtent(iv: TrackInterval, ext: SegmentExtent, total: number): boolean {
  if (iv.span >= total || ext.span >= total) return true
  return mod(ext.start - iv.from, total) < iv.span || mod(iv.from - ext.start, total) < ext.span
}

/* ------------------------------------------------------------------ */
/* Text metrics without a DOM (slightly generous, so nothing clips)    */
/* ------------------------------------------------------------------ */

function charUnit(ch: string): number {
  if (ch === ' ') return 0.3
  if ("ijl.,:;|!'`".includes(ch)) return 0.27
  if ('ftrI()[]-/'.includes(ch)) return 0.38
  if ('mw'.includes(ch)) return 0.84
  if ('MW'.includes(ch)) return 0.92
  if (ch >= '0' && ch <= '9') return 0.58
  if (ch >= 'A' && ch <= 'Z') return 0.68
  if (ch >= 'a' && ch <= 'z') return 0.55
  return 0.62
}

export function estimateTextWidth(text: string, fontSize: number): number {
  let units = 0
  for (const ch of text) units += charUnit(ch)
  return units * fontSize * 1.03
}

/** The text itself when it fits, else the longest prefix plus an ellipsis, else ''. */
export function fitText(text: string, fontSize: number, maxWidth: number): string {
  if (maxWidth <= 0) return ''
  if (estimateTextWidth(text, fontSize) <= maxWidth) return text
  const chars = Array.from(text)
  for (let n = chars.length - 1; n >= 1; n--) {
    const candidate = `${chars.slice(0, n).join('').trimEnd()}…`
    if (estimateTextWidth(candidate, fontSize) <= maxWidth) return candidate
  }
  return ''
}

/** High-contrast dark or light ink for text on a feature fill; `halo` requests an outline when colour could not be parsed. */
export function inkOn(color: string): { fill: string; halo: boolean } {
  const light = '#f5f8fc'
  const dark = '#0b0e13'
  let rgb: [number, number, number] | null = null
  const hex = /^#([0-9a-f]{3,8})$/i.exec(color.trim())
  if (hex && hex[1]) {
    const h = hex[1]
    if (h.length === 3 || h.length === 4) {
      rgb = [
        parseInt(h.charAt(0) + h.charAt(0), 16),
        parseInt(h.charAt(1) + h.charAt(1), 16),
        parseInt(h.charAt(2) + h.charAt(2), 16),
      ]
    } else if (h.length === 6 || h.length === 8) {
      rgb = [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]
    }
  } else {
    const fn = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(color.trim())
    if (fn) rgb = [Number(fn[1]), Number(fn[2]), Number(fn[3])]
  }
  if (!rgb) return { fill: light, halo: true }
  const lin = (c: number): number => {
    const s = clamp(c, 0, 255) / 255
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4)
  }
  const luminance = 0.2126 * lin(rgb[0]) + 0.7152 * lin(rgb[1]) + 0.0722 * lin(rgb[2])
  return { fill: luminance > 0.3 ? dark : light, halo: false }
}

/* ------------------------------------------------------------------ */
/* Ticks                                                               */
/* ------------------------------------------------------------------ */

export function niceStep(raw: number): number {
  if (!(raw > 0) || !Number.isFinite(raw)) return 1
  const pow = Math.pow(10, Math.floor(Math.log10(raw)))
  const f = raw / pow
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * pow
}

export interface TickSet {
  step: number
  major: number[]
  minor: number[]
}

/**
 * Major ticks at a 1/2/5 step keeping them at least `minMajorPx` apart, minor ticks between them
 * where they stay at least `minMinorPx` apart. `includeEnd` adds a tick at `total` (linear).
 */
export function buildTicks(total: number, pxPerUnit: number, minMajorPx: number, minMinorPx: number, includeEnd: boolean): TickSet {
  if (!(total > 0) || !(pxPerUnit > 0)) return { step: total, major: [0], minor: [] }
  let step = niceStep(minMajorPx / pxPerUnit)
  while (total / step > 600) step = niceStep(step * 2.01)
  const lead = Math.round(step / Math.pow(10, Math.floor(Math.log10(step))))
  let div = lead === 2 ? 4 : 5
  if ((step * pxPerUnit) / div < minMinorPx) div = 2
  if ((step * pxPerUnit) / div < minMinorPx) div = 1
  const major: number[] = []
  const minor: number[] = []
  const eps = step * 1e-6
  for (let i = 0; i * step <= total + eps; i++) {
    const t = i * step
    if (t < total - eps || includeEnd) major.push(Math.min(t, total))
    for (let j = 1; j < div; j++) {
      const m = t + (j * step) / div
      if (m < total - eps) minor.push(m)
    }
  }
  return { step, major, minor }
}

/* ------------------------------------------------------------------ */
/* Ring geometry (angles: 0 at twelve o'clock, rising clockwise)       */
/* ------------------------------------------------------------------ */

export function polar(cx: number, cy: number, r: number, angle: number): Point {
  return { x: cx + r * Math.sin(angle), y: cy - r * Math.cos(angle) }
}

const pt = (p: Point): string => `${r2(p.x)} ${r2(p.y)}`

/** Arc commands from the current point (on radius r at a0) to a1. Split so no piece reaches a half turn. */
export function arcTo(cx: number, cy: number, r: number, a0: number, a1: number): string {
  const delta = a1 - a0
  const pieces = Math.max(1, Math.ceil(Math.abs(delta) / (Math.PI * 0.9)))
  const sweep = delta >= 0 ? 1 : 0
  let d = ''
  for (let i = 1; i <= pieces; i++) {
    d += `A${r2(r)} ${r2(r)} 0 0 ${sweep} ${pt(polar(cx, cy, r, a0 + (delta * i) / pieces))}`
  }
  return d
}

export function arcPath(cx: number, cy: number, r: number, a0: number, a1: number): string {
  return `M${pt(polar(cx, cy, r, a0))}${arcTo(cx, cy, r, a0, a1)}`
}

/** A closed sector of a ring between two radii. */
export function sectorPath(cx: number, cy: number, rIn: number, rOut: number, a0: number, a1: number): string {
  return `${arcPath(cx, cy, rOut, a0, a1)}L${pt(polar(cx, cy, rIn, a1))}${arcTo(cx, cy, rIn, a1, a0)}Z`
}

export interface RibbonHeads {
  start: boolean
  end: boolean
}

export function headsFor(direction: TrackDirection): RibbonHeads {
  return { start: direction === 'ccw' || direction === 'bi', end: direction === 'cw' || direction === 'bi' }
}

export interface RibbonShape {
  bodyHalf: number
  headHalf: number
  headLength: number
}

export function headLengthOn(length: number, heads: RibbonHeads, shape: RibbonShape): number {
  const n = (heads.start ? 1 : 0) + (heads.end ? 1 : 0)
  if (n === 0) return 0
  return Math.min(shape.headLength, Math.max(0, length) * (n === 2 ? 0.4 : 0.6))
}

/** A ribbon along the ring from a0 to a1 (a1 >= a0) with an optional arrow head at either end. */
export function ringRibbonPath(cx: number, cy: number, rMid: number, a0: number, a1: number, heads: RibbonHeads, shape: RibbonShape): string {
  const headAngle = rMid > 0 ? headLengthOn((a1 - a0) * rMid, heads, shape) / rMid : 0
  const s = heads.start ? a0 + headAngle : a0
  const e = heads.end ? a1 - headAngle : a1
  const rO = rMid + shape.bodyHalf
  const rI = rMid - shape.bodyHalf
  const P = (r: number, a: number): string => pt(polar(cx, cy, r, a))
  let d = `M${P(rO, s)}${arcTo(cx, cy, rO, s, e)}`
  if (heads.end) d += `L${P(rMid + shape.headHalf, e)}L${P(rMid, a1)}L${P(rMid - shape.headHalf, e)}`
  d += `L${P(rI, e)}${arcTo(cx, cy, rI, e, s)}`
  if (heads.start) d += `L${P(rMid - shape.headHalf, s)}L${P(rMid, a0)}L${P(rMid + shape.headHalf, s)}`
  return `${d}Z`
}

/** The same ribbon on a straight track from x0 to x1 (x1 >= x0). */
export function barRibbonPath(x0: number, x1: number, yMid: number, heads: RibbonHeads, shape: RibbonShape): string {
  const head = headLengthOn(x1 - x0, heads, shape)
  const s = heads.start ? x0 + head : x0
  const e = heads.end ? x1 - head : x1
  const yT = yMid - shape.bodyHalf
  const yB = yMid + shape.bodyHalf
  let d = `M${r2(s)} ${r2(yT)}L${r2(e)} ${r2(yT)}`
  if (heads.end) d += `L${r2(e)} ${r2(yMid - shape.headHalf)}L${r2(x1)} ${r2(yMid)}L${r2(e)} ${r2(yMid + shape.headHalf)}`
  d += `L${r2(e)} ${r2(yB)}L${r2(s)} ${r2(yB)}`
  if (heads.start) d += `L${r2(s)} ${r2(yMid + shape.headHalf)}L${r2(x0)} ${r2(yMid)}L${r2(s)} ${r2(yMid - shape.headHalf)}`
  return `${d}Z`
}

export function pointsToPath(points: readonly Point[]): string {
  return points.map((p, i) => `${i === 0 ? 'M' : 'L'}${pt(p)}`).join('')
}

export function distancePointToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const len2 = dx * dx + dy * dy
  const t = len2 > 0 ? clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / len2, 0, 1) : 0
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy))
}

/** Radii of the ring at zoom 1, from the size of the panel and the number of rows. */
export interface RingBase {
  labelReserve: number
  rLabel: number
  rTracksOuter: number
  rBackbone: number
  rRow0: number
  pitch: number
  thickness: number
  headerInCorner: boolean
}

export const RING_PIN_OFFSET = 6
export const RING_ELBOW_OFFSET = 13
export const RING_LABEL_OFFSET = 23

export function ringBase(width: number, height: number, rowCount: number): RingBase {
  const labelReserve = clamp(width * 0.2, 56, 128)
  const rLabel = Math.max(46, Math.min(width / 2 - 8 - labelReserve, height / 2 - 22))
  const rTracksOuter = rLabel - RING_LABEL_OFFSET
  const band = rowCount > 0 ? Math.min(rowCount * 17, rTracksOuter * 0.4) : 0
  const pitch = rowCount > 0 ? band / rowCount : 0
  const gap = pitch > 9 ? 2.5 : 1.5
  const thickness = Math.max(0, pitch - gap)
  const rBackbone = rTracksOuter - band - 4
  const inner = rBackbone - (rBackbone >= 84 ? 25 : 11) - 9
  return { labelReserve, rLabel, rTracksOuter, rBackbone, rRow0: rBackbone + 4, pitch, thickness, headerInCorner: inner < 30 }
}

/* ------------------------------------------------------------------ */
/* Callout Packing (least-squares pool adjacent violators)             */
/* ------------------------------------------------------------------ */

export function packCenters(targets: readonly number[], sizes: readonly number[], gap: number, lo: number, hi: number): number[] {
  const n = targets.length
  if (n === 0) return []
  const offs: number[] = [0]
  for (let i = 1; i < n; i++) offs.push(at(offs, i - 1) + at(sizes, i - 1) / 2 + gap + at(sizes, i) / 2)
  interface Block {
    sum: number
    count: number
  }
  const blocks: Block[] = []
  for (let i = 0; i < n; i++) {
    let cur: Block = { sum: at(targets, i) - at(offs, i), count: 1 }
    for (;;) {
      const prev = blocks[blocks.length - 1]
      if (!prev || prev.sum / prev.count <= cur.sum / cur.count) break
      blocks.pop()
      cur = { sum: prev.sum + cur.sum, count: prev.count + cur.count }
    }
    blocks.push(cur)
  }
  const zLo = lo + at(sizes, 0) / 2
  const zHi = Math.max(zLo, hi - at(sizes, n - 1) / 2 - at(offs, n - 1))
  const out: number[] = []
  for (const b of blocks) {
    const z = clamp(b.sum / b.count, zLo, zHi)
    for (let j = 0; j < b.count; j++) out.push(z + at(offs, out.length))
  }
  return out
}

export interface RadialCalloutInput {
  id: string
  angle: number
  width: number
}

export interface RadialCalloutFrame {
  cx: number
  cy: number
  rPinTip: number
  rElbow: number
  rLabel: number
  viewWidth: number
  viewHeight: number
  padX: number
  padY: number
  slotHeight: number
  minSlotHeight: number
}

export interface RadialCallout {
  id: string
  side: 1 | -1
  x0: number
  x1: number
  y: number
  leader: Point[]
}

export interface RadialCalloutResult {
  callouts: RadialCallout[]
  hiddenIds: string[]
  slotHeight: number
}

/**
 * Labels in vertical slots on the left and right of the ring:
 * non-overlapping, never clipped, order-preserving so leaders never cross,
 * and wrapping cleanly around the ring when a straight leader would cross it.
 */
export function packRadialCallouts(inputs: readonly RadialCalloutInput[], f: RadialCalloutFrame): RadialCalloutResult {
  interface Item {
    id: string
    angle: number
    width: number
    side: 1 | -1
    ex: number
    ey: number
    ty: number
    axis: number
  }
  const top = f.padY
  const bottom = Math.max(top, f.viewHeight - f.padY)
  const usable = bottom - top
  const items: Item[] = inputs.map((inp) => {
    const s = Math.sin(inp.angle)
    const c = Math.cos(inp.angle)
    return {
      id: inp.id,
      angle: inp.angle,
      width: inp.width,
      side: s >= 0 ? 1 : -1,
      ex: f.cx + f.rElbow * s,
      ey: f.cy - f.rElbow * c,
      ty: f.cy - f.rLabel * c,
      axis: Math.abs(s),
    }
  })

  let slot = f.slotHeight
  const perSide = Math.max(1, Math.ceil(items.length / 2))
  if (perSide * slot > usable) slot = Math.max(f.minSlotHeight, usable / perSide)
  const capacity = Math.max(1, Math.floor(usable / slot + 1e-6))

  const right = items.filter((i) => i.side === 1)
  const left = items.filter((i) => i.side === -1)
  const handOver = (from: Item[], to: Item[], toSide: 1 | -1): void => {
    while (from.length > capacity && to.length < capacity) {
      let pick = 0
      for (let j = 1; j < from.length; j++) {
        const a = from[j]
        const b = from[pick]
        if (a && b && a.axis < b.axis) pick = j
      }
      const moved = from.splice(pick, 1)[0]
      if (!moved) break
      moved.side = toSide
      to.push(moved)
    }
  }
  handOver(right, left, -1)
  handOver(left, right, 1)

  const hiddenIds: string[] = []
  const thin = (arr: Item[]): Item[] => {
    arr.sort((a, b) => a.ty - b.ty || a.angle - b.angle)
    if (arr.length <= capacity) return arr
    const keep = new Set<number>()
    for (let j = 0; j < capacity; j++) {
      keep.add(capacity === 1 ? Math.floor(arr.length / 2) : Math.round((j * (arr.length - 1)) / (capacity - 1)))
    }
    const kept: Item[] = []
    arr.forEach((it, j) => {
      if (keep.has(j)) kept.push(it)
      else hiddenIds.push(it.id)
    })
    return kept
  }

  interface Placed {
    item: Item
    x0: number
    x1: number
    y: number
    knee: Point | null
    around: number
    lane: number
  }
  const pillHalf = (slot - 2) / 2
  const placed: Placed[] = []
  const centre: Point = { x: f.cx, y: f.cy }
  for (const arr of [thin(right), thin(left)]) {
    const ys = packCenters(
      arr.map((i) => i.ty),
      arr.map(() => slot),
      0,
      top,
      bottom,
    )
    arr.forEach((item, j) => {
      const y = at(ys, j)
      const dyInner = Math.max(0, Math.abs(y - f.cy) - slot / 2)
      const hug = dyInner < f.rLabel ? Math.sqrt(f.rLabel * f.rLabel - dyInner * dyInner) : 0
      const own = item.side * (item.ex - f.cx) + 6
      const off = Math.max(hug, own, 8)
      let x0: number
      let x1: number
      if (item.side === 1) {
        x0 = Math.max(f.padX, Math.min(f.cx + off, f.viewWidth - f.padX - item.width))
        x1 = x0 + item.width
      } else {
        x1 = Math.min(f.viewWidth - f.padX, Math.max(f.cx - off, f.padX + item.width))
        x0 = x1 - item.width
      }
      const elbow: Point = { x: item.ex, y: item.ey }
      let knee: Point | null = null
      let around = 0
      if (!(elbow.x >= x0 + 3 && elbow.x <= x1 - 3)) {
        knee = { x: (item.side === 1 ? x0 : x1) - item.side * 5, y }
        if (distancePointToSegment(centre, elbow, knee) < f.rElbow - 1.5) {
          let aK = Math.atan2(knee.x - f.cx, -(knee.y - f.cy))
          aK += TAU * Math.round((item.angle - aK) / TAU)
          around = aK - item.angle
        }
      }
      placed.push({ item, x0, x1, y, knee, around, lane: 0 })
    })
  }

  const laneGap = 3
  const laneCount = Math.max(1, Math.floor((f.rLabel - 3 - f.rElbow) / laneGap) + 1)
  for (const side of [1, -1] as const) {
    for (const dir of [1, -1] as const) {
      const group = placed.filter((p) => p.item.side === side && p.around !== 0 && Math.sign(p.around) === dir)
      group.sort((a, b) => (dir === 1 ? b.item.angle - a.item.angle : a.item.angle - b.item.angle))
      group.forEach((p, rank) => {
        p.lane = Math.min(rank, laneCount - 1)
      })
    }
  }

  const callouts: RadialCallout[] = placed.map((p) => {
    const { item } = p
    const leader: Point[] = [polar(f.cx, f.cy, f.rPinTip, item.angle)]
    if (!p.knee) {
      leader.push({ x: item.ex, y: item.ey })
      leader.push({ x: item.ex, y: item.ey > p.y ? p.y + pillHalf : p.y - pillHalf })
    } else {
      if (p.around !== 0) {
        const rho = f.rElbow + p.lane * laneGap
        const steps = Math.max(1, Math.ceil(Math.abs(p.around) / 0.16))
        for (let s = 0; s <= steps; s++) leader.push(polar(f.cx, f.cy, rho, item.angle + (p.around * s) / steps))
      } else {
        leader.push({ x: item.ex, y: item.ey })
      }
      leader.push(p.knee)
      leader.push({ x: item.side === 1 ? p.x0 : p.x1, y: p.y })
    }
    return { id: item.id, side: item.side, x0: p.x0, x1: p.x1, y: p.y, leader }
  })
  return { callouts, hiddenIds, slotHeight: slot }
}

export interface LinearCalloutInput {
  id: string
  x: number
  width: number
}

export interface LinearCallout {
  id: string
  x: number
  x0: number
  x1: number
  row: number
}

export interface LinearCalloutResult {
  callouts: LinearCallout[]
  hiddenIds: string[]
  rows: number
}

/** Labels above a straight track: staggered rows (up to maxRows), each row packed. */
export function packLinearCallouts(inputs: readonly LinearCalloutInput[], left: number, right: number, gap: number, maxRows: number): LinearCalloutResult {
  const sorted = [...inputs].sort((a, b) => a.x - b.x)
  const avail = Math.max(1, right - left)
  const need = sorted.reduce((sum, i) => sum + i.width + gap, 0)
  const rows = clamp(Math.ceil(need / avail), 1, Math.max(1, maxRows))
  const perRow: LinearCalloutInput[][] = Array.from({ length: rows }, () => [])
  const used: number[] = new Array<number>(rows).fill(0)
  const hiddenIds: string[] = []
  let turn = 0
  for (const inp of sorted) {
    const row = turn % rows
    const bucket = perRow[row]
    if (!bucket) continue
    const add = inp.width + (bucket.length > 0 ? gap : 0)
    if (at(used, row) + add > avail) {
      hiddenIds.push(inp.id)
      continue
    }
    bucket.push(inp)
    used[row] = at(used, row) + add
    turn++
  }
  const callouts: LinearCallout[] = []
  perRow.forEach((bucket, row) => {
    const centres = packCenters(
      bucket.map((i) => i.x),
      bucket.map((i) => i.width),
      gap,
      left,
      right,
    )
    bucket.forEach((inp, j) => {
      const c = at(centres, j)
      callouts.push({ id: inp.id, x: inp.x, x0: c - inp.width / 2, x1: c + inp.width / 2, row })
    })
  })
  return { callouts, hiddenIds, rows }
}
