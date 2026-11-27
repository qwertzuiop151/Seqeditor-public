// The slide of a SELECTION states where its boxes lie in the construct (whole-app review 22.11.2026, finding
// tools-misc-electron-main-scripts-17).
//
// For a map of a selection the window hands the generator the selected stretch alone, in the stretch's own coordinates. The slide notes
// and the shape names repeated those numbers ("bases 1..1800", "CDS 201..992") under the heading "coordinates in the .gb", while the
// window's own list shows the positions in the construct. A feature cut by the edge of the selection was listed with its cut length as if
// that were the feature.
//
// Real chain, as the module runs it: mapInputFromSequenceData -> sliceMapInput -> makeLinearMap with the options LinearMapView passes.
import { describe, expect, it } from 'vitest'
import { makeLinearMap, mapInputFromSequenceData, sliceMapInput } from './linearMap'

const construct = mapInputFromSequenceData({
  sequence: 'ACGT'.repeat(2250), // 9000 bp
  circular: true,
  features: {
    a: { id: 'a', name: 'aadA', type: 'CDS', start: 2500, end: 3291, forward: true }, // 2501..3292
    p: { id: 'p', name: 'cutprom', type: 'promoter', start: 4000, end: 4299, forward: true }, // 4001..4300, the selection ends at 4100
    o: { id: 'o', name: 'rep', type: 'rep_origin', start: 8900, end: 99, forward: true }, // over the origin
  },
})
const options = { fileName: 'pTest.gb', title: 'pTest linear map', classOverrides: {}, labelOverrides: {} }
/** The .pptx is a zip without compression: the XML of the slide and of its notes can be read in the bytes. */
const xmlOf = (bytes: Uint8Array) => new TextDecoder().decode(bytes)

describe('linear map of a selection: coordinates of the construct', () => {
  const region = { start: 2301, end: 4100, total: 9000 }
  const input = sliceMapInput(construct, region.start, region.end)
  const res = makeLinearMap(input, { ...options, selected: input.features.map((f) => f.index), constructRange: region })
  const notes = res.log.join('\n')

  it('the notes name the selected stretch by its place in the construct', () => {
    expect(res.log[0]).toMatch(/^Linear map of pTest\.gb, bases 2301\.\.4100 \(1800 bp\)\./)
    expect(notes).not.toContain('bases 1..1800')
  })

  it('every box is listed with its coordinates in the construct, as the window lists it', () => {
    expect(notes).toContain('- aadA: CDS 2501..3292, 792 bp')
    expect(notes).not.toContain('201..992')
  })

  it('a feature cut by the edge of the selection states its own range and the length that is in the selection', () => {
    expect(notes).toContain('- cutprom: promoter 4001..4300, 100 bp in the selection')
    expect(notes).not.toContain('1701..1800')
  })

  it('the shapes of the slide carry the same coordinates in their name and description', () => {
    const xml = xmlOf(res.bytes)
    expect(xml).toContain('name="CDS 2501..3292 aadA"')
    expect(xml).toContain('descr="aadA | pTest.gb | CDS 2501..3292 (792 bp)"')
    expect(xml).toContain('descr="cutprom | pTest.gb | promoter 4001..4300 (100 bp in the selection)"')
    expect(xml).not.toContain('CDS 201..992')
  })

  it('the layout is untouched: the boxes are placed by the coordinates of the stretch', () => {
    const plain = makeLinearMap(input, { ...options, selected: input.features.map((f) => f.index) })
    expect(res.layout.boxes.map((b) => [b.l, b.r])).toEqual(plain.layout.boxes.map((b) => [b.l, b.r]))
    expect(res.L).toBe(1800)
  })

  it('a selection across the origin is named by its two ends', () => {
    const across = { start: 8801, end: 200, total: 9000 }
    const s = sliceMapInput(construct, across.start, across.end)
    const r = makeLinearMap(s, { ...options, selected: s.features.map((f) => f.index), constructRange: across })
    expect(r.log[0]).toMatch(/^Linear map of pTest\.gb, bases 8801\.\.200 \(400 bp\)\./)
    expect(r.log.join('\n')).toMatch(/- rep: rep_origin \d+\.\.\d+, 200 bp$/m) // whole in the selection: no "in the selection"
  })
})

describe('linear map of the whole construct: unchanged', () => {
  it('states the coordinates of the file, which are the coordinates of the map', () => {
    const res = makeLinearMap(construct, { ...options, selected: [0, 1] })
    expect(res.log[0]).toMatch(/^Linear map of pTest\.gb, bases 1\.\.9000 \(9000 bp\)\./)
    expect(res.log.join('\n')).toContain('- aadA: CDS 2501..3292, 792 bp')
    expect(res.log.join('\n')).toContain('- cutprom: promoter 4001..4300, 300 bp')
    expect(xmlOf(res.bytes)).toContain('name="CDS 2501..3292 aadA"')
  })

  // whole-app review tools-misc-electron-main-scripts-20/21: an annotation across the origin was stated as 1..9000 (the whole molecule)
  it('states an annotation across the origin by its real range, start after end, in notes, shape names and the list position', () => {
    const rep = construct.features.find((f) => f.id === 'o')!
    expect(rep.parts.map((p) => [p.start, p.end])).toEqual([[8901, 9000], [1, 100]])
    expect(rep.source).toEqual({ start: 8901, end: 100, partial: false }) // what the window's list prints and sorts by
    const res = makeLinearMap(construct, { ...options, selected: [rep.index] })
    expect(res.log.join('\n')).toContain('- rep: rep_origin 8901..100, 200 bp, 2 parts')
    expect(xmlOf(res.bytes)).toContain('name="rep_origin 8901..100 rep part 1 of 2"')
    expect(xmlOf(res.bytes)).not.toMatch(/rep_origin 1\.\.9000/)
    // and in a selection that holds it whole, the same range
    const s = sliceMapInput(construct, 8801, 200)
    expect(s.features.find((f) => f.id === 'o')!.source).toEqual({ start: 8901, end: 100, partial: false })
  })
})
