// The linear map in the OGDRAW look with frames (25.11.2026, "1" of three drawn variants): boxes stand on a thick line, forward above
// and reverse below; a larger annotation stays visible as a frame around the smaller ones lying on it (rule C of 2026-11-19, the one
// of the "Boxes to scale" map); every box is exactly as wide as its bases; the scale is one dot-ended length line over the whole map with
// "N bp" under it (not OGDRAW's 100 bp bar); no legend. The ruler of these tests is the drawing's OWN length line, never a constant
// written a second time.
import { describe, expect, it } from 'vitest'
import { drawFramedLinearMap, type FramedColours, type FramedFeature } from './framedLinearMap'
import { ogdrawToSvg, helveticaWidth } from '../ogdraw/ogdrawSvg'
import { ogdrawSlide } from './ogdrawSlide'
import type { BoxPrim, CirclePrim, OgdrawDrawing, OgdrawPrim, PolylinePrim, TextPrim } from '../ogdraw/ogdrawModel'

const colours: Record<string, FramedColours> = {
  flank: { fill: [201, 211, 221], text: [26, 26, 26] },
  cds: { fill: [0, 114, 178], text: [255, 255, 255] },
  promoter: { fill: [240, 228, 66], text: [26, 26, 26] },
  rna_element: { fill: [204, 121, 167], text: [26, 26, 26] },
  other: { fill: [217, 217, 217], text: [26, 26, 26] },
}
let counter = 0
const feat = (label: string, start: number, end: number, o: { klass?: string; strand?: number; type?: string; parts?: { start: number; end: number }[] } = {}): FramedFeature => {
  const strand = o.strand ?? 1
  return {
    index: counter++, label, type: o.type ?? 'CDS', klass: o.klass ?? 'cds', strand,
    parts: (o.parts ?? [{ start, end }]).map((p) => ({ ...p, strand })),
  }
}
// a selection of the test construct (1,733 bp): the flank with three genes inside it, a promoter, the CDS and a tRNA at the end
const L = 1733
const construct = (): FramedFeature[] => [
  feat('psaB', 1, 113), feat('rps14', 236, 538), feat('trnfM', 688, 761, { klass: 'rna_element', type: 'tRNA' }),
  feat('left cp homology flank for integration', 1, 800, { klass: 'flank', type: 'misc_feature' }),
  feat('NtPrrn', 801, 883, { klass: 'promoter', type: 'promoter' }),
  feat('Art-175 Artilysin (first 700 bp of 894 bp)', 947, 1646),
  feat('tRNA-Leu', 1647, 1733, { klass: 'rna_element', type: 'tRNA' }),
]
const draw = (features: FramedFeature[], length = L, title = 'TEST') => drawFramedLinearMap({ length, title, features, colours })

const boxes = (d: OgdrawDrawing, role: string): BoxPrim[] => d.primitives.filter((p): p is BoxPrim => p.kind === 'box' && p.role === role)
const texts = (d: OgdrawDrawing, role = 'label'): TextPrim[] => d.primitives.filter((p): p is TextPrim => p.kind === 'text' && p.role === role)
const lines = (d: OgdrawDrawing, role: string): PolylinePrim[] => d.primitives.filter((p): p is PolylinePrim => p.kind === 'polyline' && p.role === role)
const named = <T extends OgdrawPrim>(prims: T[], name: string): T[] => prims.filter((p) => p.name === name)
/** The ruler: where base b begins on the page, read off the drawing's own length line (it runs from base 1's left edge to the last base's right edge). */
function ruler(d: OgdrawDrawing, length: number): (base: number) => number {
  const [a, b] = lines(d, 'scale')[0].points
  return (base) => a[0] + ((base - 1) / length) * (b[0] - a[0])
}
interface Rect { x0: number; x1: number; y0: number; y1: number }
const rectOf = (b: BoxPrim): Rect => ({ x0: Math.min(b.x1, b.x2), x1: Math.max(b.x1, b.x2), y0: Math.min(b.y1, b.y2), y1: Math.max(b.y1, b.y2) })
const textRect = (t: TextPrim): Rect => {
  const w = helveticaWidth(t.text, t.size)
  const x0 = t.align === 'center' ? t.x - w / 2 : t.align === 'right' ? t.x - w : t.x
  return { x0, x1: x0 + w, y0: t.y - 0.2 * t.size, y1: t.y + 0.8 * t.size } // PostScript y runs up: the descent is below the baseline
}
const hit = (a: Rect, b: Rect) => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0
const inside = (a: Rect, b: Rect) => a.x0 >= b.x0 - 1e-6 && a.x1 <= b.x1 + 1e-6 && a.y0 >= b.y0 - 1e-6 && a.y1 <= b.y1 + 1e-6

describe('framed linear map: scale and boxes', () => {
  const { drawing: d } = draw(construct())
  const X = ruler(d, L)

  it('every box is exactly as wide as its bases', () => {
    const want: [string, number, number][] = [['psaB', 1, 113], ['rps14', 236, 538], ['trnfM', 688, 761], ['NtPrrn', 801, 883], ['Art-175 Artilysin (first 700 bp of 894 bp)', 947, 1646], ['tRNA-Leu', 1647, 1733]]
    for (const [name, s, e] of want) {
      const b = rectOf(named(boxes(d, 'feature'), name)[0])
      expect(b.x0).toBeCloseTo(X(s), 6)
      expect(b.x1).toBeCloseTo(X(e + 1), 6)
    }
    const flank = rectOf(named(boxes(d, 'region'), 'left cp homology flank for integration')[0])
    expect(flank.x0).toBeCloseTo(X(1), 6)
    expect(flank.x1).toBeCloseTo(X(801), 6)
  })
  it('a one-base annotation is one base wide, never widened to be seen', () => {
    const one = draw([feat('SNP', 500, 500)]).drawing
    const b = rectOf(boxes(one, 'feature')[0])
    const Xo = ruler(one, L)
    expect(b.x1 - b.x0).toBeCloseTo(Xo(501) - Xo(500), 6)
    expect(b.x1 - b.x0).toBeLessThan(1)
  })
  it('the scale is ONE dot-ended length line over the whole map with "N bp" under it', () => {
    const scale = lines(d, 'scale')
    expect(scale).toHaveLength(1)
    const [a, b] = scale[0].points
    expect(a[1]).toBeCloseTo(b[1], 9)
    const dots = d.primitives.filter((p): p is CirclePrim => p.kind === 'circle' && p.role === 'scale')
    expect(dots.map((c) => c.cx).sort((x, y) => x - y)).toEqual([a[0], b[0]].sort((x, y) => x - y))
    expect(dots.every((c) => c.fill && Math.abs(c.cy - a[1]) < 1e-9)).toBe(true)
    const label = texts(d, 'scale')
    expect(label.map((t) => t.text)).toEqual(['1,733 bp'])
    expect(label[0].y).toBeLessThan(a[1]) // under the line (PostScript y runs up)
    expect(Math.abs(label[0].x - (a[0] + b[0]) / 2)).toBeLessThan(1e-6)
  })
  it('no legend and no 100 bp bar', () => {
    expect(d.primitives.some((p) => p.role === 'legend')).toBe(false)
    expect(d.primitives.some((p) => p.kind === 'text' && /\b100\s?bp\b|\b1\s?kb\b/i.test(p.text))).toBe(false)
  })
  it('boxes are much taller than the 25 pt of OGDRAW 1.1.1', () => {
    for (const b of boxes(d, 'feature')) expect(Math.abs(b.y2 - b.y1)).toBeGreaterThanOrEqual(40)
  })
  it('the title stands over the map; none when it is empty', () => {
    expect(texts(d, 'title').map((t) => t.text)).toEqual(['TEST'])
    // above every box and every name (PostScript y runs up)
    const highest = Math.max(...[...boxes(d, 'feature'), ...boxes(d, 'region')].map((b) => Math.max(b.y1, b.y2)), ...texts(d).map((t) => textRect(t).y1))
    expect(texts(d, 'title')[0].y).toBeGreaterThan(highest)
    expect(texts(draw(construct(), L, '').drawing, 'title')).toHaveLength(0)
  })
})

describe('framed linear map: what lies on what', () => {
  const { drawing: d } = draw(construct())
  const frame = rectOf(boxes(d, 'region')[0])

  it('the flank stays visible as a frame around the genes on it, and is the only frame', () => {
    expect(boxes(d, 'region').map((b) => b.name)).toEqual(['left cp homology flank for integration'])
    for (const n of ['psaB', 'rps14', 'trnfM']) {
      const g = rectOf(named(boxes(d, 'feature'), n)[0])
      expect(inside(g, { ...frame, y0: frame.y0 - 1e9, y1: frame.y1 + 1e9 })).toBe(true) // within its stretch
      expect(g.y1 - g.y0).toBeLessThan(frame.y1 - frame.y0) // shorter than the frame
      expect(g.y1).toBeLessThan(frame.y1 + 1e-9) // under the frame's top edge (PostScript y up)
    }
  })
  it('the frame is drawn first, the smaller ones lie on it', () => {
    const at = (p: OgdrawPrim | undefined) => d.primitives.indexOf(p as OgdrawPrim)
    const f = at(boxes(d, 'region')[0])
    for (const n of ['psaB', 'rps14', 'trnfM']) expect(at(named(boxes(d, 'feature'), n)[0])).toBeGreaterThan(f)
  })
  it('the frame is a light version of the Colour column\'s colour with an outline in its colour', () => {
    const b = boxes(d, 'region')[0]
    const lum = (c: readonly number[]) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
    expect(b.fill).toBe(true)
    expect(lum(b.color)).toBeGreaterThanOrEqual(lum(colours.flank.fill) - 1e-9) // never darker than the class colour
    expect(b.outline).toBeDefined()
    expect(b.outline!.width).toBeGreaterThanOrEqual(2)
    expect(lum(b.outline!.color)).toBeLessThan(lum(b.color)) // the outline reads against the fill
  })
  it('annotations lying on nothing stand side by side on one level, all of one height', () => {
    const level = ['psaB', 'rps14', 'trnfM', 'NtPrrn', 'Art-175 Artilysin (first 700 bp of 894 bp)', 'tRNA-Leu'].map((n) => rectOf(named(boxes(d, 'feature'), n)[0]))
    for (const r of level) {
      expect(r.y0).toBeCloseTo(level[0].y0, 6)
      expect(r.y1).toBeCloseTo(level[0].y1, 6)
    }
  })
  it('a leaf is filled with its class colour, its name in the class\'s text colour', () => {
    const g = named(boxes(d, 'feature'), 'psaB')[0]
    expect(g.color).toEqual(colours.cds.fill)
    expect(g.outline?.color).toEqual([0, 0, 0])
    expect(named(texts(d), 'psaB')[0].color).toEqual(colours.cds.text)
  })
  it('nothing is hidden: two annotations with the same span are both drawn, the later one on the earlier', () => {
    const two = draw([feat('rps14 gene', 236, 538, { type: 'gene' }), feat('rps14', 236, 538)]).drawing
    expect(boxes(two, 'region').map((b) => b.name)).toEqual(['rps14 gene'])
    expect(boxes(two, 'feature').map((b) => b.name)).toEqual(['rps14'])
  })
  it('three levels: a frame on a frame on a gene, each one taller than the one on it', () => {
    const three = draw([feat('outer', 100, 900, { klass: 'flank' }), feat('middle', 200, 700, { klass: 'other' }), feat('inner', 300, 500)]).drawing
    const h = (n: string) => { const b = rectOf(named([...boxes(three, 'region'), ...boxes(three, 'feature')], n)[0]); return b.y1 - b.y0 }
    expect(h('outer')).toBeGreaterThan(h('middle'))
    expect(h('middle')).toBeGreaterThan(h('inner'))
  })
})

describe('framed linear map: names', () => {
  const { drawing: d } = draw(construct())
  it('a name that fits stands inside its box, centred', () => {
    for (const n of ['psaB', 'rps14', 'trnfM', 'Art-175 Artilysin (first 700 bp of 894 bp)']) {
      const t = named(texts(d), n)[0]
      const b = rectOf(named(boxes(d, 'feature'), n)[0])
      expect(inside(textRect(t), b)).toBe(true)
      expect(t.x).toBeCloseTo((b.x0 + b.x1) / 2, 6)
      expect(named(lines(d, 'label-line'), n)).toHaveLength(0)
    }
  })
  it('the name of a frame stands inside the frame, above what lies on it', () => {
    const n = 'left cp homology flank for integration'
    const t = named(texts(d), n)[0]
    expect(inside(textRect(t), rectOf(named(boxes(d, 'region'), n)[0]))).toBe(true)
    for (const g of ['psaB', 'rps14', 'trnfM']) expect(hit(textRect(t), rectOf(named(boxes(d, 'feature'), g)[0]))).toBe(false)
  })
  it('a name that does not fit stands outside, horizontal, on a thin line that starts at its box', () => {
    const t = named(texts(d), 'tRNA-Leu')[0]
    const b = rectOf(named(boxes(d, 'feature'), 'tRNA-Leu')[0])
    expect(t.rotate).toBe(0)
    expect(hit(textRect(t), b)).toBe(false)
    const l = named(lines(d, 'label-line'), 'tRNA-Leu')
    expect(l).toHaveLength(1)
    expect(l[0].lineWidth).toBeLessThanOrEqual(1)
    const [from] = l[0].points
    expect(from[0]).toBeGreaterThanOrEqual(b.x0 - 1e-6)
    expect(from[0]).toBeLessThanOrEqual(b.x1 + 1e-6)
    expect([b.y0, b.y1].some((y) => Math.abs(y - from[1]) < 1e-6)).toBe(true)
  })
  it('an outside name beside a frame slides clear of it', () => {
    // tRNA-Leu's name is wider than its box and its neighbour on the left is a frame (the CDS with two domains on it)
    const withDomains = draw([...construct(), feat('SMAP-29', 947, 1036), feat('KZ144 endolysin (partial)', 1043, 1646)]).drawing
    expect(boxes(withDomains, 'region').map((b) => b.name)).toContain('Art-175 Artilysin (first 700 bp of 894 bp)')
    const t = named(texts(withDomains), 'tRNA-Leu')[0]
    for (const fr of boxes(withDomains, 'region')) expect(hit(textRect(t), rectOf(fr))).toBe(false)
  })
  it('a name that does not fit under a frame goes to the free side of the axis', () => {
    const withDomains = draw([feat('Art-175', 947, 1646), feat('SMAP-29', 947, 1036), feat('KZ144 endolysin (partial)', 1043, 1646)]).drawing
    const t = named(texts(withDomains), 'SMAP-29')[0]
    const axis = lines(withDomains, 'strand')[0].points[0][1]
    const b = rectOf(named(boxes(withDomains, 'feature'), 'SMAP-29')[0])
    expect(b.y0).toBeGreaterThan(axis) // the box stands above the axis (PostScript y up)
    expect(t.y).toBeLessThan(axis) // its name below
  })
})

describe('framed linear map: both strands, joins', () => {
  it('a reverse annotation hangs under the axis, a forward one stands on it', () => {
    const { drawing: d } = draw([feat('fwd', 100, 400), feat('rev', 600, 900, { strand: -1 })])
    const axis = lines(d, 'strand')[0].points[0][1]
    const f = rectOf(boxes(d, 'feature').find((b) => b.name === 'fwd')!), r = rectOf(boxes(d, 'feature').find((b) => b.name === 'rev')!)
    expect(f.y0).toBeGreaterThan(axis - 1e-6)
    expect(r.y1).toBeLessThan(axis + 1e-6)
  })
  it('a frame around genes on both strands spans the axis', () => {
    const { drawing: d } = draw([feat('flank', 1, 800, { klass: 'flank' }), feat('up', 100, 300), feat('down', 400, 700, { strand: -1 })])
    const axis = lines(d, 'strand')[0].points[0][1]
    const fr = rectOf(boxes(d, 'region')[0])
    expect(fr.y0).toBeLessThan(axis)
    expect(fr.y1).toBeGreaterThan(axis)
    for (const n of ['up', 'down']) expect(inside(rectOf(boxes(d, 'feature').find((b) => b.name === n)!), fr)).toBe(true)
  })
  it('a joined annotation is drawn as its parts and named once', () => {
    const { drawing: d } = draw([feat('joined', 0, 0, { parts: [{ start: 100, end: 300 }, { start: 500, end: 700 }] })])
    expect(boxes(d, 'feature')).toHaveLength(2)
    expect(texts(d).filter((t) => t.text === 'joined')).toHaveLength(1)
  })
  it('an annotation across the origin (its two ends) is two boxes at the two ends of the map', () => {
    const { drawing: d } = draw([feat('across', 0, 0, { parts: [{ start: 1650, end: 1733 }, { start: 1, end: 90 }] })])
    const X = ruler(d, L)
    const xs = boxes(d, 'feature').map(rectOf).sort((a, b) => a.x0 - b.x0)
    expect(xs[0].x0).toBeCloseTo(X(1), 6)
    expect(xs[1].x1).toBeCloseTo(X(1734), 6)
  })
})

describe('framed linear map: the PowerPoint and SVG writers carry the outline', () => {
  const { drawing: d } = draw(construct())
  it('SVG: one rect with fill and outline', () => {
    const svg = ogdrawToSvg(d)
    expect(svg).toMatch(/<rect [^>]*fill="rgb\(0,114,178\)"[^>]*stroke="rgb\(0,0,0\)"[^>]*stroke-width="1\.2"/)
  })
  it('PowerPoint: one shape per box with the fill AND the outline', () => {
    const xml = ogdrawSlide(d).slideXml
    const at = xml.indexOf('name="feature psaB"')
    expect(at).toBeGreaterThan(0)
    const sp = xml.slice(at, xml.indexOf('</p:sp>', at))
    expect(sp).toContain('<a:solidFill><a:srgbClr val="0072B2"/></a:solidFill><a:ln w=')
    expect(sp).toContain('<a:srgbClr val="000000"/>')
  })
})

// A seeded random map: a few levels of nesting, both strands, many tiny annotations and long names, in a 1,200 pt page. Whatever the input,
// nothing may cover anything else and every name must be on the page, exactly once.
function rng(seed: number): () => number {
  let s = seed >>> 0
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296 }
}
/** Does the segment a-b touch the rectangle? (slab method, written here a second time on purpose: the test does not borrow the drawer's.) */
function segHitsRect(a: readonly number[], b: readonly number[], r: Rect): boolean {
  let t0 = 0, t1 = 1
  const dx = b[0] - a[0], dy = b[1] - a[1]
  for (const [p, q] of [[-dx, a[0] - r.x0], [dx, r.x1 - a[0]], [-dy, a[1] - r.y0], [dy, r.y1 - a[1]]] as const) {
    if (p === 0) { if (q < 0) return false; continue }
    const t = q / p
    if (p < 0) { if (t > t1) return false; t0 = Math.max(t0, t) } else { if (t < t0) return false; t1 = Math.min(t1, t) }
  }
  return t0 <= t1
}
function segsCross(a: readonly (readonly number[])[], b: readonly (readonly number[])[]): boolean {
  const o = (p: readonly number[], q: readonly number[], r: readonly number[]) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])
  return o(a[0], a[1], b[0]) * o(a[0], a[1], b[1]) < 0 && o(b[0], b[1], a[0]) * o(b[0], b[1], a[1]) < 0
}
let nonForced = 0
describe('framed linear map: random dense maps', () => {
  const NAMES = ['a', 'tiny', 'lacZ alpha', 'T2A', 'linker', 'N-terminal autocleavage accelerating', 'rbcL', 'psbA promoter', 'terminator', 'His6', 'oriV', 'KanR', 'left flank', 'a long annotation name that fits nowhere']
  for (let seed = 1; seed <= 60; seed++) {
    it(`seed ${seed}`, () => {
      const r = rng(seed * 7919)
      const length = 300 + Math.floor(r() * 9000)
      const n = 2 + Math.floor(r() * 22)
      const features: FramedFeature[] = []
      for (let i = 0; i < n; i++) {
        const span = r() < 0.3 ? 1 + Math.floor(r() * 40) : r() < 0.7 ? 40 + Math.floor(r() * 600) : 600 + Math.floor(r() * length * 0.6)
        const start = 1 + Math.floor(r() * Math.max(1, length - span))
        features.push(feat(`${NAMES[Math.floor(r() * NAMES.length)]} ${i}`, start, Math.min(length, start + span - 1), { strand: r() < 0.3 ? -1 : 1, klass: r() < 0.15 ? 'flank' : 'cds' }))
      }
      const { drawing: d, forced } = draw(features, length, 'random')
      if (!forced) nonForced++
      const feats = boxes(d, 'feature').map((b) => ({ name: b.name, r: rectOf(b) }))
      const frames = boxes(d, 'region').map(rectOf)
      // every annotation is drawn and named exactly once
      for (const f of features) {
        expect(named([...boxes(d, 'feature'), ...boxes(d, 'region')], f.label).length).toBeGreaterThanOrEqual(1)
        expect(texts(d).filter((t) => t.name === f.label)).toHaveLength(1)
      }
      const ts = texts(d)
      // every name is on the page
      for (const t of ts) { const q = textRect(t); expect(q.x0).toBeGreaterThanOrEqual(-1e-6); expect(q.x1).toBeLessThanOrEqual(d.width + 1e-6) }
      // names do not touch each other
      for (let i = 0; i < ts.length; i++) for (let j = i + 1; j < ts.length; j++) expect(hit(textRect(ts[i]), textRect(ts[j]))).toBe(false)
      // a name touches no box except the one it stands in; outside names touch no frame and no box at all
      for (const t of ts) {
        const q = textRect(t)
        const own = [...boxes(d, 'feature'), ...boxes(d, 'region')].filter((b) => b.name === t.name).map(rectOf)
        const stands = own.some((o) => inside(q, o))
        if (stands) {
          for (const o of feats) if (o.name !== t.name) expect(hit(q, o.r)).toBe(false)
        } else {
          for (const o of [...feats.map((x) => x.r), ...frames]) expect(hit(q, o)).toBe(false)
        }
      }
      // unless a name had to be set wherever it fit: no thin line runs through another name, and no two lines cross
      if (!forced) {
        const ls = lines(d, 'label-line')
        for (const l of ls) for (const t of ts) if (t.name !== l.name) expect(segHitsRect(l.points[0], l.points[1], textRect(t))).toBe(false)
        for (let i = 0; i < ls.length; i++) for (let j = i + 1; j < ls.length; j++) expect(segsCross(ls[i].points, ls[j].points)).toBe(false)
      }
      // the page holds the whole drawing
      for (const p of d.primitives) if (p.kind === 'box') { expect(Math.min(p.y1, p.y2)).toBeGreaterThanOrEqual(-1e-6); expect(Math.max(p.y1, p.y2)).toBeLessThanOrEqual(d.height + 1e-6) }
      // every box still as wide as its bases
      const X = ruler(d, length)
      for (const f of features) {
        const parts = f.parts
        const bs = named(boxes(d, 'feature'), f.label).map(rectOf)
        const fs = named(boxes(d, 'region'), f.label).map(rectOf)
        const all = [...bs, ...fs].sort((a, b) => a.x0 - b.x0)
        expect(all).toHaveLength(parts.length)
        all.forEach((b, i) => { expect(b.x0).toBeCloseTo(X(parts[i].start), 6); expect(b.x1).toBeCloseTo(X(parts[i].end + 1), 6) })
      }
    })
  }
  it('the line checks were really exercised: most random maps need no fallback', () => {
    expect(nonForced).toBeGreaterThanOrEqual(40)
  })
})
