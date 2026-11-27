// Every label of an OGDRAW linear map horizontal and inside the page (24.11.2026: "why is it in 90°? no reason for this in linear
// maps"): OGDRAW 1.1.1 turns a label that does not fit over its block by 90 degrees and lets one run past the page's edge.
import { describe, it, expect } from 'vitest'
import { drawLinearMap } from './ogdrawLinear'
import { straightenLinearLabels } from './ogdrawLinearLabels'
import type { OgdrawFeature, OgdrawRecord } from './ogdrawRecord'
import type { TextPrim } from './ogdrawModel'
import { helveticaWidth } from './ogdrawSvg'

const feat = (label: string, start: number, end: number, index: number): OgdrawFeature =>
  ({ type: 'CDS', parts: [{ start, end, strand: 1 }], split: false, qualifiers: { label: [label] }, index })
// a selection of pDC134 (1,265 bp): a long name on a block at the very start, three tiny blocks with a long and two short names side by side
const rec: OgdrawRecord = {
  length: 1265, sequence: 'A'.repeat(1265), circular: false, definition: '', organism: null, locusName: 'pDC134',
  features: [
    feat('left flanking sequence, comes here', 1, 11, 0),
    feat('Ssp DnaE mini-intein variant engineered', 34, 510, 1),
    feat('N-terminal autocleavage accelerating', 514, 519, 2),
    feat('linker', 520, 540, 3),
    feat('T2A', 541, 597, 4),
    feat('NpmA from E. coli codon optimized for', 598, 1265, 5),
  ],
}
const labels = (prims: { kind: string; role: string }[]) => prims.filter((p): p is TextPrim => p.kind === 'text' && p.role === 'label')

describe('linear map labels', () => {
  const raw = drawLinearMap(rec, { drawAllChosen: true, title: 'pDC134' }).drawing
  const done = straightenLinearLabels(raw)

  it('the case is real: OGDRAW 1.1.1 turns labels here', () => {
    expect(labels(raw.primitives).some((t) => t.rotate !== 0)).toBe(true)
  })
  it('afterwards no label is turned, every one is there once, and all lie inside the page', () => {
    const ts = labels(done.primitives)
    expect(ts.every((t) => t.rotate === 0)).toBe(true)
    expect(ts.map((t) => t.text).sort()).toEqual(rec.features.map((f) => f.qualifiers.label[0]).sort())
    for (const t of ts) {
      const w = helveticaWidth(t.text, t.size)
      expect(t.x - w / 2).toBeGreaterThanOrEqual(0)
      expect(t.x + w / 2).toBeLessThanOrEqual(done.width + 1)
    }
  })
  it('no two labels overlap', () => {
    const ts = labels(done.primitives)
    for (let i = 0; i < ts.length; i++) for (let j = i + 1; j < ts.length; j++) {
      const a = ts[i], b = ts[j]
      if (Math.abs(a.y - b.y) > 1) continue
      const wa = helveticaWidth(a.text, a.size), wb = helveticaWidth(b.text, b.size)
      expect(Math.abs(a.x - b.x) >= (wa + wb) / 2).toBe(true)
    }
  })
})
