// The drawing model of the OGDRAW port: a list of primitives in OGDRAW's own PostScript coordinate system (points, origin bottom left,
// y up, angles in degrees counterclockwise from 3 o'clock), in the order OGDRAW draws them. OGDRAW 1.1.1 (GeneMap, Lohse & Drechsel,
// MPI-MP; Perl, Artistic licence) draws on a PostScript::Simple canvas; `PsCanvas` below keeps that canvas's state (colour, line width,
// font) and turns each of its drawing calls into one primitive, so the port can follow the Perl line by line.
//
// An arc stays an arc (centre, radius, start and end angle, stroke width), so a PowerPoint writer can turn it into a native freeform;
// PostScript's `arc` always runs counterclockwise from a0 to a1 and adds 360 to a1 until a1 >= a0 (arcTurn below).

export type Rgb = readonly [number, number, number]

/** What a primitive stands for, so a later writer (PowerPoint, the preview) can group or skip parts of the drawing. */
export type OgdrawRole =
  | 'feature' | 'feature-frame' | 'label' | 'label-line' | 'main-circle' | 'strand' | 'title' | 'legend' | 'gc' | 'ir' | 'scale'
  /** A frame around the annotations lying on a larger one (the framed linear map, framedLinearMap.ts; not in OGDRAW). */
  | 'region'
  /** The two grey arrows of OGDRAW 1.2/1.3.1 that give the reading direction of the outside and inside genes (not in 1.1.1). */
  | 'strand-arrow'

interface Common {
  /** RGB 0..255, as OGDRAW sets it (PostScript::Simple writes it as r/255 rounded to 5 decimals). */
  color: Rgb
  role: OgdrawRole
  /** The name of the annotation a feature block, its label or its leader line belongs to. */
  name?: string
}

/** PostScript `x y r a0 a1 arc stroke` (or fill): counterclockwise from a0 to a1 degrees. */
export interface ArcPrim extends Common { kind: 'arc'; cx: number; cy: number; r: number; a0: number; a1: number; lineWidth: number; fill: boolean }
export interface CirclePrim extends Common { kind: 'circle'; cx: number; cy: number; r: number; lineWidth: number; fill: boolean }
/** `line` plus any `linextend` that followed it: one open stroked path. */
export interface PolylinePrim extends Common { kind: 'polyline'; points: [number, number][]; lineWidth: number }
/**
 * PostScript::Simple `box`: the rectangle between two corners. `outline` (not a PostScript::Simple call): a filled box that also carries
 * its own outline, so a writer makes ONE shape with fill and line (the framed linear map) instead of a black box under a smaller coloured one.
 */
export interface BoxPrim extends Common {
  kind: 'box'; x1: number; y1: number; x2: number; y2: number; lineWidth: number; fill: boolean
  outline?: { color: Rgb; width: number }
}
/** A string set at a baseline point, rotated about that point by `rotate` degrees (counterclockwise), aligned to it. */
export interface TextPrim extends Common {
  kind: 'text'; x: number; y: number; text: string; rotate: number; align: 'left' | 'right' | 'center'; font: string; size: number
}
/** PostScript::Simple `circletext`: a string centred on `angle` along a circle, letters upright towards the centre (inside) or away. */
export interface CircleTextPrim extends Common {
  kind: 'circletext'; cx: number; cy: number; r: number; angle: number; text: string; font: string; size: number; placement: 'inside' | 'outside'
}
/** A closed polygon (an arrowhead), filled. Not a PostScript::Simple call of 1.1.1. */
export interface PolygonPrim extends Common { kind: 'polygon'; points: [number, number][]; fill: true }
export type OgdrawPrim = ArcPrim | CirclePrim | PolylinePrim | BoxPrim | TextPrim | CircleTextPrim | PolygonPrim

/** One page as OGDRAW writes it: size in points and the primitives in drawing order. */
export interface OgdrawDrawing {
  width: number
  height: number
  primitives: OgdrawPrim[]
}

/** The end angle PostScript actually draws to: a1 raised by full turns until it is not below a0. */
export function arcTurn(a0: number, a1: number): number {
  let e = a1
  while (e < a0) e += 360
  return e
}

/** Named colours OGDRAW uses with PostScript::Simple's setcolour. */
const NAMED: Record<string, Rgb> = { black: [0, 0, 0], white: [255, 255, 255], red: [255, 0, 0] }

/**
 * The PostScript::Simple canvas OGDRAW draws on, reduced to the calls it makes. Each drawing call becomes one primitive carrying the
 * colour, line width and font that are current at that moment, exactly as PostScript would apply them.
 */
export class PsCanvas {
  readonly primitives: OgdrawPrim[] = []
  private color: Rgb = [0, 0, 0]
  private lineWidth = 1
  private font = 'Helvetica'
  private fontSize = 10
  /** The role the next primitives get (the port sets it before each group of calls). */
  role: OgdrawRole = 'feature'
  name: string | undefined = undefined

  readonly width: number
  readonly height: number
  constructor(width: number, height: number) { this.width = width; this.height = height }

  setcolour(r: number | string, g?: number, b?: number): void {
    this.color = typeof r === 'string' ? NAMED[r.toLowerCase()] : [r, g as number, b as number]
  }
  setlinewidth(w: number): void { this.lineWidth = w }
  setfont(name: string, size: number): void { this.font = name; this.fontSize = size }
  /** The size circletext writes into its call: PostScript::Simple's `lastfontsize`. */
  get lastfontsize(): number { return this.fontSize }

  private common(): Common { return { color: this.color, role: this.role, ...(this.name !== undefined ? { name: this.name } : {}) } }

  arc(cx: number, cy: number, r: number, a0: number, a1: number, filled = false): void {
    this.primitives.push({ kind: 'arc', cx, cy, r, a0, a1, lineWidth: this.lineWidth, fill: filled, ...this.common() })
  }
  circle(cx: number, cy: number, r: number, filled = false): void {
    this.primitives.push({ kind: 'circle', cx, cy, r, lineWidth: this.lineWidth, fill: filled, ...this.common() })
  }
  line(x1: number, y1: number, x2: number, y2: number): void {
    this.primitives.push({ kind: 'polyline', points: [[x1, y1], [x2, y2]], lineWidth: this.lineWidth, ...this.common() })
  }
  /** Continues the path of the last `line` (PostScript::Simple rewrites that line's final `lineto stroke`). */
  linextend(x: number, y: number): void {
    const last = this.primitives[this.primitives.length - 1]
    if (last?.kind === 'polyline') last.points.push([x, y])
  }
  polygon(points: [number, number][]): void {
    this.primitives.push({ kind: 'polygon', points, fill: true, ...this.common() })
  }
  box(x1: number, y1: number, x2: number, y2: number, filled = false): void {
    this.primitives.push({ kind: 'box', x1, y1, x2, y2, lineWidth: this.lineWidth, fill: filled, ...this.common() })
  }
  /** PostScript::Simple `text`: a rotation of 0 is no rotation; align is left unless right or center. */
  text(opts: { align?: string; rotate?: number }, x: number, y: number, text: string): void {
    const align = opts.align === 'right' ? 'right' : opts.align === 'center' || opts.align === 'centre' ? 'center' : 'left'
    this.primitives.push({ kind: 'text', x, y, text, rotate: opts.rotate ?? 0, align, font: this.font, size: this.fontSize, ...this.common() })
  }
  circletext(opts: { align?: string }, cx: number, cy: number, r: number, angle: number, text: string): void {
    this.primitives.push({
      kind: 'circletext', cx, cy, r, angle, text, font: this.font, size: this.lastfontsize,
      placement: opts.align === 'outside' ? 'outside' : 'inside', ...this.common(),
    })
  }
  drawing(): OgdrawDrawing { return { width: this.width, height: this.height, primitives: this.primitives } }
}

/**
 * Perl's `eq` on two numbers compares their string forms, which Perl writes with 15 significant digits (%.15g). OGDRAW compares label
 * angles that way ("don't draw features with same angle twice").
 */
export function perlNumEq(a: number | undefined, b: number | undefined): boolean {
  if (a === undefined || b === undefined) return a === b
  return Number(a.toPrecision(15)) === Number(b.toPrecision(15))
}

/** OGDRAW's "nice decimal separators" (Plastome _create_graph, ToolBox US_format_number): a comma every three digits. */
export function usFormatNumber(n: number | string): string {
  const digits = String(n).split('').reverse()
  const out: string[] = []
  digits.forEach((d, c) => { if (c > 0 && c % 3 === 0) out.push(','); out.push(d) })
  return out.reverse().join('')
}
