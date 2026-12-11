// An OGDRAW drawing (src/tools/ogdraw, the port of OGDRAW 1.1.1) as ONE PowerPoint slide of editable shapes (24.11.2026: "bearbeitbare
// Formen"): a gene block is a ring segment (a freeform with real arcs, filled in the block's colour), a frame or leader line a stroked path,
// a circle an ellipse, a box a rectangle, every text its own text box in Arial (Helvetica's metric twin) at OGDRAW's size times the slide
// scale. All of it is one group named "OGDRAW map", so it moves and scales as one in PowerPoint and can be ungrouped to edit single parts.
// Written with the Linear map's own PowerPoint writer (linearMapCore.packPptx: the same template and zip), never a second one.
//
// Coordinates: OGDRAW draws in PostScript points, origin bottom left, y up, angles counterclockwise from 3 o'clock. The slide is 13.333 in
// wide (the template's width); the drawing is scaled to that width and the slide made as tall as the drawing needs. Every EMU value is a
// whole number: PowerPoint refuses the whole file as damaged at a fraction in any EMU attribute (linearMapCore.ts, 23.11.2026).
import { arcTurn, type OgdrawDrawing, type OgdrawPrim, type Rgb } from '../ogdraw/ogdrawModel'
import { helveticaWidth } from '../ogdraw/ogdrawSvg'
import { LinearMapCore } from './linearMapCore'

const EMU_PER_PT = 12700
const SLIDE_W_EMU = 12192000
const DEG = Math.PI / 180
/** Arial's ascender and line height in em (hhea 1854 and 1854 + 434 + 67 of 2048 units): where PowerPoint puts the first baseline in a box. */
const ASCENT = 1854 / 2048
const LINE_H = 2355 / 2048
/** A stroked arc at least this wide (points) is a gene block and becomes a filled ring segment; thinner ones stay lines. */
const BLOCK_MIN_WIDTH = 2

/**
 * Every character XML 1.0 does not allow in a document (production [2], Char): the C0 controls but tab, line feed and carriage return,
 * U+FFFE, U+FFFF and a surrogate without its partner. Not even a character reference may name one.
 */
const NOT_XML_CHAR = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g

/**
 * A text as it may stand in the slide XML, in an attribute or as character data: the ONE place where a name or a title enters the slide.
 * A character XML does not allow becomes a space, as the "Boxes to scale" writer does it (linearMapCore.ts); written as it was, it made the
 * slide not well-formed and the .pptx impossible to open, while the window said "Saved" (whole-app review level C, c4-01; a manual line
 * break from a word processor is U+000B in plain text).
 */
export const escapeSlideText = (s: string): string =>
  s.replace(NOT_XML_CHAR, ' ').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const esc = escapeSlideText
const hex = (c: Rgb): string => c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('').toUpperCase()
const int = (v: number): number => Math.round(v)
/** An angle in 60000ths of a degree, as DrawingML wants it; `norm` folds it into [0, 360). */
const ang = (deg: number, norm = false): number => {
  const v = Math.round(deg * 60000)
  return norm ? ((v % 21600000) + 21600000) % 21600000 : v
}

export interface OgdrawSlide {
  slideXml: string
  heightEmu: number
}

/** One entry on a multi-construct OGDRAW PowerPoint slide; each entry becomes its own draggable PowerPoint group. */
export interface OgdrawSlideEntry {
  name: string
  drawing: OgdrawDrawing
}

interface EmittedGroup {
  shapes: string[]
  minX: number
  minY: number
  maxX: number
  maxY: number
}

/** Convert every primitive of `d` into DrawingML shapes at scale `s` (slide points per OGDRAW point), placed at vertical offset `yOffEmu`. */
function emitDrawingShapes(d: OgdrawDrawing, s: number, yOffEmu: number, nextId: () => number): EmittedGroup {
  const E = (pt: number) => pt * s * EMU_PER_PT
  const X = (x: number) => E(x)
  const Y = (y: number) => yOffEmu + E(d.height - y)
  const shapes: string[] = []
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
  const track = (x: number, y: number, w: number, h: number) => {
    if (x < minX) minX = x
    if (y < minY) minY = y
    if (x + w > maxX) maxX = x + w
    if (y + h > maxY) maxY = y + h
  }

  const ln = (c: Rgb, wPt: number) => `<a:ln w="${Math.max(1, int(E(wPt)))}"><a:solidFill><a:srgbClr val="${hex(c)}"/></a:solidFill></a:ln>`
  const fillOf = (c: Rgb) => `<a:solidFill><a:srgbClr val="${hex(c)}"/></a:solidFill>`
  const nameOf = (p: OgdrawPrim) => esc(`${p.role}${p.name ? ` ${p.name}` : ''}`)

  /** A freeform: `pts` (absolute EMU, for the bounding box) and a path body written relative to that box by `body(ox, oy)`. */
  const freeform = (p: OgdrawPrim, pts: [number, number][], body: (ox: number, oy: number) => string, paint: string) => {
    const xs = pts.map((q) => q[0]), ys = pts.map((q) => q[1])
    const ox = Math.min(...xs), oy = Math.min(...ys)
    const ix = int(ox), iy = int(oy)
    const w = Math.max(1, int(Math.max(...xs) - ox)), h = Math.max(1, int(Math.max(...ys) - oy))
    track(ix, iy, w, h)
    shapes.push(
      `<p:sp><p:nvSpPr><p:cNvPr id="${nextId()}" name="${nameOf(p)}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>` +
      `<a:xfrm><a:off x="${ix}" y="${iy}"/><a:ext cx="${w}" cy="${h}"/></a:xfrm>` +
      `<a:custGeom><a:avLst/><a:gdLst/><a:ahLst/><a:cxnLst/><a:rect l="0" t="0" r="r" b="b"/><a:pathLst><a:path w="${w}" h="${h}">` +
      body(ox, oy) + `</a:path></a:pathLst></a:custGeom>${paint}</p:spPr></p:sp>`,
    )
  }
  const arcPts = (cx: number, cy: number, r: number, a0: number, a1: number): [number, number][] => {
    const out: [number, number][] = []
    const steps = Math.max(2, Math.ceil((a1 - a0) / 2))
    for (let i = 0; i <= steps; i++) {
      const a = (a0 + ((a1 - a0) * i) / steps) * DEG
      out.push([X(cx + r * Math.cos(a)), Y(cy + r * Math.sin(a))])
    }
    return out
  }
  const at = (cx: number, cy: number, r: number, a: number): [number, number] => [X(cx + r * Math.cos(a * DEG)), Y(cy + r * Math.sin(a * DEG))]
  const arcTo = (r: number, from: number, sweep: number): string => {
    const re = int(E(r))
    const parts = Math.abs(sweep) > 180 ? 2 : 1
    let out = ''
    for (let i = 0; i < parts; i++) {
      const st = from + (sweep / parts) * i
      out += `<a:arcTo wR="${re}" hR="${re}" stAng="${ang(-st, true)}" swAng="${ang(-sweep / parts)}"/>`
    }
    return out
  }
  const pt = (q: [number, number], ox: number, oy: number) => `<a:pt x="${int(q[0] - ox)}" y="${int(q[1] - oy)}"/>`

  const textBox = (p: OgdrawPrim, text: string, ax: number, ay: number, sizePt: number, font: string, rotDeg: number, align: 'left' | 'right' | 'center') => {
    const w = helveticaWidth(text, sizePt) + sizePt * 0.1
    const h = sizePt * LINE_H
    const left = align === 'left' ? 0 : align === 'right' ? -w : -w / 2
    const top = -sizePt * ASCENT
    const lcx = left + w / 2, lcy = top + h / 2
    const t = rotDeg * DEG
    const cx = X(ax) + E(lcx * Math.cos(t) + lcy * Math.sin(t))
    const cy = Y(ay) + E(-lcx * Math.sin(t) + lcy * Math.cos(t))
    const we = Math.max(1, int(E(w))), he = Math.max(1, int(E(h)))
    const ix = int(cx - we / 2), iy = int(cy - he / 2)
    track(ix, iy, we, he)
    const rot = ang(-rotDeg, true)
    const bold = /Bold/.test(font) ? ' b="1"' : ''
    const italic = /Oblique|Italic/.test(font) ? ' i="1"' : ''
    const algn = align === 'left' ? 'l' : align === 'right' ? 'r' : 'ctr'
    shapes.push(
      `<p:sp><p:nvSpPr><p:cNvPr id="${nextId()}" name="${nameOf(p)}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr>` +
      `<a:xfrm${rot ? ` rot="${rot}"` : ''}><a:off x="${ix}" y="${iy}"/><a:ext cx="${we}" cy="${he}"/></a:xfrm>` +
      `<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr>` +
      `<p:txBody><a:bodyPr wrap="none" lIns="0" tIns="0" rIns="0" bIns="0" rtlCol="0" anchor="t"><a:noAutofit/></a:bodyPr><a:lstStyle/>` +
      `<a:p><a:pPr algn="${algn}"/><a:r><a:rPr lang="en-US" sz="${Math.max(100, int(sizePt * s * 100))}"${bold}${italic} noProof="1" dirty="0">` +
      `${fillOf(p.color)}<a:latin typeface="Arial"/><a:cs typeface="Arial"/></a:rPr><a:t>${esc(text)}</a:t></a:r></a:p></p:txBody></p:sp>`,
    )
  }

  for (const p of d.primitives) {
    switch (p.kind) {
      case 'arc': {
        const a1 = arcTurn(p.a0, p.a1)
        const sweep = Math.min(a1 - p.a0, 360)
        if (sweep <= 0) break
        if (!p.fill && p.lineWidth >= BLOCK_MIN_WIDTH) {
          const ro = p.r + p.lineWidth / 2, ri = Math.max(0, p.r - p.lineWidth / 2)
          const pts = [...arcPts(p.cx, p.cy, ro, p.a0, p.a0 + sweep), ...arcPts(p.cx, p.cy, ri, p.a0, p.a0 + sweep)]
          freeform(p, pts, (ox, oy) =>
            `<a:moveTo>${pt(at(p.cx, p.cy, ro, p.a0), ox, oy)}</a:moveTo>` + arcTo(ro, p.a0, sweep) +
            `<a:lnTo>${pt(at(p.cx, p.cy, ri, p.a0 + sweep), ox, oy)}</a:lnTo>` + arcTo(ri, p.a0 + sweep, -sweep) + '<a:close/>',
            fillOf(p.color) + '<a:ln><a:noFill/></a:ln>')
        } else {
          const pts = arcPts(p.cx, p.cy, p.r, p.a0, p.a0 + sweep)
          freeform(p, pts, (ox, oy) =>
            `<a:moveTo>${pt(at(p.cx, p.cy, p.r, p.a0), ox, oy)}</a:moveTo>` + arcTo(p.r, p.a0, sweep) + (p.fill ? '<a:close/>' : ''),
            p.fill ? fillOf(p.color) + '<a:ln><a:noFill/></a:ln>' : '<a:noFill/>' + ln(p.color, p.lineWidth))
        }
        break
      }
      case 'circle': {
        const x = int(X(p.cx - p.r)), y = int(Y(p.cy + p.r)), w = Math.max(1, int(E(2 * p.r)))
        track(x, y, w, w)
        shapes.push(
          `<p:sp><p:nvSpPr><p:cNvPr id="${nextId()}" name="${nameOf(p)}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>` +
          `<a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${w}" cy="${w}"/></a:xfrm><a:prstGeom prst="ellipse"><a:avLst/></a:prstGeom>` +
          (p.fill ? fillOf(p.color) + '<a:ln><a:noFill/></a:ln>' : '<a:noFill/>' + ln(p.color, p.lineWidth)) + `</p:spPr></p:sp>`,
        )
        break
      }
      case 'polyline': {
        if (p.points.length < 2) break
        const pts = p.points.map(([x, y]) => [X(x), Y(y)] as [number, number])
        freeform(p, pts, (ox, oy) =>
          `<a:moveTo>${pt(pts[0], ox, oy)}</a:moveTo>` + pts.slice(1).map((q) => `<a:lnTo>${pt(q, ox, oy)}</a:lnTo>`).join(''),
          '<a:noFill/>' + ln(p.color, p.lineWidth))
        break
      }
      case 'polygon': {
        if (p.points.length < 3) break
        const pts = p.points.map(([x, y]) => [X(x), Y(y)] as [number, number])
        freeform(p, pts, (ox, oy) =>
          `<a:moveTo>${pt(pts[0], ox, oy)}</a:moveTo>` + pts.slice(1).map((q) => `<a:lnTo>${pt(q, ox, oy)}</a:lnTo>`).join('') + '<a:close/>',
          fillOf(p.color) + '<a:ln><a:noFill/></a:ln>')
        break
      }
      case 'box': {
        const x = int(X(Math.min(p.x1, p.x2))), y = int(Y(Math.max(p.y1, p.y2)))
        const w = Math.max(1, int(E(Math.abs(p.x2 - p.x1)))), h = Math.max(1, int(E(Math.abs(p.y2 - p.y1))))
        track(x, y, w, h)
        shapes.push(
          `<p:sp><p:nvSpPr><p:cNvPr id="${nextId()}" name="${nameOf(p)}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>` +
          `<a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${w}" cy="${h}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom>` +
          (p.fill && p.outline ? fillOf(p.color) + ln(p.outline.color, p.outline.width) : p.fill ? fillOf(p.color) + '<a:ln><a:noFill/></a:ln>' : '<a:noFill/>' + ln(p.color, p.lineWidth)) + `</p:spPr></p:sp>`,
        )
        break
      }
      case 'text':
        textBox(p, p.text, p.x, p.y, p.size, p.font, p.rotate, p.align)
        break
      case 'circletext': {
        const inside = p.placement === 'inside'
        const xr = inside ? p.r - p.size / 3 : p.r + p.size / 4
        const half = (str: string) => (helveticaWidth(str, p.size) / 2 / (2 * xr * 3.1415926)) * 360
        let rot = inside ? p.angle - half(p.text) : p.angle + half(p.text)
        for (const ch of p.text) {
          const h = half(ch)
          const phi = inside ? rot + h : rot - h
          textBox(p, ch, p.cx + p.r * Math.cos(phi * DEG), p.cy + p.r * Math.sin(phi * DEG), p.size, p.font, inside ? phi + 90 : phi - 90, 'center')
          rot = inside ? rot + 2 * h : rot - 2 * h
        }
        break
      }
    }
  }

  return { shapes, minX, minY, maxX, maxY }
}

function wrapSlideXml(groupsXml: string): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n` +
    `<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">` +
    `<p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>` +
    groupsXml + `</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`
}

/** The slide XML for a drawing, and how tall the slide must be. */
export function ogdrawSlide(d: OgdrawDrawing): OgdrawSlide {
  const s = (SLIDE_W_EMU / d.width) / EMU_PER_PT // slide points per OGDRAW point
  const heightEmu = int(d.height * s * EMU_PER_PT)
  let id = 3
  const { shapes } = emitDrawingShapes(d, s, 0, () => id++)
  const group =
    `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="2" name="OGDRAW map"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>` +
    `<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${SLIDE_W_EMU}" cy="${heightEmu}"/><a:chOff x="0" y="0"/><a:chExt cx="${SLIDE_W_EMU}" cy="${heightEmu}"/></a:xfrm></p:grpSpPr>` +
    shapes.join('') + `</p:grpSp>`
  return { slideXml: wrapSlideXml(group), heightEmu }
}

/**
 * Multiple OGDRAW drawings stacked vertically on ONE slide at a single physical scale (`fixedScalePageW` OGDRAW pt = 1 slide width).
 * Each entry becomes its own tightly bounded `<p:grpSp>` so constructs and the shared scale bar move independently in PowerPoint.
 */
export function ogdrawSlideMulti(
  entries: readonly OgdrawSlideEntry[],
  opts?: { fixedScalePageW?: number; gapPt?: number },
): OgdrawSlide {
  const refW = opts?.fixedScalePageW ?? Math.max(1, ...entries.map((e) => e.drawing.width))
  const gapPt = opts?.gapPt ?? 0
  const s = (SLIDE_W_EMU / refW) / EMU_PER_PT
  let id = 2
  const groups: string[] = []
  let yOffPt = 0
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i]
    const yOffEmu = yOffPt * s * EMU_PER_PT
    const gid = id++
    const emitted = emitDrawingShapes(entry.drawing, s, yOffEmu, () => id++)
    if (emitted.shapes.length > 0 && Number.isFinite(emitted.minX)) {
      const gx = int(emitted.minX), gy = int(emitted.minY)
      const gw = Math.max(1, int(emitted.maxX - emitted.minX))
      const gh = Math.max(1, int(emitted.maxY - emitted.minY))
      groups.push(
        `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="${gid}" name="${esc(entry.name)}"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>` +
        `<p:grpSpPr><a:xfrm><a:off x="${gx}" y="${gy}"/><a:ext cx="${gw}" cy="${gh}"/><a:chOff x="${gx}" y="${gy}"/><a:chExt cx="${gw}" cy="${gh}"/></a:xfrm></p:grpSpPr>` +
        emitted.shapes.join('') + `</p:grpSp>`,
      )
    }
    yOffPt += entry.drawing.height + (i + 1 < entries.length ? gapPt : 0)
  }
  const heightEmu = Math.max(1, int(yOffPt * s * EMU_PER_PT))
  return { slideXml: wrapSlideXml(groups.join('')), heightEmu }
}

/** Drawings one under the other on one page (OGDRAW's linear map writes its legend as a page of its own; on the slide it goes under the map). */
export function stackDrawings(drawings: OgdrawDrawing[], gapPt = 0): OgdrawDrawing {
  if (drawings.length === 1) return drawings[0]
  const width = Math.max(...drawings.map((x) => x.width))
  const height = drawings.reduce((h, x) => h + x.height, 0) + Math.max(0, drawings.length - 1) * gapPt
  const primitives: OgdrawPrim[] = []
  let above = 0 // height of the drawings already placed above this one
  for (let i = 0; i < drawings.length; i++) {
    const dr = drawings[i]
    const dy = height - above - dr.height // its own y = 0 sits this far above the page's y = 0
    for (const p of dr.primitives) {
      switch (p.kind) {
        case 'arc': case 'circle': case 'circletext': primitives.push({ ...p, cy: p.cy + dy }); break
        case 'polyline': case 'polygon': primitives.push({ ...p, points: p.points.map(([x, y]) => [x, y + dy] as [number, number]) } as OgdrawPrim); break
        case 'box': primitives.push({ ...p, y1: p.y1 + dy, y2: p.y2 + dy }); break
        case 'text': primitives.push({ ...p, y: p.y + dy }); break
      }
    }
    above += dr.height + gapPt
  }
  return { width, height, primitives }
}

/** The whole .pptx: the drawings (map, and for a linear map its legend) on one slide of editable shapes. */
export function ogdrawPptx(drawings: OgdrawDrawing[], ctx: { title: string; fileName: string; notes: string[]; now?: Date }): Uint8Array {
  const slide = ogdrawSlide(stackDrawings(drawings))
  return LinearMapCore.packPptx(slide.slideXml, slide.heightEmu, ctx, ctx.notes) as Uint8Array
}

/** Multi-group OGDRAW .pptx at a fixed physical scale (e.g. scaled single construct or multi-construct comparison slide). */
export function ogdrawPptxMulti(
  entries: readonly OgdrawSlideEntry[],
  ctx: { title: string; fileName: string; notes: string[]; now?: Date },
  opts?: { fixedScalePageW?: number; gapPt?: number },
): Uint8Array {
  const slide = ogdrawSlideMulti(entries, opts)
  return LinearMapCore.packPptx(slide.slideXml, slide.heightEmu, ctx, ctx.notes) as Uint8Array
}
