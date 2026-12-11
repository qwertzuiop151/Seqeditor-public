// The user's sketches of 10.12.2026 for the seam of the ring, at the seams of ONE amplicon: a stripe, a half, a triangle, then "we must tell the END OF THE AMPLICON (yellow) from the OVERHANG (black and white)" and his choice of variant 2
// of three ("but slightly bigger blackline"): a YELLOW BAR across the band at the end of the amplicon that carries the overlap as its 5' tail, against the wall of the clasp on the carrier's side, and in the clasp the overhang as a
// staggered step (blue filling, black line along the far wall on the outer half, across the middle, along the carrier's wall on the inner half). Nothing at a Type IIS seam and nothing where the side is not known.
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import PartsRing, { tailMarkOf } from './PartsRing'
import { partsRingOf } from './partsRingModel'
import type { Junction } from './cloningTypes'

const parts = [
  { id: 'a', name: 'PCR one', bp: 890 },
  { id: 'b', name: 'PCR two', bp: 6693 },
  { id: 'c', name: 'PCR three', bp: 2005 },
]
const overlap = (leftPart: string, rightPart: string, afterPart: number, overlapOn?: 'left' | 'right'): Junction =>
  ({ index: afterPart, leftPart, rightPart, kind: 'overlap', sequence: 'ACGTACGTACGTACGTACGT', stage: 0, start: 0, gc: 10, where: '', afterPart, ...(overlapOn ? { overlapOn } : {}) }) as Junction

/** The three seams: after part 0 (PCR one | PCR two), after part 1 (PCR two | PCR three), after part 2 (PCR three | PCR one, the seam at the top). */
const ringOf = (junctions: (Junction | undefined)[], side: (i: number) => string | undefined = () => undefined) => partsRingOf(parts, (i) => junctions[i], new Set(), () => undefined, () => undefined, side)

describe('the model: which amplicon carries the tail of a seam', () => {
  it('is the side the plan chose at a Gibson seam, and nothing at any other seam', () => {
    const model = ringOf([overlap('PCR one', 'PCR two', 0, 'left'), overlap('PCR two', 'PCR three', 1, 'right'), { ...overlap('PCR three', 'PCR one', 2), kind: 'overhang', sequence: 'GGAG' } as Junction])
    expect(model.seams.map((s) => s.tailOn)).toEqual(['left', 'right', undefined])
  })

  it('is the side the user chose where the plan failed and only the side is fixed, and nothing where it is not known', () => {
    const model = ringOf([undefined, undefined, undefined], (i) => (i === 1 ? 'left' : undefined))
    expect(model.seams.map((s) => [s.kind, s.tailOn])).toEqual([['none', undefined], ['overlap', 'left'], ['none', undefined]])
    expect(ringOf([overlap('PCR one', 'PCR two', 0)]).seams[0].tailOn).toBeUndefined()
  })
})

describe('the marks of a seam', () => {
  // Flush clasp matching the plasmid band width (e.g. 40 px: x = -20 .. +20)
  const clasp = { x: -20, width: 40 }

  it('keeps the yellow boundary bar fixed at y = 0 and protruding past both edges, while the flush overlap box moves to the +y side for left and -y side for right', () => {
    const left = tailMarkOf(clasp, 13, 'left')
    const right = tailMarkOf(clasp, 13, 'right')
    // yellow boundary bar stays identical (fixed at y = 0) when switching overlap side
    expect(left.end).toEqual(right.end)
    expect(left.end.y + left.end.height / 2).toBeCloseTo(0)
    // yellow bar protrudes past both inner and outer edges of the flush clasp
    expect(left.end.x).toBeLessThan(clasp.x)
    expect(left.end.x + left.end.width).toBeGreaterThan(clasp.x + clasp.width)
    expect(left.end.x).toBeCloseTo(-26)
    expect(left.end.width).toBeCloseTo(52)
    // overlap box shifts across the yellow boundary: +y (clockwise into right part) for 'left', -y (counterclockwise into left part) for 'right'
    expect(left.boxOffset).toBeGreaterThan(6.5)
    expect(right.boxOffset).toBeLessThan(-6.5)
    expect(right.boxOffset).toBeCloseTo(-left.boxOffset)
  })

  it('has a step in the clasp: along the far wall on the outer half, across the middle, along the carrier wall on the inner half', () => {
    const m = tailMarkOf(clasp, 13, 'left')
    const pts = m.step.replace(/[ML]/g, '').trim().split(/ +/).map(Number)
    expect(pts).toHaveLength(8)
    const [x1, y1, x2, y2, x3, y3, x4, y4] = pts
    expect(x1).toBeGreaterThan(0) // the outer half (x > 0) first
    expect(y1).toBeGreaterThan(m.boxOffset) // along the far wall of the shifted box
    expect(x2).toBeCloseTo(0)
    expect(y2).toBeCloseTo(y1)
    expect(x3).toBeCloseTo(0)
    expect(y3).toBeLessThan(m.boxOffset) // across the middle to the near (carrier-side) wall of the shifted box
    expect(x4).toBeLessThan(0)
    expect(y4).toBeCloseTo(y3)
    // the line lies strictly inside the shifted clasp box
    expect(y1).toBeLessThan(m.box.y + m.box.height)
    expect(y3).toBeGreaterThan(m.box.y)
  })

  it('are the mirror image for a carrier after the seam (with the yellow bar staying fixed)', () => {
    const l = tailMarkOf(clasp, 13, 'left')
    const r = tailMarkOf(clasp, 13, 'right')
    expect(r.end).toEqual(l.end)
    expect(r.boxOffset).toBeCloseTo(-l.boxOffset)
    const num = (d: string) => d.replace(/[ML]/g, '').trim().split(/ +/).map(Number)
    num(r.step).forEach((v, i) => expect(v).toBeCloseTo(i % 2 ? -num(l.step)[i] : num(l.step)[i]))
  })
})

describe('the ring', () => {
  const draw = (model: ReturnType<typeof ringOf>) =>
    renderToStaticMarkup(createElement(PartsRing, { model, size: 320, selectedKey: null, hoverKey: null, onHover: () => undefined, onSelect: () => undefined, onMoveTo: () => undefined, onMoveBy: () => undefined, onDelete: () => undefined }))
  const marks = (markup: string) => [...markup.matchAll(/<g[^>]*data-junction-ring-tail="(\d+)"[^>]*data-tail-on="(left|right)"[^>]*>(.*?)<\/g>/g)].map((m) => ({ seam: Number(m[1]), tailOn: m[2], inner: m[3] }))

  it('draws the three marks at every seam of a known side, the PCR one flanked by two (his sketch)', () => {
    const markup = draw(ringOf([overlap('PCR one', 'PCR two', 0, 'left'), overlap('PCR two', 'PCR three', 1, 'right'), overlap('PCR three', 'PCR one', 2, 'right')]))
    const found = marks(markup)
    expect(found.map((f) => [f.seam, f.tailOn])).toEqual([[0, 'left'], [1, 'right'], [2, 'right']])
    for (const f of found) {
      expect(f.inner).toContain('data-tail-fill')
      expect(f.inner).toContain('data-tail-step')
      expect(f.inner).toContain('data-tail-end')
      expect(f.inner).toContain('fill="#ffd84a"')
      expect(f.inner).toContain('stroke="#000000"')
    }
    // switching overlap side keeps BOTH the seam orientation transform and yellow bar fixed while moving the overlap clasp's y across y = 0
    const markupLeft = draw(ringOf([overlap('PCR one', 'PCR two', 0, 'left'), overlap('PCR two', 'PCR three', 1, 'right'), overlap('PCR three', 'PCR one', 2, 'right')]))
    const markupRight = draw(ringOf([overlap('PCR one', 'PCR two', 0, 'right'), overlap('PCR two', 'PCR three', 1, 'right'), overlap('PCR three', 'PCR one', 2, 'right')]))
    const claspTransformOf = (m: string, idx: number) => new RegExp(`data-junction-ring-clasp="${idx}"[^>]*transform="([^"]+)"`).exec(m)![1]
    const tailTransformOf = (m: string, idx: number) => new RegExp(`data-junction-ring-tail="${idx}"[^>]*transform="([^"]+)"`).exec(m)![1]
    const claspYOf = (m: string, idx: number) => Number(new RegExp(`data-junction-ring-clasp="${idx}"[^>]*\\sy="(-?[0-9.]+)"`).exec(m)![1])
    const yellowYOf = (m: string, idx: number) => Number(new RegExp(`data-junction-ring-tail="${idx}"[\\s\\S]*?<rect data-tail-end=""[^>]*\\sy="(-?[0-9.]+)"`).exec(m)![1])
    expect(claspTransformOf(markupLeft, 0)).toBe(tailTransformOf(markupLeft, 0))
    expect(claspTransformOf(markupRight, 0)).toBe(tailTransformOf(markupRight, 0))
    expect(claspTransformOf(markupLeft, 0)).toBe(claspTransformOf(markupRight, 0))
    expect(yellowYOf(markupLeft, 0)).toBe(yellowYOf(markupRight, 0))
    expect(claspYOf(markupLeft, 0)).toBeGreaterThan(0)
    expect(claspYOf(markupRight, 0)).toBeLessThan(0)
  })

  it('draws none where the seam is a Type IIS overhang or the side is not known', () => {
    expect(marks(draw(ringOf([{ ...overlap('PCR one', 'PCR two', 0, 'left'), kind: 'overhang', sequence: 'GGAG' } as Junction, undefined, overlap('PCR three', 'PCR one', 2)])))).toEqual([])
  })

  it('says in the title of the seam which amplicon carries the overlap', () => {
    const markup = draw(ringOf([overlap('PCR one', 'PCR two', 0, 'left'), overlap('PCR two', 'PCR three', 1, 'right'), overlap('PCR three', 'PCR one', 2, 'right')]))
    const titles = [...markup.matchAll(/<title>(Overlap of [^<]*)<\/title>/g)].map((m) => m[1].replace(/&#x27;/g, "'"))
    expect(titles).toEqual([
      "Overlap of 20 nt: the primer of PCR 1 carries it as a 5' tail (the yellow bar marks the part boundary, the step box marks the overlap)",
      "Overlap of 20 nt: the primer of PCR 3 carries it as a 5' tail (the yellow bar marks the part boundary, the step box marks the overlap)",
      "Overlap of 20 nt: the primer of PCR 1 carries it as a 5' tail (the yellow bar marks the part boundary, the step box marks the overlap)",
    ])
  })

  it('keeps the outline of the clasp flush with the band width on Gibson seams and wider on Type IIS seams, plus its label', () => {
    const markup = draw(ringOf([overlap('PCR one', 'PCR two', 0, 'left'), overlap('PCR two', 'PCR three', 1, 'right'), { ...overlap('PCR three', 'PCR one', 2), kind: 'overhang', sequence: 'GGAG' } as Junction]))
    const clasps = [...markup.matchAll(/<rect[^>]*data-junction-ring-clasp="(\d+)"[^>]*\swidth="([0-9.]+)"/g)].map((m) => [Number(m[1]), Number(m[2])])
    expect(clasps).toHaveLength(3)
    // size 320 -> band width = rOut - rIn = 32; Gibson clasps flush (32), Type IIS clasp keeps overhang (44)
    expect(clasps[0][1]).toBeCloseTo(32)
    expect(clasps[1][1]).toBeCloseTo(32)
    expect(clasps[2][1]).toBeCloseTo(44)
    expect((markup.match(/data-junction-ring-pill=/g) ?? []).length).toBe(3)
  })
})
