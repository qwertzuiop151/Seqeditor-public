// Labels along the ring (ogdrawCurvedLabels.ts), the look approved on 2026-10-05 for a five-block vector map; 24.11.2026 of
// the radial labels of the port: they stuck out like antennas. Drawn with the port's own circular map on constructed records.
import { describe, it, expect } from 'vitest'
import { drawCircularMap } from './ogdrawCircular'
import { curveCircularLabels } from './ogdrawCurvedLabels'
import type { OgdrawFeature, OgdrawRecord } from './ogdrawRecord'
import type { OgdrawDrawing, TextPrim } from './ogdrawModel'

const feat = (label: string, start: number, end: number, strand = 1, type = 'misc_feature', index = 0): OgdrawFeature =>
  ({ type, parts: [{ start, end, strand }], split: false, qualifiers: { label: [label] }, index })
const rec = (features: OgdrawFeature[], length = 8299): OgdrawRecord =>
  ({ length, sequence: 'A'.repeat(length), circular: true, definition: '.', organism: null, locusName: 'vector', features })
const labelTexts = (d: OgdrawDrawing) => d.primitives.filter((p): p is TextPrim => p.kind === 'text' && p.role === 'label')

describe('labels along the ring', () => {
  const five = rec([
    feat('Left flanking sequence', 2252, 3051, 1, 'misc_feature', 0),
    feat('Endolysin expression cassette', 3052, 4484, 1, 'misc_feature', 1),
    feat('Selection expression cassette', 4525, 7030, 1, 'misc_feature', 2),
    feat('Right flanking sequence', 7065, 7864, 1, 'misc_feature', 3),
    { type: 'misc_feature', parts: [{ start: 7865, end: 8299, strand: 1 }, { start: 1, end: 2251, strand: 1 }], split: true, qualifiers: { label: ['Bacterial backbone'] }, index: 4 },
  ])
  const before = drawCircularMap(five, { drawAllChosen: true, directionArrows: true, title: 'Chloroplast transformation vector' }).drawing
  const after = curveCircularLabels(before)

  it('every label is written letter by letter, each letter turned along the ring (not one radial string)', () => {
    const letters = labelTexts(after)
    const joined = 'Left flanking sequence Endolysin expression cassette Selection expression cassette Right flanking sequence Bacterial backbone'
    expect(letters.length).toBe(joined.replace(/ /g, '').length)
    expect(letters.every((t) => [...t.text].length === 1)).toBe(true)
    // a letter is turned to the tangent of the ring at its place: rotation = its angle -90 (upper half) or +90 (lower half), mod 360
    const ring = after.primitives.find((p) => p.kind === 'circle' && p.role === 'main-circle')
    if (!ring || ring.kind !== 'circle') throw new Error('no main circle')
    const mod = (v: number) => ((v % 360) + 360) % 360
    for (const t of letters) {
      const a = (Math.atan2(t.y - ring.cy, t.x - ring.cx) * 180) / Math.PI
      const turned = [mod(a - 90), mod(a + 90)].some((v) => Math.abs(v - mod(t.rotate)) < 1e-6 || Math.abs(v - mod(t.rotate)) > 360 - 1e-6)
      expect(turned).toBe(true)
    }
    expect(labelTexts(before).some((t) => t.text.length > 1)).toBe(true)
  })

  it('a join across the origin that is one stretch is ONE block with ONE label (the backbone)', () => {
    const blocks = before.primitives.filter((p) => p.kind === 'arc' && p.role === 'feature' && p.name === 'Bacterial backbone')
    expect(blocks).toHaveLength(1)
    expect(labelTexts(before).filter((t) => t.text === 'Bacterial backbone')).toHaveLength(1)
  })

  it('the labels are larger than OGDRAW\'s 10 pt, the title 36 pt, and a definition of "." draws no lone dot', () => {
    expect(Math.min(...labelTexts(after).map((t) => t.size))).toBeGreaterThanOrEqual(20)
    const titles = after.primitives.filter((p): p is TextPrim => p.kind === 'text' && p.role === 'title')
    expect(titles.map((t) => t.size)).toContain(36)
    expect(titles.map((t) => t.text)).not.toContain('.')
  })

  it('everything stays inside the page', () => {
    for (const p of after.primitives) {
      if (p.kind === 'text') { expect(p.x).toBeGreaterThan(0); expect(p.x).toBeLessThan(after.width); expect(p.y).toBeGreaterThan(0); expect(p.y).toBeLessThan(after.height) }
    }
  })

  it('a short name (up to 6 characters, no space) stands radially as one text; a long one runs along the ring (rule of 24.11.2026)', () => {
    const mixed = rec([feat('bla', 200, 1000, 1, 'CDS', 0), feat('ori', 3000, 3600, 1, 'rep_origin', 1), feat('left flanking sequence', 5000, 5800, 1, 'misc_feature', 2)], 8299)
    const d = curveCircularLabels(drawCircularMap(mixed, { drawAllChosen: true }).drawing)
    const texts = labelTexts(d)
    for (const short of ['bla', 'ori']) {
      const t = texts.find((x) => x.text === short)
      expect(t).toBeDefined()
      // radial: turned along its own radius (rotation = the angle of its place, or that plus 180 on the left half)
      const ring = d.primitives.find((p) => p.kind === 'circle' && p.role === 'main-circle')
      if (!ring || ring.kind !== 'circle' || !t) throw new Error('missing')
      const a = (Math.atan2(t.y - ring.cy, t.x - ring.cx) * 180) / Math.PI
      const diff = (((t.rotate - a) % 180) + 180) % 180
      expect(Math.min(diff, 180 - diff)).toBeLessThan(6)
    }
    expect(texts.some((t) => t.text === 'left flanking sequence')).toBe(false)
    expect(texts.filter((t) => t.text.length === 1).length).toBe('leftflankingsequence'.length)
  })

  it('a dense map (more labels than two arcs hold at the smallest size) keeps OGDRAW\'s own labels', () => {
    const many = rec(Array.from({ length: 160 }, (_, i) => feat(`gene number ${i}`, 1 + i * 50, 40 + i * 50, 1, 'misc_feature', i)), 8299)
    const d = drawCircularMap(many, { drawAllChosen: true }).drawing
    expect(curveCircularLabels(d)).toBe(d)
  })

  it('a clustered genome with many short genes at one spot falls back to OGDRAW radial labels instead of stacking spikes into the centre title (issue #246)', () => {
    // 18 short genes clustered in a narrow 40 kb slice of a 430 kb mitogenome: total circumference need is far under 360°,
    // yet curved placement would have stacked them 5+ levels deep into the centre title.
    const clustered = rec(
      Array.from({ length: 18 }, (_, i) => feat(`nad${i + 1}`, 10000 + i * 1800, 11200 + i * 1800, -1, 'gene', i)),
      430597,
    )
    const d = drawCircularMap(clustered, { drawAllChosen: true }).drawing
    expect(curveCircularLabels(d)).toBe(d)
  })
})
