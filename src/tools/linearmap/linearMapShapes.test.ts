// Changeable shapes on the linear map slide (2026-11-23, "Both"): a shape is chosen per annotation and written as a native
// PowerPoint shape (so "Change Shape" works on it), pointed shapes follow the annotation's direction, and a box whose name sits outside
// is three separate parts (box, line, name) in one group instead of one freeform. By default each type has the shape chosen for it on
// 2026-11-23 (linear-map-shape-assignment.json); primers are left out unless shown.
import { describe, expect, it } from 'vitest'
import { makeLinearMap, mapInputFromSequenceData, visibleFeatures, type MapResult } from './linearMap'

const sd = {
  sequence: 'A'.repeat(1733),
  circular: false,
  features: {
    a: { id: 'a', name: 'left homology flank for integration', type: 'misc_feature', start: 0, end: 799, forward: true },
    c: { id: 'c', name: 'NtPrrnLT7g10-DB', type: 'promoter', start: 800, end: 882, forward: true },
    d: { id: 'd', name: 'Art-175 Artilysin', type: 'CDS', start: 946, end: 1645, forward: true },
    f: { id: 'f', name: 'C9E40_03465', type: 'tRNA', start: 1646, end: 1732, forward: false },
    j: { id: 'j', name: 'joined gene', type: 'CDS', start: 100, end: 700, forward: false, locations: [{ start: 100, end: 300 }, { start: 500, end: 700 }] },
    o: { id: 'o', name: 'ColE1 ori', type: 'rep_origin', start: 1000, end: 1600, forward: true },
    t: { id: 't', name: 'rrnB T1 terminator', type: 'terminator', start: 900, end: 1500, forward: true },
    m: { id: 'm', name: 'some region', type: 'misc_feature', start: 1000, end: 1500, forward: true },
    pcr: { id: 'pcr', name: 'oDC309', type: 'PCR_primer', start: 772, end: 799, forward: true },
  },
  primers: { pb: { id: 'pb', name: 'oJF1514', start: 85, end: 104, forward: true } },
}
const input = mapInputFromSequenceData(sd)
const idx = (id: string) => input.features.find((f) => f.id === id)!.index
const EMU = 914400

function slideOf(res: MapResult): string {
  const all = new TextDecoder().decode(res.bytes) // the zip is stored, not compressed: the slide XML stands in the bytes as text
  return all.slice(all.indexOf('<p:sld '), all.indexOf('</p:sld>') + 8)
}
function make(selected: string[], shapes: Record<string, string>) {
  const shapeOverrides: Record<number, string> = {}
  for (const [id, s] of Object.entries(shapes)) shapeOverrides[idx(id)] = s
  return makeLinearMap(input, { fileName: 'x.gb', title: 'x', selected: selected.map(idx), classOverrides: {}, labelOverrides: {}, shapeOverrides })
}
/** The <p:sp> of the box whose name (cNvPr name) contains `label`. */
function boxXml(xml: string, label: string): string {
  const at = xml.indexOf(`${label}" descr=`)
  expect(at).toBeGreaterThan(0)
  return xml.slice(xml.lastIndexOf('<p:sp>', at), xml.indexOf('</p:sp>', at) + 7)
}

describe('linear map: changeable shapes', () => {
  it('writes every number of the slide as a whole number (PowerPoint refuses a fraction as a damaged file)', () => {
    const shapes = { a: 'roundRect', c: 'chevron', d: 'homePlate', f: 'homePlate', j: 'chevron' }
    for (const sel of [['a', 'c', 'd', 'f'], ['a', 'd', 'j'], ['c', 'f', 'j'], ['o', 't', 'm', 'd'], ['o'], ['t'], ['m', 'j']]) {
      expect(slideOf(make(sel, shapes)).match(/="-?\d+\.\d+"/g)).toBeNull()
      expect(slideOf(make(sel, {})).match(/="-?\d+\.\d+"/g)).toBeNull()
    }
  })

  // REVISED 2026-11-23 (#26): was "every box a plain rectangle when no shape is chosen"; now each type has the shape chosen for it
  it('draws each type in its default shape when no shape is chosen, and never a freeform', () => {
    const want: [string, string, string][] = [
      ['a', 'left homology flank for integration', 'rect'], ['c', 'NtPrrnLT7g10-DB', 'homePlate'], ['d', 'Art-175 Artilysin', 'rightArrow'],
      ['f', 'C9E40_03465', 'rect'], ['o', 'ColE1 ori', 'ellipse'], ['t', 'rrnB T1 terminator', 'octagon'], ['m', 'some region', 'flowChartAlternateProcess'],
    ]
    for (const [id, label, prst] of want) {
      const xml = slideOf(make([id], {}))
      expect(xml).not.toContain('custGeom')
      expect(boxXml(xml, label)).toContain(`<a:prstGeom prst="${prst}">`)
    }
  })

  it('writes the chosen shape as a PowerPoint preset; pointed shapes follow the annotation\'s direction', () => {
    const xml = slideOf(make(['a', 'c', 'd', 'f'], { a: 'roundRect', c: 'chevron', d: 'homePlate', f: 'rightArrow' }))
    expect(boxXml(xml, 'left homology flank for integration')).toContain('prst="roundRect"')
    expect(boxXml(xml, 'NtPrrnLT7g10-DB')).toContain('prst="chevron"')
    const fwd = boxXml(xml, 'Art-175 Artilysin'), rev = boxXml(xml, 'C9E40_03465')
    expect(fwd).toContain('prst="homePlate"')
    expect(fwd).not.toContain('flipH')
    expect(rev).toContain('prst="rightArrow"')
    expect(rev).toContain('<a:xfrm flipH="1">')
    expect(boxXml(slideOf(make(['o', 't'], {})), 'rrnB T1 terminator')).not.toContain('flipH') // an octagon has no direction
  })

  it('gives a joined annotation ONE arrow head, on the piece at its 3\' end', () => {
    for (const head of ['homePlate', 'rightArrow']) {
      const res = make(['j'], { j: head })
      const pieces = res.layout.boxes.filter((b) => b.f.id === 'j').sort((x, y) => x.l - y.l)
      expect(pieces.map((b) => b.shape)).toEqual([head, 'rect']) // reverse strand: the 3' end is the leftmost piece
      expect(pieces[0].flip).toBe(true)
    }
  })

  it('keeps a name inside an arrow out of its head', () => {
    const b = make(['d'], { d: 'homePlate' }).layout.boxes[0]
    expect(b.mode).toBe('in')
    const head = Math.min(b.r - b.l, b.bottom - b.top) / 2
    expect(b.tr).toBeLessThanOrEqual(b.r - head / 2 + 1e-9)
    expect(b.tl).toBeCloseTo(b.l, 9)
  })

  it('puts a name only where the shape has room for text: the shaft of a block arrow, the inside of an oval and an octagon', () => {
    for (const [id, shape] of [['d', 'rightArrow'], ['o', 'ellipse'], ['t', 'octagon']]) {
      const b = make([id], { [id]: shape }).layout.boxes[0]
      const h = b.bottom - b.top
      const want = shape === 'rightArrow' ? h / 2 : shape === 'ellipse' ? h * Math.SQRT1_2 : h - Math.min(b.r - b.l, h) * 0.29289
      expect(b.th).toBeCloseTo(want, 6)
      expect(b.tr - b.tl).toBeLessThan(b.r - b.l)
    }
  })

  it('writes a name outside its box as box, line and name in one group; the line starts on the outline', () => {
    for (const shape of ['homePlate', 'rightArrow']) {
      const res = make(['c'], { c: shape })
      const b = res.layout.boxes[0]
      expect(b.mode).toBe('out') // the promoter is too short for its name
      expect(b.edgeDy).toBeCloseTo(shape === 'rightArrow' ? (b.bottom - b.top) / 4 : 0, 6) // a block arrow's shaft, not the air above it
      const xml = slideOf(res)
      // Whole map is wrapped in an outer group ("Linear map: x"), and the outside-labelled feature has its own inner group "(box, line, name)".
      expect(xml).toContain('name="Linear map: x"')
      const innerNameAt = xml.indexOf('name="NtPrrnLT7g10-DB (box, line, name)"')
      expect(innerNameAt).toBeGreaterThan(0)
      const innerStart = xml.lastIndexOf('<p:grpSp>', innerNameAt)
      const g = xml.slice(innerStart, xml.indexOf('</p:grpSp>', innerStart))
      expect(g).toContain('name="NtPrrnLT7g10-DB (box, line, name)"')
      expect(g.match(/<p:sp>/g)!.length).toBe(2)
      expect(g.match(/<p:cxnSp>/g)!.length).toBe(1)
      const box = boxXml(g, 'NtPrrnLT7g10-DB')
      expect(box).toContain(`prst="${shape}"`)
      expect(box).not.toContain('<p:txBody>') // the name is not in the box ...
      expect(g).toMatch(/<p:cNvSpPr txBox="1"\/>[\s\S]*<a:t>NtPrrnLT7g10-DB<\/a:t>/) // ... but in its own text box

      // the line runs from the outline to the name: its two ends, read back from position, size and flip, are the layout's
      const cx = g.slice(g.indexOf('<p:cxnSp>'))
      const n = (k: string) => Number(cx.match(new RegExp(`${k}="(\\d+)"`))![1])
      const flip = cx.includes('flipH="1"')
      const [x, y, w, h] = [n('x'), n('y'), n('cx'), n('cy')]
      const ends = flip ? [[x + w, y], [x, y + h]] : [[x, y], [x + w, y + h]]
      const want = b.side! < 0 ? [[b.cx, b.top + b.edgeDy], [b.ax!, b.lb!]] : [[b.cx, b.bottom - b.edgeDy], [b.ax!, b.lt!]]
      const near = (p: number[], q: number[]) => Math.abs(p[0] - q[0] * EMU) <= 2 && Math.abs(p[1] - q[1] * EMU) <= 2
      const matched = (near(ends[0], want[0]) && near(ends[1], want[1])) || (near(ends[0], want[1]) && near(ends[1], want[0]))
      expect(matched).toBe(true)
    }
  })

  it('leaves primers out unless they are shown: PCR_primer in the feature bucket and anything in the primer bucket', () => {
    const p = input.features.find((f) => f.id === 'pb')!
    expect([p.type, p.isPrimer]).toEqual(['primer_bind', true])
    expect(input.features.filter((f) => f.isPrimer).map((f) => f.id).sort()).toEqual(['pb', 'pcr'])
    expect(visibleFeatures(input, false).some((f) => f.isPrimer)).toBe(false)
    expect(visibleFeatures(input, false).length).toBe(input.features.length - 2)
    expect(visibleFeatures(input, true).length).toBe(input.features.length)
  })
})
