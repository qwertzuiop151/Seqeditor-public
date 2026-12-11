// Exact physical cm/kb scaling, whole-map PowerPoint grouping, and multi-construct stacking
// for both OGDRAW linear and Boxes-to-scale PowerPoint slides.
import { describe, expect, it } from 'vitest'
import { drawFramedLinearMap, drawSharedScaleBar, type FramedColours, type FramedFeature } from './framedLinearMap'
import { ogdrawPptxMulti, ogdrawSlideMulti } from './ogdrawSlide'
import { makeLinearMap, makeMultiLinearMapPptx, mapInputFromSequenceData } from './linearMap'
import {
  EMU_PER_CM, OGDRAW_PAGE_W, OGDRAW_PT_PER_CM, chooseScaleBarBp, fitScaleCmPerKb, formatScaleBarLabel, loadStoredScale,
  mapWidthCm, mapWidthEmu, saveStoredScale,
} from './linearMapScale'

const colours: Record<string, FramedColours> = {
  cds: { fill: [0, 114, 178], text: [255, 255, 255] },
  promoter: { fill: [240, 228, 66], text: [26, 26, 26] },
  other: { fill: [217, 217, 217], text: [26, 26, 26] },
}

const feat = (index: number, label: string, start: number, end: number, strand = 1): FramedFeature => ({
  index, label, type: 'CDS', klass: 'cds', strand, parts: [{ start, end, strand }],
})

function extractSlideXml(bytes: Uint8Array): string {
  const all = new TextDecoder().decode(bytes)
  return all.slice(all.indexOf('<p:sld '), all.indexOf('</p:sld>') + 8)
}

function shapeExtCx(xml: string, nameFragment: string): number {
  const at = xml.indexOf(nameFragment)
  expect(at, `missing shape "${nameFragment}"`).toBeGreaterThan(0)
  const spStart = xml.lastIndexOf('<p:sp>', at)
  const spEnd = xml.indexOf('</p:sp>', at)
  const m = xml.slice(spStart, spEnd).match(/<a:ext cx="(\d+)"/)
  expect(m).not.toBeNull()
  return Number(m![1])
}

describe('linear map physical scale (cm/kb), grouping, and multi-construct slides', () => {
  it('places OGDRAW linear boxes at exact physical cm/kb EMUs across multiple constructs on one slide', () => {
    const scaleCmPerKb = 4.0 // 1,000 bp = 4.0 cm = 1,440,000 EMU
    const c1 = drawFramedLinearMap({
      length: 2000,
      title: 'Construct A (2,000 bp)',
      features: [feat(0, 'GeneA', 1, 1000)],
      colours,
      scaleCmPerKb,
      alignTitleLeft: true,
      showLengthLine: false,
    })
    const c2 = drawFramedLinearMap({
      length: 5000,
      title: 'Construct B (5,000 bp)',
      features: [feat(0, 'GeneB', 1, 2500)],
      colours,
      scaleCmPerKb,
      alignTitleLeft: true,
      showLengthLine: false,
    })
    const barBp = chooseScaleBarBp(5000)
    expect(barBp).toBe(1000)
    expect(formatScaleBarLabel(barBp)).toBe('1 kb')
    const bar = drawSharedScaleBar({ barBp, scaleCmPerKb })

    const entries = [
      { name: 'OGDRAW map: Construct A', drawing: c1.drawing },
      { name: 'OGDRAW map: Construct B', drawing: c2.drawing },
      { name: 'Scale bar (1 kb)', drawing: bar },
    ]
    const slide = ogdrawSlideMulti(entries, { fixedScalePageW: OGDRAW_PAGE_W, gapPt: 14 })
    const bytes = ogdrawPptxMulti(entries, { title: 'Multi', fileName: 'multi.gb', notes: ['scale test'] }, { fixedScalePageW: OGDRAW_PAGE_W, gapPt: 14 })
    const xml = extractSlideXml(bytes)

    // No fractional EMU values (PowerPoint rejects fractions as corrupt files).
    expect(xml.match(/="-?\d+\.\d+"/g)).toBeNull()
    expect(slide.heightEmu).toBeGreaterThan(0)

    // Three separate top-level PowerPoint groups: Construct A, Construct B, and Scale bar.
    expect(xml).toContain('name="OGDRAW map: Construct A"')
    expect(xml).toContain('name="OGDRAW map: Construct B"')
    expect(xml).toContain('name="Scale bar (1 kb)"')
    expect((xml.match(/<p:grpSp>/g) ?? []).length).toBe(3)

    // Exact physical widths in PowerPoint EMUs: GeneA (1,000 bp) = 4.0 cm, GeneB (2,500 bp) = 10.0 cm (exact 2.5x ratio).
    const cxA = shapeExtCx(xml, 'name="feature GeneA"')
    const cxB = shapeExtCx(xml, 'name="feature GeneB"')
    expect(Math.abs(cxA - 4.0 * EMU_PER_CM)).toBeLessThanOrEqual(5)
    expect(Math.abs(cxB - 10.0 * EMU_PER_CM)).toBeLessThanOrEqual(5)
    expect(cxB / cxA).toBeCloseTo(2.5, 4)
  })

  it('scales Boxes-to-scale constructs to exact cm/kb, wraps each map in its own group, and stacks multi-construct slides', () => {
    const scaleCmPerKb = 3.5
    const sdA = mapInputFromSequenceData({
      sequence: 'A'.repeat(2000),
      features: [{ id: 'g1', name: 'GeneA', type: 'CDS', start: 0, end: 999, forward: true }],
    })
    const sdB = mapInputFromSequenceData({
      sequence: 'A'.repeat(4000),
      features: [{ id: 'g2', name: 'GeneB', type: 'CDS', start: 0, end: 1999, forward: true }],
    })
    const rA = makeLinearMap(sdA, {
      fileName: 'a.gb', title: 'Construct A', selected: [0], classOverrides: {}, labelOverrides: {},
      scaleCmPerKb, compact: true, showLengthLine: false, alignTitleLeft: true,
    })
    const rB = makeLinearMap(sdB, {
      fileName: 'b.gb', title: 'Construct B', selected: [0], classOverrides: {}, labelOverrides: {},
      scaleCmPerKb, compact: true, showLengthLine: false, alignTitleLeft: true,
    })
    // Single-construct XML is wrapped in one top-level map group and matches exact cm/kb.
    const singleXml = extractSlideXml(rA.bytes)
    expect(singleXml.match(/="-?\d+\.\d+"/g)).toBeNull()
    expect(singleXml).toContain('name="Linear map: Construct A"')
    expect(Math.abs(rA.layout.mapE - mapWidthEmu(2000, scaleCmPerKb))).toBeLessThanOrEqual(2)
    expect(Math.abs(rB.layout.mapE - mapWidthEmu(4000, scaleCmPerKb))).toBeLessThanOrEqual(2)
    expect(rB.layout.mapE / rA.layout.mapE).toBeCloseTo(2.0, 4)

    // Multi-construct slide puts each construct + shared scale bar in its own PowerPoint group.
    const multiBytes = makeMultiLinearMapPptx(
      [
        { layout: rA.layout, fileName: 'a.gb', title: 'Construct A (2,000 bp)', L: 2000 },
        { layout: rB.layout, fileName: 'b.gb', title: 'Construct B (4,000 bp)', L: 4000 },
      ],
      { barEmu: mapWidthEmu(1000, scaleCmPerKb), label: '1 kb' },
      { title: 'Multi Boxes', fileName: 'a.gb' },
      ['scale: 3.5 cm/kb'],
    )
    const multiXml = extractSlideXml(multiBytes)
    expect(multiXml.match(/="-?\d+\.\d+"/g)).toBeNull()
    expect(multiXml).toContain('name="Linear map: Construct A (2,000 bp)"')
    expect(multiXml).toContain('name="Linear map: Construct B (4,000 bp)"')
    expect(multiXml).toContain('name="Scale bar (1 kb)"')
  })

  it('computes fit scale and persists fixed scale across sessions', () => {
    expect(fitScaleCmPerKb(3000, 30)).toBeCloseTo(10, 6)
    expect(mapWidthCm(1500, 4)).toBeCloseTo(6, 6)
    const store = new Map<string, string>()
    const prev = globalThis.localStorage
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => { store.set(k, v) },
        removeItem: (k: string) => { store.delete(k) },
      },
    })
    try {
      expect(loadStoredScale()).toEqual({ mode: 'fit', cmPerKb: null })
      saveStoredScale({ mode: 'fixed', cmPerKb: 4.5 })
      expect(loadStoredScale()).toEqual({ mode: 'fixed', cmPerKb: 4.5 })
    } finally {
      Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: prev })
    }
  })

  it('keeps scaled maps sleek and horizontal rather than square at 1 cm/kb on a 10 kb construct in both engines', () => {
    const scaleCmPerKb = 1.0 // 10,005 bp = 10.0 cm wide
    const og = drawFramedLinearMap({
      length: 10005,
      title: 'pVector10k linear map',
      features: [
        feat(0, 'psaB', 1, 2200, 1),
        feat(1, 'rps14', 2300, 2600, 1),
        feat(2, 'aadA', 5150, 5950, 1),
        feat(3, 'psbC', 7500, 8900, 1),
        feat(4, 'psbD', 8900, 9950, -1),
      ],
      colours,
      scaleCmPerKb,
    })
    const ogHeightCm = og.drawing.height / OGDRAW_PT_PER_CM
    expect(ogHeightCm).toBeLessThan(7.0)
    expect(10.005 / ogHeightCm).toBeGreaterThan(1.4)

    // 3 stacked constructs at 1 cm/kb fit vertically on a standard 16:9 PowerPoint slide (19.05 cm tall).
    const c1 = drawFramedLinearMap({ length: 3400, title: 'Small (3,400 bp)', features: [feat(0, 'GFP', 400, 1800, 1)], colours, scaleCmPerKb, alignTitleLeft: true, showLengthLine: false })
    const c2 = drawFramedLinearMap({ length: 10005, title: 'Mid (10,005 bp)', features: [feat(0, 'psaB', 1, 2200, 1), feat(1, 'psbD', 8900, 9950, -1)], colours, scaleCmPerKb, alignTitleLeft: true, showLengthLine: false })
    const c3 = drawFramedLinearMap({ length: 25000, title: 'Large (25,000 bp)', features: [feat(0, 'psaA', 4500, 9500, 1), feat(1, 'aadA', 15200, 17500, -1)], colours, scaleCmPerKb, alignTitleLeft: true, showLengthLine: false })
    const bar = drawSharedScaleBar({ barBp: chooseScaleBarBp(25000), scaleCmPerKb })
    const multiSlide = ogdrawSlideMulti([
      { name: 'OGDRAW map: Small', drawing: c1.drawing },
      { name: 'OGDRAW map: Mid', drawing: c2.drawing },
      { name: 'OGDRAW map: Large', drawing: c3.drawing },
      { name: 'Scale bar (5 kb)', drawing: bar },
    ], { fixedScalePageW: OGDRAW_PAGE_W, gapPt: 14 })
    expect(multiSlide.heightEmu / EMU_PER_CM).toBeLessThanOrEqual(19.05)

    // Boxes to scale: symmetric sleek vertical layout when scaled (not stretched to a 7.5 in tall slide).
    const sd = mapInputFromSequenceData({
      sequence: 'A'.repeat(10005),
      features: [
        { id: 'f1', name: 'psaB', type: 'CDS', start: 0, end: 2199, forward: true },
        { id: 'f2', name: 'psbD', type: 'CDS', start: 8899, end: 9949, forward: false },
      ],
    })
    const bx = makeLinearMap(sd, { fileName: 'pVector10k.gb', title: 'pVector10k linear map', selected: [0, 1], classOverrides: {}, labelOverrides: {}, scaleCmPerKb })
    expect(bx.layout.slideH * 2.54).toBeLessThan(7.0)
  })
})
