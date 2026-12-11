// Labels ALONG THE RING for an OGDRAW circular map, larger text, legend in a strip below: the look approved on 2026-10-05 for the
// map made from OGDRAW's website output (before that, the radial labels were rejected; 24.11.2026 of
// the port: they stuck out like antennas). The reference script was
// a separate curved-label script of 2026-10-04; its rules, kept here:
//   - each label is written letter by letter on an arc beside its block, centred on the block's middle, on the block's side of the ring
//     (outside blocks outside the ring, inside blocks inside it);
//   - upper half of the ring reads clockwise with letter tops away from the centre, lower half counterclockwise with tops toward the centre,
//     so no label is upside down;
//   - the label size is the largest of SIZES at which neighbouring labels on one side keep MIN_GAP_DEG apart;
//   - centre title 36 pt, length line 30 pt, legend twice OGDRAW's size in a strip under the map; the page is a square around the ring
//     and its labels plus that strip.
// New beside the reference five-block map: where labels crowd, one that would come within MIN_GAP_DEG of another slides along its arc past it
// (up to MAX_SLIDE_DEG), else moves to the next arc further out (inside: further in); either way a thin line leads from its block to it. The size is the largest at which one arc
// holds every label, else the largest at which two arcs do, else (a dense genome) the smallest with as many arcs as it takes.
import type { OgdrawDrawing, OgdrawPrim, TextPrim } from './ogdrawModel'
import { helveticaWidth } from './ogdrawSvg'

const CX = 600, CY = 600 // OGDRAW's circle centre
const MAIN_RADIUS = 387.5
const SIZES = [34, 32, 30, 28, 26, 24, 22, 20, 18, 16, 14]
const MIN_GAP_DEG = 3
const MAX_SLIDE_DEG = 20
/** Width of a line from a block to its name: 1 pt, so it reads black in the preview too; 0.5 pt was smoothed to grey (remark of 24.11.2026). */
const LEADER_WIDTH = 1
/** A name this short (and without a space) stands RADIALLY, as OGDRAW sets it (24.11.2026: "Kurze Namen koennen radial sein"). */
const SHORT_MAX = 6
const isShort = (t: string) => t.length <= SHORT_MAX && !/\s/.test(t)
const GAP = 14 // clearance between the ring's edge and the letters
/** Minimum distance from the circle centre for inside labels so they never crash into the centre title (issue #246). */
const MIN_INNER_LABEL_R = 210
const CAP = 0.72 // cap height of Helvetica in em
const TITLE_SIZE = 36, LENGTH_SIZE = 30, LEGEND_SCALE = 2
const MARGIN = 30
const DEG = Math.PI / 180

const norm = (a: number) => ((a % 360) + 360) % 360
const angleOf = (x: number, y: number) => norm(Math.atan2(y - CY, x - CX) / DEG)
const angDist = (a: number, b: number) => { const d = Math.abs(norm(a) - norm(b)); return Math.min(d, 360 - d) }

interface Item { text: string; name: string | undefined; mid: number; outside: boolean; edgeR: number }
/** `at`: the angle the label is centred on; its block's middle (`mid`) unless it had to slide aside. */
interface Placed extends Item { size: number; rb: number; w: number; span: number; upper: boolean; track: number; at: number; radial: boolean }

/** The block a label belongs to: the arc of the same name on the same side whose middle is nearest to where OGDRAW put the label. */
function itemsOf(d: OgdrawDrawing): Item[] {
  const arcs = d.primitives.flatMap((p) => (p.kind === 'arc' && p.role === 'feature' && p.name !== undefined && p.lineWidth >= 2 ? [p] : []))
  const out: Item[] = []
  for (const p of d.primitives) {
    if (p.kind !== 'text' || p.role !== 'label') continue
    const r = Math.hypot(p.x - CX, p.y - CY)
    const outside = r > MAIN_RADIUS
    const at = angleOf(p.x, p.y)
    const same = arcs.filter((a) => a.name === p.name && (a.r > MAIN_RADIUS) === outside)
    let best: (typeof arcs)[number] | undefined
    let bestD = Infinity
    for (const a of same) {
      const a1 = a.a1 < a.a0 ? a.a1 + 360 : a.a1
      const dd = angDist((a.a0 + a1) / 2, at)
      if (dd < bestD) { bestD = dd; best = a }
    }
    const mid = best ? norm((best.a0 + (best.a1 < best.a0 ? best.a1 + 360 : best.a1)) / 2) : at
    // the ring's edge on this side: the outer edge of outside blocks, the inner edge of inside blocks
    const ref = best ?? same[0]
    const edgeR = ref ? (outside ? ref.r + ref.lineWidth / 2 : ref.r - ref.lineWidth / 2) : outside ? 412 : 363
    out.push({ text: p.text, name: p.name, mid, outside, edgeR })
  }
  return out
}

/** Baseline radius of a label: outside the ring (or inside it), letters on the far side of the gap, tops pointing as the half wants. */
function baseline(it: Item, size: number, track: number, upper: boolean): number {
  const step = track * size * 1.25
  if (it.outside) return it.edgeR + GAP + step + (upper ? 0 : CAP * size)
  return it.edgeR - GAP - step - (upper ? CAP * size : 0)
}

/** The radial band (inner and outer radius) track `t` holds on a side: the letters of a label set along the ring on that track. */
function trackBand(it: Item, size: number, t: number): [number, number] {
  const near = it.outside ? it.edgeR + GAP + t * size * 1.25 : it.edgeR - GAP - t * size * 1.25
  return it.outside ? [near, near + CAP * size] : [near - CAP * size, near]
}

/**
 * All labels at one size; null when a long label would need a track beyond `maxTrack` (0 = every label on the arc next to the ring).
 * Long names first, along the ring: centred on the block, else slid along the arc past the label in the way (as far as MAX_SLIDE_DEG),
 * else one arc further out. Then the short names radially: at the block when the tracks the text crosses are free there, else slid aside,
 * else standing radially beyond the last track used at that angle; a radial name blocks only the tracks its length crosses.
 */
function place(items: Item[], size: number, maxTrack: number): Placed[] | null {
  const out: Placed[] = []
  for (const side of [true, false]) {
    const list = items.filter((i) => i.outside === side).sort((a, b) => a.mid - b.mid)
    // per track: the angular stretches (degrees) already taken; a new label keeps MIN_GAP_DEG from every one of them, across 0 too
    const taken: [number, number][][] = []
    const radialTaken: { s: number; e: number; r0: number; r1: number }[] = []
    const free = (list2: [number, number][], s: number, e: number) =>
      list2.every(([a, b]) => [-360, 0, 360].every((k) => s >= b + k + MIN_GAP_DEG || e <= a + k - MIN_GAP_DEG))
    const overlapR = (a0: number, a1: number, b0: number, b1: number) => Math.max(a0, b0) < Math.min(a1, b1)

    for (const it of list.filter((i) => !isShort(i.text))) {
      const w = helveticaWidth(it.text, size)
      for (let track = 0; ; track++) {
        if (track > maxTrack) return null
        const fits = (c: number) => {
          const up = Math.sin(c * DEG) > 0
          const rb = baseline(it, size, track, up)
          const span = (w / 2 / rb) / DEG
          return free(taken[track] ?? [], c - span, c + span) ? { c, up, rb, span } : null
        }
        let got = fits(it.mid)
        if (!got) {
          const cands: number[] = []
          const span0 = (w / 2 / baseline(it, size, track, true)) / DEG
          for (const [a, b] of taken[track] ?? []) for (const k of [-360, 0, 360]) cands.push(b + k + MIN_GAP_DEG + span0 + 0.01, a + k - MIN_GAP_DEG - span0 - 0.01)
          cands.sort((x, y) => Math.abs(x - it.mid) - Math.abs(y - it.mid))
          for (const c of cands) { if (Math.abs(c - it.mid) > MAX_SLIDE_DEG) break; got = fits(c); if (got) break }
        }
        if (got) {
          ;(taken[track] ??= []).push([got.c - got.span, got.c + got.span])
          out.push({ ...it, size, rb: got.rb, w, span: got.span, upper: got.up, track, at: norm(got.c), radial: false })
          break
        }
      }
    }

    for (const it of list.filter((i) => isShort(i.text))) {
      const w = helveticaWidth(it.text, size)
      const near0 = it.outside ? it.edgeR + GAP : it.edgeR - GAP
      // the radial reach of the text starting at radius `near`, and whether it is clear at angle c
      const reach = (near: number): [number, number] => (it.outside ? [near, near + w] : [near - w, near])
      const fits = (c: number, near: number) => {
        const span = ((0.5 * size) / near) / DEG
        const [r0, r1] = reach(near)
        if (!it.outside && r0 < MIN_INNER_LABEL_R) return null
        for (let t = 0; t < taken.length; t++) {
          const [b0, b1] = trackBand(it, size, t)
          if (overlapR(r0, r1, b0, b1) && !free(taken[t], c - span, c + span)) return null
        }
        for (const q of radialTaken) {
          if (overlapR(r0, r1, q.r0, q.r1) && !free([[q.s, q.e]], c - span, c + span)) return null
        }
        return { c, near, span }
      }
      let got = fits(it.mid, near0)
      if (!got) {
        const span0 = ((0.5 * size) / near0) / DEG
        const cands: number[] = []
        for (const q of radialTaken) for (const k of [-360, 0, 360]) cands.push(q.e + k + MIN_GAP_DEG + span0 + 0.01, q.s + k - MIN_GAP_DEG - span0 - 0.01)
        for (const t of taken) for (const [a, b] of t) for (const k of [-360, 0, 360]) cands.push(b + k + MIN_GAP_DEG + span0 + 0.01, a + k - MIN_GAP_DEG - span0 - 0.01)
        cands.sort((x, y) => Math.abs(x - it.mid) - Math.abs(y - it.mid))
        for (const c of cands) { if (Math.abs(c - it.mid) > MAX_SLIDE_DEG) break; got = fits(c, near0); if (got) break }
      }
      // last resort: radially beyond the outermost curved track up to `maxTrack` (never stacked unboundedly into spikes or into the centre title, issue #246)
      for (let t = 0; !got && t <= maxTrack; t++) {
        const [b0, b1] = trackBand(it, size, t)
        got = fits(it.mid, it.outside ? b1 + 2 : b0 - 2)
      }
      if (!got) return null
      radialTaken.push({ s: got.c - got.span, e: got.c + got.span, r0: reach(got.near)[0], r1: reach(got.near)[1] })
      const slidOrOut = angDist(got.c, it.mid) > 0.5 || got.near !== near0
      out.push({ ...it, size, rb: got.near, w, span: got.span, upper: Math.sin(got.c * DEG) > 0, track: slidOrOut && got.near !== near0 ? 1 : 0, at: norm(got.c), radial: true })
    }
  }
  return out
}

/** The letters of one label as text primitives, set as the reference script sets them. */
function letters(q: Placed, color: TextPrim['color']): TextPrim[] {
  if (q.radial) {
    // OGDRAW's radial label: on the right half reading away from the ring (outside) or towards the centre (inside), on the left half
    // turned by 180 degrees so it never stands on its head; centred across its radial line by a third of the size
    const right = Math.cos(q.at * DEG) >= 0
    const rotate = right ? q.at : q.at + 180
    const align: TextPrim['align'] = q.outside === right ? 'left' : 'right'
    const up = (rotate + 90) * DEG
    const x = CX + q.rb * Math.cos(q.at * DEG) - 0.36 * q.size * Math.cos(up)
    const y = CY + q.rb * Math.sin(q.at * DEG) - 0.36 * q.size * Math.sin(up)
    return [{ kind: 'text', x, y, text: q.text, rotate, align, font: 'Helvetica', size: q.size, color, role: 'label', ...(q.name !== undefined ? { name: q.name } : {}) }]
  }
  const out: TextPrim[] = []
  const th = q.at * DEG
  const half = q.w / 2 / q.rb
  let pos = 0
  for (const ch of q.text) {
    const w = helveticaWidth(ch, q.size)
    if (ch !== ' ') {
      const off = (pos + w / 2) / q.rb
      const t = q.upper ? th + half - off : th - half + off
      const phi = t / DEG + (q.upper ? -90 : 90)
      out.push({
        kind: 'text', x: CX + q.rb * Math.cos(t), y: CY + q.rb * Math.sin(t), text: ch, rotate: phi, align: 'center',
        font: 'Helvetica', size: q.size, color, role: 'label', ...(q.name !== undefined ? { name: q.name } : {}),
      })
    }
    pos += w
  }
  return out
}

function move(p: OgdrawPrim, f: (x: number, y: number) => [number, number], k = 1): OgdrawPrim {
  switch (p.kind) {
    case 'arc': case 'circle': { const [cx, cy] = f(p.cx, p.cy); return { ...p, cx, cy, r: p.r * k, lineWidth: p.lineWidth * k } }
    case 'circletext': { const [cx, cy] = f(p.cx, p.cy); return { ...p, cx, cy, r: p.r * k, size: p.size * k } }
    case 'polyline': return { ...p, points: p.points.map(([x, y]) => f(x, y)), lineWidth: p.lineWidth * k }
    case 'polygon': return { ...p, points: p.points.map(([x, y]) => f(x, y)) }
    case 'box': { const [x1, y1] = f(p.x1, p.y1); const [x2, y2] = f(p.x2, p.y2); return { ...p, x1, y1, x2, y2, lineWidth: p.lineWidth * k } }
    case 'text': { const [x, y] = f(p.x, p.y); return { ...p, x, y, size: p.size * k } }
  }
}

/** The circular map with its labels along the ring, larger centre text, and the legend in a strip below. */
export function curveCircularLabels(d: OgdrawDrawing): OgdrawDrawing {
  const items = itemsOf(d)
  // A DENSE genome keeps OGDRAW's own radial labels (chosen 24.11.2026): dense = the labels of one side of the ring, at the smallest
  // size and with their gaps, need more than the whole circle (tobacco plastome NC_001879: far more; pDC134 and the five-block vector:
  // well under). Short names would otherwise all fit somewhere, pushed out on long lines, which reads worse than OGDRAW's arrangement.
  const small = SIZES[SIZES.length - 1]
  for (const side of [true, false]) {
    let need = 0
    for (const it of items.filter((i) => i.outside === side)) {
      const r = it.outside ? it.edgeR + GAP : it.edgeR - GAP
      const width = isShort(it.text) ? small : helveticaWidth(it.text, small)
      need += (width / r) / DEG + MIN_GAP_DEG
    }
    if (need > 360) return d
  }
  // the largest size at which every label sits on the arc next to the ring; failing that, the largest at which a second arc is enough;
  // failing that (a dense genome), the smallest size with as many arcs as it takes
  let placed: Placed[] | null = null
  for (const maxTrack of [0, 1]) {
    for (const size of SIZES) { placed = place(items, size, maxTrack); if (placed) break }
    if (placed) break
  }
  // a dense genome (a plastome with a hundred genes) fits no size on two arcs: there the labels crowd into each other and their lines
  // cross, and OGDRAW's own radial labels, made for exactly that, stay (measured 24.11.2026 on NC_001879)
  if (!placed) return d

  const map: OgdrawPrim[] = []
  const legend: OgdrawPrim[] = []
  for (const p of d.primitives) {
    if (p.role === 'label' || p.role === 'label-line') continue
    if (p.role === 'legend') { legend.push(p); continue }
    if (p.kind === 'text' && p.role === 'title') { map.push({ ...p, size: p.size === 22 ? LENGTH_SIZE : p.size === 24 ? TITLE_SIZE : p.size }); continue }
    map.push(p)
  }
  // the title lines were set for 24 and 22 pt at y 635 / 595 / 555; spread them for the larger sizes
  for (const p of map) if (p.kind === 'text' && p.role === 'title') p.y = CY + (p.y - CY) * 1.45
  for (const q of placed) {
    map.push(...letters(q, [0, 0, 0]))
    if (q.track > 0 || angDist(q.at, q.mid) > 0.5) {
      // a label that slid aside or moved out: a thin line from its block, out radially, then over to the middle of its text
      const band = q.radial ? (q.outside ? q.rb - 2 : q.rb + 2) : q.outside ? q.rb - (q.upper ? 0 : CAP * q.size) - 2 : q.rb + (q.upper ? CAP * q.size : 0) + 2
      const kink = q.outside ? q.edgeR + GAP / 2 : q.edgeR - GAP / 2
      const pt = (r: number, a: number): [number, number] => [CX + r * Math.cos(a * DEG), CY + r * Math.sin(a * DEG)]
      map.push({ kind: 'polyline', points: [pt(q.edgeR, q.mid), pt(kink, q.mid), pt(band, q.at)], lineWidth: LEADER_WIDTH, color: [0, 0, 0], role: 'label-line', ...(q.name !== undefined ? { name: q.name } : {}) })
    }
  }

  // the page: a square around everything drawn of the map, the legend strip below it
  let reach = MAIN_RADIUS + 80
  for (const q of placed) if (q.outside) reach = Math.max(reach, q.radial ? q.rb + q.w + 4 : q.rb + (q.upper ? CAP * q.size + 4 : 4))
  for (const p of map) {
    if (p.kind === 'arc' || p.kind === 'circle') reach = Math.max(reach, Math.hypot(p.cx - CX, p.cy - CY) + p.r + p.lineWidth / 2)
    if (p.kind === 'polygon' || p.kind === 'polyline') for (const [x, y] of p.points) reach = Math.max(reach, Math.hypot(x - CX, y - CY))
  }
  const half = reach + MARGIN
  const legendBoxes = legend.filter((p) => p.kind === 'box')
  const legendTop = legendBoxes.length ? Math.max(...legendBoxes.map((p) => (p.kind === 'box' ? Math.max(p.y1, p.y2) : 0))) : 0
  const legendTextW = Math.max(0, ...legend.map((p) => (p.kind === 'text' ? p.x - 10 + helveticaWidth(p.text, p.size) : 0)))
  const strip = legend.length ? (legendTop - 10) * LEGEND_SCALE + 2 * MARGIN : 0
  const width = Math.max(2 * half, legendTextW * LEGEND_SCALE + 2 * MARGIN)
  const height = 2 * half + strip
  const dx = width / 2 - CX, dy = strip + half - CY
  const primitives = [
    ...map.map((p) => move(p, (x, y) => [x + dx, y + dy])),
    ...legend.map((p) => move(p, (x, y) => [MARGIN + (x - 10) * LEGEND_SCALE, MARGIN + (y - 10) * LEGEND_SCALE], LEGEND_SCALE)),
  ]
  return { width, height, primitives }
}
