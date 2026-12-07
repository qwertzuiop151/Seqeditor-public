// The figures of the RNA folding window as SVG text: the structure drawing, the dot plot of the base-pair probabilities and the mountain plot with the positional entropy. They follow the pages of the
// RNAfold web server (a drawing in a 452 x 650 frame with the colour bar below it, the dot plot with the pairs of the minimum free energy structure in its lower left triangle, the mountain plot with its three
// curves), on white, with the colours of the base scale of rnaFoldColours.ts instead of the rainbow. One string per figure serves the screen AND the saved or copied image, so the file shows what the window showed.
// Pure: the numbers come from the analysis (rnaFoldAnalysis.ts) and the geometry from structureDrawing.ts; every text that comes from outside is escaped.
import type { RnaFoldingAnalysis, StructureWithEnergy } from './rnaFoldAnalysis'
import { BASE_RADIUS, drawStructure, fitDrawing } from './structureDrawing'
import { PALETTE, colourOf, textColourOn } from './rnaFoldColours'

export type ColourMode = 'probability' | 'entropy' | 'none'

export interface FigureSvg {
  svg: string
  /** The size the drawing is laid out in; the SVG scales to what it is put in. */
  width: number
  height: number
}

export const escapeXml = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const n1 = (v: number) => v.toFixed(1)
const n2 = (v: number) => v.toFixed(2)

/** A step of 1, 2 or 5 times a power of ten such that about `target` steps cover `range`. */
export function niceStep(range: number, target: number): number {
  if (!(range > 0) || !(target > 0)) return 1
  const raw = range / target
  const pow = Math.pow(10, Math.floor(Math.log10(raw)))
  const f = raw / pow
  const base = f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10
  return base * pow
}

const svgOpen = (w: number, h: number, label: string, font: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${escapeXml(label)}" font-family="${font}"><rect width="${w}" height="${h}" fill="#ffffff"/>`

// ---------------------------------------------------------------------------------------------------------------------------------------------
// the structure drawing
// ---------------------------------------------------------------------------------------------------------------------------------------------

/** The frame of the web server's drawing. */
export const FRAME_W = 452
export const FRAME_H = 650
const BAR_H = 46

export interface StructureSvgOptions {
  colour: ColourMode
  /** Draw the letter of each base on its disc. */
  letters: boolean
  /** Number every tenth base (every 50th above 300 bases, every 100th above 1,000), counted from the first base of the folded region. */
  numbers: boolean
  /** The name of the figure for readers of the SVG file and for screen readers. */
  title: string
}

/** The value (0..1) a base is coloured by, or null where the drawing is not coloured. */
function baseValue(a: RnaFoldingAnalysis, s: StructureWithEnergy, mode: ColourMode, i: number): number | null {
  if (mode === 'probability') return s.stateProbability[i]
  if (mode === 'entropy') return 1 - Math.min(1, a.entropy[i] / a.entropyScale)
  return null
}

/** What the tooltip of a base says: its place, its partner and the value it is coloured by, in words (a colour never stands alone). */
export function baseTooltip(a: RnaFoldingAnalysis, s: StructureWithEnergy, mode: ColourMode, i: number): string {
  const letter = a.sequence[i]
  const j = s.partner[i]
  const where = j >= 0 ? `${letter}${i + 1} paired with ${a.sequence[j]}${j + 1}` : `${letter}${i + 1} unpaired`
  if (mode === 'probability') return `${where}, ${j >= 0 ? 'p(pair)' : 'p(unpaired)'} = ${n2(s.stateProbability[i])}`
  if (mode === 'entropy') return `${where}, positional entropy ${n2(a.entropy[i])} bits`
  return where
}

export function structureSvg(a: RnaFoldingAnalysis, s: StructureWithEnergy, o: StructureSvgOptions): FigureSvg {
  const d = drawStructure(s.partner)
  const bar = o.colour !== 'none'
  const fit = fitDrawing(d, FRAME_W, FRAME_H - (bar ? BAR_H + 10 : 0), 14)
  const sc = fit.scale
  const X = (i: number) => fit.offsetX + d.x[i] * sc
  const Y = (i: number) => fit.offsetY + d.y[i] * sc
  const R = BASE_RADIUS * sc
  const out: string[] = [svgOpen(FRAME_W, FRAME_H, o.title, 'Arial, Helvetica, sans-serif')]
  // the backbone: one line through all bases; the pairs: straight rungs
  out.push(`<polyline fill="none" stroke="#111" stroke-width="${(1.5 * sc).toFixed(3)}" points="${Array.from({ length: d.n }, (_, i) => `${n2(X(i))},${n2(Y(i))}`).join(' ')}"/>`)
  for (const [i, j] of d.pairs) out.push(`<line x1="${n2(X(i))}" y1="${n2(Y(i))}" x2="${n2(X(j))}" y2="${n2(Y(j))}" stroke="#111" stroke-width="${sc.toFixed(3)}"/>`)
  // the bases: a disc coloured by the value, its letter, a tooltip
  for (let i = 0; i < d.n; i++) {
    const v = baseValue(a, s, o.colour, i)
    const fill = v === null ? '#ffffff' : colourOf(v)
    out.push(`<g><title>${escapeXml(baseTooltip(a, s, o.colour, i))}</title><circle cx="${n2(X(i))}" cy="${n2(Y(i))}" r="${R.toFixed(3)}" fill="${fill}" stroke="#8a949c" stroke-width="${(0.6 * sc).toFixed(3)}"/>`)
    if (o.letters) out.push(`<text x="${n2(X(i))}" y="${n2(Y(i) + 4.2 * sc)}" text-anchor="middle" font-size="${(12 * sc).toFixed(2)}" fill="${v === null ? '#111111' : textColourOn(fill)}">${escapeXml(a.sequence[i])}</text>`)
    out.push('</g>')
  }
  if (o.numbers) out.push(numberLabels(s, d.n, X, Y, R, sc))
  if (bar) out.push(colourBar(o.colour, a))
  out.push('</svg>')
  return { svg: out.join(''), width: FRAME_W, height: FRAME_H }
}

/** The step between numbered bases: every tenth, and fewer where there are many bases. */
export const numberStep = (n: number): number => (n <= 300 ? 10 : n <= 1000 ? 50 : 100)

/** The turns tried, in radians, to bring a label clear of the discs of other bases: straight outwards first, then ever further to either side, last back over the structure. */
const LABEL_TURNS = [0, 0.6, -0.6, 1.2, -1.2, 1.8, -1.8, Math.PI]

/** The labels of the numbered bases: grey with a white edge, a short stroke from the disc outwards (away from the loop or the helix the base stands in, turned aside where another base is in the way) and the number. */
function numberLabels(s: StructureWithEnergy, n: number, X: (i: number) => number, Y: (i: number) => number, R: number, sc: number): string {
  const step = numberStep(n)
  const xs = Float64Array.from({ length: n }, (_, i) => X(i))
  const ys = Float64Array.from({ length: n }, (_, i) => Y(i))
  const reach = R + 11 * sc // from the middle of the base to the middle of its label
  const parts: string[] = [`<g fill="#5b6770" font-size="${(10.5 * sc).toFixed(2)}" text-anchor="middle">`]
  for (let i = step - 1; i < n; i += step) {
    const prev = i > 0 ? i - 1 : i
    const next = i < n - 1 ? i + 1 : i
    let vx = xs[i] - (xs[prev] + xs[next]) / 2
    let vy = ys[i] - (ys[prev] + ys[next]) / 2
    let len = Math.hypot(vx, vy)
    if (len < 1e-6 * Math.max(1, R)) {
      // a straight run of the backbone (a helix strand): perpendicular to it, on the side away from the partner
      const tx = xs[next] - xs[prev]
      const ty = ys[next] - ys[prev]
      const tl = Math.hypot(tx, ty) || 1
      vx = -ty / tl
      vy = tx / tl
      const j = s.partner[i]
      if (j >= 0 && vx * (xs[j] - xs[i]) + vy * (ys[j] - ys[i]) > 0) {
        vx = -vx
        vy = -vy
      }
      len = 1
    }
    vx /= len
    vy /= len
    // the first turn that leaves the label clear of every other base (its middle at least R + 6 units from their middles), else the turn with the most room
    let best = { x: vx, y: vy, room: -1 }
    for (const turn of LABEL_TURNS) {
      const dx = vx * Math.cos(turn) - vy * Math.sin(turn)
      const dy = vx * Math.sin(turn) + vy * Math.cos(turn)
      const cx = xs[i] + dx * reach
      const cy = ys[i] + dy * reach
      let room = Infinity
      for (let k = 0; k < n; k++) if (k !== i) room = Math.min(room, Math.hypot(xs[k] - cx, ys[k] - cy))
      if (room > best.room) best = { x: dx, y: dy, room }
      if (room >= R + 6 * sc) break
    }
    const x1 = xs[i] + best.x * R
    const y1 = ys[i] + best.y * R
    const x2 = xs[i] + best.x * (R + 5 * sc)
    const y2 = ys[i] + best.y * (R + 5 * sc)
    parts.push(`<line x1="${n2(x1)}" y1="${n2(y1)}" x2="${n2(x2)}" y2="${n2(y2)}" stroke="#5b6770" stroke-width="${(0.9 * sc).toFixed(3)}"/>`)
    parts.push(`<text x="${n2(xs[i] + best.x * reach)}" y="${n2(ys[i] + best.y * reach + 3.6 * sc)}" stroke="#ffffff" stroke-width="${(3 * sc).toFixed(3)}" stroke-linejoin="round" paint-order="stroke">${i + 1}</text>`)
  }
  parts.push('</g>')
  return parts.join('')
}

/** The colour bar at the foot of the drawing, labelled with its two ends (probability 0 and 1; positional entropy 0 and its largest value, the well defined end on the same colour). */
function colourBar(mode: ColourMode, a: RnaFoldingAnalysis): string {
  const bw = 160
  const bx = (FRAME_W - bw) / 2
  const by = FRAME_H - BAR_H + 12
  const order = mode === 'entropy' ? [...PALETTE].reverse() : PALETTE
  const parts = [`<g font-size="12" fill="#444">`]
  order.forEach((c, k) => parts.push(`<rect x="${n2(bx + (k * bw) / PALETTE.length)}" y="${by}" width="${n2(bw / PALETTE.length + 0.3)}" height="12" fill="${c}"/>`))
  parts.push(`<text x="${bx - 6}" y="${by + 10}" text-anchor="end">0</text><text x="${bx + bw + 6}" y="${by + 10}">${mode === 'entropy' ? n1(a.entropyScale) : '1'}</text>`)
  parts.push('</g>')
  return parts.join('')
}

// ---------------------------------------------------------------------------------------------------------------------------------------------
// the dot plot
// ---------------------------------------------------------------------------------------------------------------------------------------------

/** Dot plot of the base-pair probabilities: the upper right triangle shows each pair as a square whose area is its probability, the lower left triangle the pairs of the minimum free energy structure as full squares. */
export function dotPlotSvg(a: RnaFoldingAnalysis): FigureSvg {
  const size = 560
  const pad = 22
  const n = a.length
  const cell = (size - 2 * pad) / n
  const out: string[] = [svgOpen(size, size, 'Base-pair probabilities (dot plot)', 'Arial, sans-serif')]
  const fontSize = Math.min(9, cell * 0.95)
  if (fontSize >= 3.2) {
    for (let k = 0; k < n; k++) {
      const c = pad + (k + 0.5) * cell
      out.push(`<text x="${c.toFixed(1)}" y="${pad - 8}" text-anchor="middle" font-size="${n1(fontSize)}" fill="#111">${escapeXml(a.sequence[k])}</text>`)
      out.push(`<text x="${pad - 6}" y="${(c + fontSize / 3).toFixed(1)}" text-anchor="end" font-size="${n1(fontSize)}" fill="#111">${escapeXml(a.sequence[k])}</text>`)
    }
  }
  out.push(`<rect x="${pad}" y="${pad}" width="${size - 2 * pad}" height="${size - 2 * pad}" fill="none" stroke="#111" stroke-opacity="0.45"/>`)
  out.push(`<line x1="${pad}" y1="${pad}" x2="${size - pad}" y2="${size - pad}" stroke="#111" stroke-opacity="0.5"/>`)
  for (let k = 0; k < a.pairs.p.length; k++) {
    const side = Math.sqrt(a.pairs.p[k]) * cell * 0.9
    const cx = pad + (a.pairs.j[k] + 0.5) * cell
    const cy = pad + (a.pairs.i[k] + 0.5) * cell
    out.push(`<rect x="${n2(cx - side / 2)}" y="${n2(cy - side / 2)}" width="${n2(side)}" height="${n2(side)}" fill="#111"/>`)
  }
  for (let i = 0; i < n; i++) {
    const j = a.mfe.partner[i]
    if (j > i) {
      const side = cell * 0.9
      out.push(`<rect x="${n2(pad + (i + 0.5) * cell - side / 2)}" y="${n2(pad + (j + 0.5) * cell - side / 2)}" width="${n2(side)}" height="${n2(side)}" fill="#111"/>`)
    }
  }
  out.push('</svg>')
  return { svg: out.join(''), width: size, height: size }
}

// ---------------------------------------------------------------------------------------------------------------------------------------------
// the mountain plot
// ---------------------------------------------------------------------------------------------------------------------------------------------

/** The three curves of the mountain plot, drawn as on the web server's page (minimum free energy dotted, ensemble solid, centroid dashed, each with its own colour), so no curve is told apart by colour alone. */
export const MOUNTAIN_CURVES = [
  { key: 'mfe', label: 'MFE', colour: '#e00000', dash: '2 3.5' },
  { key: 'ensemble', label: 'Ensemble', colour: '#10a010', dash: '' },
  { key: 'centroid', label: 'Centroid', colour: '#0000ee', dash: '8 4' },
] as const

/** Mountain plot: the number of base pairs that enclose each base, for the minimum free energy structure, the ensemble (expected) and the centroid structure, with the positional entropy in a strip underneath. */
export function mountainPlotSvg(a: RnaFoldingAnalysis): FigureSvg {
  const W = 520
  const H = 492
  const L = 52
  const R = 14
  const T = 12
  const plotH = 320
  const entH = 70
  const entTop = T + plotH + 38
  const n = a.length
  // headroom above the highest peak for the legend
  let peak = 0
  for (const arr of [a.mountainEnsemble, a.mfe.mountain, a.centroid.mountain]) for (const m of arr) if (m > peak) peak = m
  const maxM = Math.max(2, Math.ceil(peak * 1.45))
  const x = (k: number) => L + ((k + 0.5) / n) * (W - L - R)
  const y = (m: number) => T + plotH - (m / maxM) * plotH
  const line = (arr: ArrayLike<number>, c: (typeof MOUNTAIN_CURVES)[number]) =>
    `<polyline fill="none" stroke="${c.colour}" stroke-width="2.4"${c.dash ? ` stroke-dasharray="${c.dash}"` : ''} points="${Array.from(arr, (m, k) => `${x(k).toFixed(1)},${y(m).toFixed(1)}`).join(' ')}"/>`
  const out: string[] = [svgOpen(W, H, 'Mountain plot', 'Arial, sans-serif'), `<g font-size="12" fill="#222">`]
  out.push(`<rect x="${L}" y="${T}" width="${W - L - R}" height="${plotH}" fill="none" stroke="#222" stroke-opacity="0.5"/>`)
  const yStep = niceStep(maxM, 6)
  for (let m = 0; m <= maxM; m += yStep) out.push(`<line x1="${L}" x2="${W - R}" y1="${y(m).toFixed(1)}" y2="${y(m).toFixed(1)}" stroke="#ddd"/><text x="${L - 6}" y="${(y(m) + 4).toFixed(1)}" text-anchor="end">${m}</text>`)
  out.push(line(a.mountainEnsemble, MOUNTAIN_CURVES[1]), line(a.mfe.mountain, MOUNTAIN_CURVES[0]), line(a.centroid.mountain, MOUNTAIN_CURVES[2]))
  out.push(`<text transform="translate(14 ${T + plotH / 2}) rotate(-90)" text-anchor="middle">Enclosing base pairs</text>`)
  const entMax = a.entropyScale
  const ey = (s: number) => entTop + entH - (s / entMax) * entH
  out.push(`<rect x="${L}" y="${entTop}" width="${W - L - R}" height="${entH}" fill="none" stroke="#222" stroke-opacity="0.5"/>`)
  out.push(`<polyline fill="none" stroke="#222" stroke-width="1.5" points="${Array.from(a.entropy, (s, k) => `${x(k).toFixed(1)},${ey(s).toFixed(1)}`).join(' ')}"/>`)
  out.push(`<text transform="translate(14 ${entTop + entH / 2}) rotate(-90)" text-anchor="middle">Entropy (bits)</text>`)
  const xStep = niceStep(n, 8)
  for (let t = xStep; t <= n; t += xStep) out.push(`<line x1="${x(t - 1).toFixed(1)}" x2="${x(t - 1).toFixed(1)}" y1="${entTop + entH}" y2="${entTop + entH + 5}" stroke="#222"/><text x="${x(t - 1).toFixed(1)}" y="${entTop + entH + 17}" text-anchor="middle">${t}</text>`)
  out.push(`<text x="${(L + W - R) / 2}" y="${H - 6}" text-anchor="middle">Position</text>`)
  // the legend: the sample of each curve (its colour AND its pattern) and its name
  out.push(`<rect x="${L + 8}" y="${T + 8}" width="104" height="60" fill="#fff" stroke="#999"/>`)
  MOUNTAIN_CURVES.forEach((c, k) =>
    out.push(`<line x1="${L + 14}" x2="${L + 44}" y1="${T + 22 + k * 17}" y2="${T + 22 + k * 17}" stroke="${c.colour}" stroke-width="2.4"${c.dash ? ` stroke-dasharray="${c.dash}"` : ''}/><text x="${L + 50}" y="${T + 26 + k * 17}">${c.label}</text>`),
  )
  out.push('</g></svg>')
  return { svg: out.join(''), width: W, height: H }
}
