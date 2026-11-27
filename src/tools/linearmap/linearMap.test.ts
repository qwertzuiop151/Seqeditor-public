// The Linear map module's engine: the open window's annotations reach the slide generator unchanged (coordinates, both buckets, origin,
// joins), the default choice leaves out what lies inside a flank, and a smaller chosen feature lies on top of a bigger one, drawn shorter.
import { describe, expect, it } from 'vitest'
import { defaultSelection, makeLinearMap, mapInputFromSequenceData, sliceMapInput } from './linearMap'

const seq = 'A'.repeat(1733)
const sd = {
  sequence: seq,
  circular: false,
  features: {
    a: { id: 'a', name: 'left homology flank for integration', type: 'misc_feature', start: 0, end: 799, forward: true },
    b: { id: 'b', name: 'rps14', type: 'CDS', start: 235, end: 537, forward: true },
    c: { id: 'c', name: 'NtPrrnLT7g10-DB', type: 'promoter', start: 800, end: 882, forward: true },
    d: { id: 'd', name: 'Art-175 Artilysin', type: 'CDS', start: 946, end: 1645, forward: true },
    e: { id: 'e', name: 'SMAP-29', type: 'misc_feature', start: 946, end: 1035, forward: true },
    f: { id: 'f', name: 'C9E40_03465', type: 'tRNA', start: 1646, end: 1732, forward: false },
  },
  primers: { p: { id: 'p', name: 'oJF1514', type: 'primer_bind', start: 85, end: 104, forward: true } },
}

describe('linear map: annotations of the open window to the generator', () => {
  it('reads both buckets with 1-based inclusive coordinates and the strand', () => {
    const input = mapInputFromSequenceData(sd)
    expect(input.length).toBe(1733)
    expect(input.features.map((f) => f.id)).toEqual(['a', 'b', 'c', 'd', 'e', 'f', 'p'])
    const t = input.features.find((f) => f.id === 'f')!
    expect([t.start, t.end, t.length, t.strand]).toEqual([1647, 1733, 87, -1])
    expect(input.features.find((f) => f.id === 'p')!.parts).toEqual([{ start: 86, end: 105, strand: 1 }])
  })

  it('splits a range over the origin into two parts and keeps the parts of a joined feature', () => {
    const input = mapInputFromSequenceData({
      sequence: 'C'.repeat(100), circular: true,
      features: [
        { id: 'o', name: 'ori-spanning', type: 'CDS', start: 90, end: 9 },
        { id: 'j', name: 'joined', type: 'CDS', start: 20, end: 60, locations: [{ start: 20, end: 30 }, { start: 50, end: 60 }] },
      ],
    })
    expect(input.features[0].parts).toEqual([{ start: 91, end: 100, strand: 1 }, { start: 1, end: 10, strand: 1 }])
    expect(input.features[0].length).toBe(20)
    expect(input.features[1].parts.map((p) => [p.start, p.end])).toEqual([[21, 31], [51, 61]])
    expect(input.features[1].length).toBe(22)
  })

  it('chooses by default the usual elements but nothing inside a flank', () => {
    const input = mapInputFromSequenceData(sd)
    const names = defaultSelection(input).map((i) => input.features[i].label)
    expect(names.sort()).toEqual(['Art-175 Artilysin', 'C9E40_03465', 'NtPrrnLT7g10-DB', 'left homology flank for integration'])
  })
})

describe('linear map: only the selection', () => {
  const full = mapInputFromSequenceData({
    sequence: 'ACGT'.repeat(25), circular: true,
    features: [
      { id: 'in', name: 'inside', type: 'CDS', start: 29, end: 38 },
      { id: 'edge', name: 'over the edge', type: 'CDS', start: 15, end: 24 },
      { id: 'out', name: 'outside', type: 'CDS', start: 60, end: 70 },
      { id: 'ori', name: 'over the origin', type: 'CDS', start: 95, end: 4 },
    ],
  })

  it('keeps the selected bases and the annotations in them, cut at the edges, in the slice coordinates', () => {
    const s = sliceMapInput(full, 21, 50)
    expect(s.length).toBe(30)
    expect(s.sequence).toBe(full.sequence.slice(20, 50))
    const by = (id: string) => s.features.find((f) => f.id === id)
    expect(by('out')).toBeUndefined()
    expect(by('ori')).toBeUndefined()
    expect([by('in')!.start, by('in')!.end, by('in')!.source!.partial]).toEqual([10, 19, false])
    expect([by('in')!.source!.start, by('in')!.source!.end]).toEqual([30, 39])
    expect([by('edge')!.start, by('edge')!.end, by('edge')!.length, by('edge')!.source!.partial]).toEqual([1, 5, 5, true])
    expect(s.features.map((f) => f.index)).toEqual([0, 1])
  })

  it('takes a selection across the origin as one stretch', () => {
    const s = sliceMapInput(full, 91, 10)
    expect(s.length).toBe(20)
    expect(s.sequence).toBe(full.sequence.slice(90) + full.sequence.slice(0, 10))
    const ori = s.features.find((f) => f.id === 'ori')!
    expect(ori.parts).toEqual([{ start: 6, end: 15, strand: 1 }]) // bases 96..100 and 1..5 of the construct, one piece in the slice
    expect(ori.source!.partial).toBe(false)
    expect(s.features.find((f) => f.id === 'in')).toBeUndefined()
  })
})

describe('linear map: the slide', () => {
  const input = mapInputFromSequenceData(sd)
  const idx = (id: string) => input.features.find((f) => f.id === id)!.index

  it('writes a PowerPoint file and draws every box to scale', () => {
    const res = makeLinearMap(input, { fileName: 'pDC139.gb', title: 'pDC139 linear map', selected: defaultSelection(input), classOverrides: {}, labelOverrides: {} })
    expect(res.bytes[0]).toBe(0x50) // "PK": a zip, as every .pptx
    expect(res.bytes[1]).toBe(0x4b)
    expect(res.outName).toBe('pDC139_linear-map.pptx')
    const boxes = res.layout.boxes
    const perBp = (b: (typeof boxes)[number]) => (b.r - b.l) / b.f.length
    for (const b of boxes) expect(perBp(b)).toBeCloseTo(perBp(boxes[0]), 3)
  })

  it('puts a smaller chosen feature on top of the bigger one, shorter, and hides nothing', () => {
    const selected = [...defaultSelection(input), idx('b'), idx('e')]
    const res = makeLinearMap(input, { fileName: 'x.gb', title: '', selected, classOverrides: {}, labelOverrides: {} })
    const box = (id: string) => res.layout.boxes.find((b) => b.f.id === id)!
    const h = (id: string) => box(id).bottom - box(id).top
    expect(h('b')).toBeLessThan(h('a'))
    expect(h('e')).toBeLessThan(h('d'))
    expect(res.layout.boxes.indexOf(box('b'))).toBeGreaterThan(res.layout.boxes.indexOf(box('a'))) // drawn after = on top
    expect(res.drawn.every((d) => !d.coveredBy)).toBe(true)
  })

  it('takes a name typed in the window and leaves the window data unchanged', () => {
    const before = JSON.stringify(input)
    const res = makeLinearMap(input, { fileName: 'x.gb', title: '', selected: [idx('f')], classOverrides: {}, labelOverrides: { [idx('f')]: 'tRNA-Leu' } })
    expect(res.layout.boxes[0].f.label).toBe('tRNA-Leu')
    expect(JSON.stringify(input)).toBe(before)
  })
})
