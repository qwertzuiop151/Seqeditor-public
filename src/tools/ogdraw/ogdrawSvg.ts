// SVG of an OGDRAW drawing (ogdrawModel.ts), for the preview and for comparing with the original's PostScript. One SVG element per
// primitive, in drawing order; PostScript's y axis (up) becomes SVG's (down), PostScript's counterclockwise angles stay counterclockwise
// on screen. Text uses Helvetica with Arial as the stand-in (same widths); circletext places each letter the way PostScript::Simple's
// insidecircletext/outsidecircletext procedures do, with Helvetica's widths.
import { ARIAL_WIDTHS } from '../linearmap/linearMapArialWidths'
import { arcTurn, type OgdrawDrawing, type OgdrawPrim, type Rgb } from './ogdrawModel'

const DEG = Math.PI / 180
const n = (v: number): string => (Math.round(v * 1000) / 1000).toString()
const rgb = (c: Rgb): string => `rgb(${c[0]},${c[1]},${c[2]})`
const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** Width of a string in Helvetica at `size` points (the PostScript `stringwidth` the circletext procedures use). */
export function helveticaWidth(s: string, size: number): number {
  let w = 0
  for (const ch of s) w += ARIAL_WIDTHS[String(ch.charCodeAt(0))] ?? 556
  return (w / 1000) * size
}

function fontAttrs(font: string, size: number): string {
  const bold = /Bold/.test(font) ? ' font-weight="bold"' : ''
  const italic = /Oblique|Italic/.test(font) ? ' font-style="italic"' : ''
  return `font-family="Helvetica, Arial, sans-serif" font-size="${n(size)}"${bold}${italic}`
}

function primToSvg(p: OgdrawPrim, H: number): string {
  const X = (x: number) => n(x)
  const Y = (y: number) => n(H - y)
  const paint = (fill: boolean, lw: number) => (fill ? `fill="${rgb(p.color)}" stroke="none"` : `fill="none" stroke="${rgb(p.color)}" stroke-width="${n(lw)}"`)
  switch (p.kind) {
    case 'arc': {
      const a1 = arcTurn(p.a0, p.a1)
      const sweep = a1 - p.a0
      if (sweep <= 0) return ''
      if (sweep >= 360) return `<circle cx="${X(p.cx)}" cy="${Y(p.cy)}" r="${n(p.r)}" ${paint(p.fill, p.lineWidth)}/>`
      const x0 = p.cx + p.r * Math.cos(p.a0 * DEG), y0 = p.cy + p.r * Math.sin(p.a0 * DEG)
      const x1 = p.cx + p.r * Math.cos(a1 * DEG), y1 = p.cy + p.r * Math.sin(a1 * DEG)
      return `<path d="M${X(x0)} ${Y(y0)}A${n(p.r)} ${n(p.r)} 0 ${sweep > 180 ? 1 : 0} 0 ${X(x1)} ${Y(y1)}" ${paint(p.fill, p.lineWidth)}/>`
    }
    case 'circle':
      return `<circle cx="${X(p.cx)}" cy="${Y(p.cy)}" r="${n(p.r)}" ${paint(p.fill, p.lineWidth)}/>`
    case 'polygon':
      return `<polygon points="${p.points.map(([x, y]) => `${X(x)},${Y(y)}`).join(' ')}" fill="${rgb(p.color)}" stroke="none"/>`
    case 'polyline':
      return `<polyline points="${p.points.map(([x, y]) => `${X(x)},${Y(y)}`).join(' ')}" fill="none" stroke="${rgb(p.color)}" stroke-width="${n(p.lineWidth)}"/>`
    case 'box': {
      const x = Math.min(p.x1, p.x2), y = Math.max(p.y1, p.y2)
      // a filled box with its own outline: one element with fill and stroke
      const look = p.fill && p.outline ? `fill="${rgb(p.color)}" stroke="${rgb(p.outline.color)}" stroke-width="${n(p.outline.width)}"` : paint(p.fill, p.lineWidth)
      return `<rect x="${X(x)}" y="${Y(y)}" width="${n(Math.abs(p.x2 - p.x1))}" height="${n(Math.abs(p.y2 - p.y1))}" ${look}/>`
    }
    case 'text': {
      const anchor = p.align === 'center' ? 'middle' : p.align === 'right' ? 'end' : 'start'
      const rot = p.rotate ? ` transform="rotate(${n(-p.rotate)} ${X(p.x)} ${Y(p.y)})"` : ''
      return `<text x="${X(p.x)}" y="${Y(p.y)}" text-anchor="${anchor}" ${fontAttrs(p.font, p.size)} fill="${rgb(p.color)}"${rot}>${esc(p.text)}</text>`
    }
    case 'circletext': {
      // PostScript::Simple: findhalfangle = stringwidth / 2 / (2 xradius pi) * 360, xradius = radius -size/3 (inside) or +size/4 (outside)
      const inside = p.placement === 'inside'
      const xr = inside ? p.r - p.size / 3 : p.r + p.size / 4
      const half = (s: string) => (helveticaWidth(s, p.size) / 2 / (2 * xr * 3.1415926)) * 360
      let rot = inside ? p.angle - half(p.text) : p.angle + half(p.text)
      const out: string[] = []
      for (const ch of p.text) {
        const h = half(ch)
        const phi = inside ? rot + h : rot - h
        const cx = p.cx + p.r * Math.cos(phi * DEG), cy = p.cy + p.r * Math.sin(phi * DEG)
        const glyphRot = inside ? phi + 90 : phi - 90
        out.push(`<text x="${X(cx)}" y="${Y(cy)}" text-anchor="middle" ${fontAttrs(p.font, p.size)} fill="${rgb(p.color)}" transform="rotate(${n(-glyphRot)} ${X(cx)} ${Y(cy)})">${esc(ch)}</text>`)
        rot = inside ? rot + 2 * h : rot - 2 * h
      }
      return out.join('')
    }
  }
}

/** The drawing as a standalone SVG document (white page, size in points). */
export function ogdrawToSvg(d: OgdrawDrawing): string {
  const body = d.primitives.map((p) => primToSvg(p, d.height)).filter(Boolean).join('\n')
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${n(d.width)}" height="${n(d.height)}" viewBox="0 0 ${n(d.width)} ${n(d.height)}">\n<rect width="100%" height="100%" fill="#fff"/>\n${body}\n</svg>\n`
}
