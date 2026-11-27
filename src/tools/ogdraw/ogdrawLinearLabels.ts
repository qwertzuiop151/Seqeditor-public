// Labels of an OGDRAW LINEAR map, all horizontal (24.11.2026 of the port's linear map: "why is it in 90°? no reason for this in
// linear maps"). OGDRAW 1.1.1 turns a label by 90 degrees when it does not fit over its block (Linear::_relocate_overlapping_labels), and
// it lets a label run past the page's edge. Here every label is set horizontally, centred over its block (above the line for the direct
// strand, below for the complementary one) and kept inside the page; one that would come within MIN_GAP of another slides aside (up to
// MAX_SLIDE) or moves to the next row further from the line, and a thin line leads from its block to it. The size is the largest of SIZES
// at which every label fits in at most two rows; failing that, the smallest with as many rows as the space up to the title holds.
import type { OgdrawDrawing, OgdrawPrim, TextPrim } from './ogdrawModel'
import { helveticaWidth } from './ogdrawSvg'

const MID = 300 // the sequence line (OGDRAW Linear: PS_Y_SIZE 600 * 0.5)
const BLOCK = 25 // block height above or below the line
const GAP = 8 // between a block and the first row of labels
const SIZES = [14, 13, 12, 11, 10]
const MIN_GAP = 6 // points between two labels in a row
const MAX_SLIDE = 60
/** Width of a line from a block to its name: 1 pt, so it reads black in the preview too; 0.5 pt was smoothed to grey (remark of 24.11.2026). */
const LEADER_WIDTH = 1
/** Points between a line and a label it passes (report of 24.11.2026: "linker" stood on the line to the label beside it). */
const LINE_GAP = 4
/** Room a name written INSIDE its block keeps to the block's ends (24.11.2026: where possible, write into the box). */
const INSIDE_PAD = 4
const INSIDE_MAX = 14 // the block is 25 pt high
const fitsInside = (it: Item) => insideSize(it) !== null
/** The largest size up to INSIDE_MAX (down to 10) at which the name fits into its block; null = it does not. */
const insideSize = (it: Item): number | null => { for (let sz = INSIDE_MAX; sz >= 10; sz--) if (helveticaWidth(it.text, sz) + 2 * INSIDE_PAD <= it.x1 - it.x0) return sz; return null }
const PAGE_MARGIN = 10
const TITLE_FLOOR = 470 // the title lines start at 480 (PS_Y_SIZE * 0.8 = the length line's baseline): rows stay below
const BOTTOM_FLOOR = 40 // the scale bar sits at y 10..25

/** `fill`: the block's colour (for the colour of a name written inside it). */
interface Item { text: string; name: string | undefined; x0: number; x1: number; up: boolean; fill: readonly [number, number, number] }
/** `line`: it gets a line to its block (it stands off its block, in an outer row, or is wider than its block). */
interface Placed extends Item { size: number; row: number; cx: number; w: number; y: number; line: boolean; inside: boolean }

function itemsOf(d: OgdrawDrawing): Item[] {
  const blocks = d.primitives.flatMap((p) => (p.kind === 'box' && p.role === 'feature' && p.name !== undefined ? [p] : []))
  const out: Item[] = []
  for (const p of d.primitives) {
    if (p.kind !== 'text' || p.role !== 'label') continue
    const same = blocks.filter((b) => b.name === p.name)
    // the block of this label: the one of its name whose middle is nearest to where OGDRAW put the label
    let best = same[0]
    let bestD = Infinity
    for (const b of same) {
      const dd = Math.abs((b.x1 + b.x2) / 2 - p.x)
      if (dd < bestD) { bestD = dd; best = b }
    }
    if (!best) continue
    out.push({ text: p.text, name: p.name, x0: Math.min(best.x1, best.x2), x1: Math.max(best.x1, best.x2), up: Math.max(best.y1, best.y2) > MID + 1, fill: best.color })
  }
  return out
}

/** Baseline of row `row`: above the blocks for the direct strand, below them for the complementary one. */
const baselineOf = (up: boolean, size: number, row: number) =>
  up ? MID + BLOCK + GAP + row * size * 1.3 : MID - BLOCK - GAP - size * 0.75 - row * size * 1.3

function place(items: Item[], size: number, maxRow: number, width: number, allowCrossing: boolean): Placed[] | null {
  const out: Placed[] = []
  for (const up of [true, false]) {
    // per row: what is taken, the labels and the lines that cross the row on their way to a label further out; neither may meet another
    const rows: [number, number][][] = []
    const lines: [number, number][][] = []
    const meets = (list: [number, number][] | undefined, a: number, b: number, gap: number) => (list ?? []).some(([s, e]) => !(a >= e + gap || b <= s - gap))
    const free = (row: number, a: number, b: number) => !meets(rows[row], a, b, MIN_GAP) && !meets(lines[row], a, b, LINE_GAP)
    // the line to a label in `row` crosses rows 0..row-1 between the block's middle and the label's middle
    const lineFree = (row: number, from: number, to: number) => {
      for (let r = 0; r < row; r++) if (meets(rows[r], Math.min(from, to), Math.max(from, to), LINE_GAP)) return false
      return true
    }
    // the narrower name first: a short one takes its place over its block, a long one that would cover its neighbours moves out instead
    // a name that fits into its block is written there, centred, and takes no room in the rows
    for (const it of items.filter((i) => i.up === up && fitsInside(i))) {
      const sz = insideSize(it) as number
      out.push({ ...it, size: sz, row: -1, cx: (it.x0 + it.x1) / 2, w: helveticaWidth(it.text, sz), y: (up ? MID + BLOCK / 2 : MID - BLOCK / 2) - 0.36 * sz, line: false, inside: true })
    }
    const outside = items.filter((i) => i.up === up && !fitsInside(i))
    // where the lines start: the middle of every block whose name stands outside it. A name in the first row must not cover another
    // block's start, or that block's line would run through it (the report: "linker" stood on the line to "N-terminal ...")
    const anchors = outside.map((i) => (i.x0 + i.x1) / 2)
    const coversAnchor = (own: number, a: number, b: number) => anchors.some((x) => x !== own && x > a - LINE_GAP && x < b + LINE_GAP)
    for (const it of outside.sort((a, b) => helveticaWidth(a.text, size) - helveticaWidth(b.text, size) || (a.x0 + a.x1) - (b.x0 + b.x1))) {
      const w = helveticaWidth(it.text, size)
      const want = (it.x0 + it.x1) / 2
      const clampC = (c: number) => Math.min(width - PAGE_MARGIN - w / 2, Math.max(PAGE_MARGIN + w / 2, c))
      let done = false
      // first a place whose line crosses no label; only if there is none, one whose line does (a crossing line beats a turned label)
      for (const strict of allowCrossing ? [true, false] : [true]) {
        for (let row = 0; row <= maxRow && !done; row++) {
          const y = baselineOf(up, size, row)
          if (up ? y + size > TITLE_FLOOR : y < BOTTOM_FLOOR) break
          const cands = [clampC(want)]
          for (const [s, e] of rows[row] ?? []) cands.push(clampC(e + MIN_GAP + w / 2 + 0.01), clampC(s - MIN_GAP - w / 2 - 0.01))
          // just beside another block's line start, and beside the lines already running through this row
          if (row === 0) for (const x of anchors) cands.push(clampC(x + LINE_GAP + w / 2 + 1), clampC(x - LINE_GAP - w / 2 - 1))
          for (const [s, e] of lines[row] ?? []) cands.push(clampC(e + LINE_GAP + w / 2 + 1), clampC(s - LINE_GAP - w / 2 - 1))
          cands.sort((x, z) => Math.abs(x - want) - Math.abs(z - want))
          for (const c of cands) {
            if (Math.abs(c - clampC(want)) > MAX_SLIDE) break
            // a name wider than its block gets a line too, so it is clear which of several small blocks it belongs to (report of 24.11.2026)
            const needsLine = row > 0 || c - w / 2 > it.x1 || c + w / 2 < it.x0 || w > it.x1 - it.x0
            if (free(row, c - w / 2, c + w / 2) && (!strict || row > 0 || !coversAnchor(want, c - w / 2, c + w / 2)) && (!needsLine || !strict || lineFree(row, want, c))) {
              ;(rows[row] ??= []).push([c - w / 2, c + w / 2])
              if (needsLine) for (let r = 0; r < row; r++) (lines[r] ??= []).push([Math.min(want, c), Math.max(want, c)])
              out.push({ ...it, size, row, cx: c, w, y, line: needsLine, inside: false })
              done = true
              break
            }
          }
        }
        if (done) break
      }
      if (!done) return null
    }
  }
  return out
}

/** The linear map with every label horizontal (the legend page is untouched). */
export function straightenLinearLabels(d: OgdrawDrawing): OgdrawDrawing {
  const items = itemsOf(d)
  let placed: Placed[] | null = null
  // no line across a label if any size and up to four rows allow it; else lines may cross (still never a turned label)
  for (const maxRow of [1, 2, 3]) for (const size of SIZES) { if (!placed) placed = place(items, size, maxRow, d.width, false) }
  for (const size of SIZES) { if (!placed) placed = place(items, size, 1, d.width, true) }
  if (!placed) placed = place(items, SIZES[SIZES.length - 1], 99, d.width, true)
  if (!placed) return d // more labels than the space between the line and the title holds even at 10 pt: OGDRAW's own arrangement

  const primitives: OgdrawPrim[] = d.primitives.filter((p) => p.role !== 'label' && p.role !== 'label-line')
  for (const q of placed) {
    // inside a block: black on a light fill, white on a dark one (relative luminance, as WCAG computes it)
    const lin = (v: number) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4 }
    const dark = q.inside && 0.2126 * lin(q.fill[0]) + 0.7152 * lin(q.fill[1]) + 0.0722 * lin(q.fill[2]) < 0.25
    const t: TextPrim = { kind: 'text', x: q.cx, y: q.y, text: q.text, rotate: 0, align: 'center', font: 'Helvetica', size: q.size, color: dark ? [255, 255, 255] : [0, 0, 0], role: 'label', ...(q.name !== undefined ? { name: q.name } : {}) }
    primitives.push(t)
    const blockC = (q.x0 + q.x1) / 2
    if (q.line) {
      // a thin line from the middle of the block's edge to the label
      const from: [number, number] = [blockC, q.up ? MID + BLOCK : MID - BLOCK]
      const to: [number, number] = [q.cx, q.up ? q.y - 2 : q.y + q.size * 0.75 + 2]
      primitives.push({ kind: 'polyline', points: [from, to], lineWidth: LEADER_WIDTH, color: [0, 0, 0], role: 'label-line', ...(q.name !== undefined ? { name: q.name } : {}) })
    }
  }
  return { ...d, primitives }
}
