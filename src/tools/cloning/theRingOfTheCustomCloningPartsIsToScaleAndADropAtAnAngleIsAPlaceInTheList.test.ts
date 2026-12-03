// The parts of Custom cloning as a ring to scale (partsRingModel.ts): the angle of a part is its share of the circle in bases with a floor for the very small, the seams carry the junction of the plan, and a drop of a
// part at an angle of the ring is a place in the list. Pure functions of the parts; what the window draws and what a drag and drop does are measured with real mouse events in dev/harness/ui-review-custom-cloning-ring-states.mjs.
import { describe, expect, it } from 'vitest'
import type { Junction } from './cloningTypes'
import { MIN_PART_ARC, TAU, angleFromTop, anglesToScale, dropIndex, dropSeamAngle, movedTo, partsRingOf, spreadLabels, type LabelBox } from './partsRingModel'

const part = (id: string, bp: number, reversed = false) => ({ id, name: `part ${id}`, bp, reversed })
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)

describe('the angle of a part', () => {
  it('is its share of the circle in bases', () => {
    const a = anglesToScale([800, 600, 400, 200])
    expect(sum(a)).toBeCloseTo(TAU, 9)
    expect(a[0] / a[1]).toBeCloseTo(800 / 600, 9)
    expect(a[2] / a[3]).toBeCloseTo(2, 9)
  })

  it('has a floor: a part of 21 bp beside 835 and 641 keeps an angle to point at, and the others give up what it takes in proportion', () => {
    const a = anglesToScale([835, 641, 144, 21])
    expect(a[3]).toBeCloseTo(MIN_PART_ARC, 9)
    expect(a.every((x) => x >= MIN_PART_ARC - 1e-9)).toBe(true)
    expect(sum(a)).toBeCloseTo(TAU, 9)
    expect(a[0] / a[1]).toBeCloseTo(835 / 641, 9) // the parts above the floor stay in proportion to each other
  })

  it('raises the floor again where taking from the others pushes one under it', () => {
    const a = anglesToScale([1000, 10, 10, 10, 200])
    expect(a.every((x) => x >= MIN_PART_ARC - 1e-9)).toBe(true)
    expect(sum(a)).toBeCloseTo(TAU, 9)
  })

  it('gives every part the same angle where the floors alone fill the circle, and none where there is no part', () => {
    const many = anglesToScale(Array.from({ length: 40 }, () => 100))
    expect(many.every((x) => Math.abs(x - TAU / 40) < 1e-9)).toBe(true)
    expect(anglesToScale([])).toEqual([])
    expect(anglesToScale([0, 0])).toEqual([Math.PI, Math.PI])
  })
})

describe('the ring of the parts', () => {
  const junction = (after: number, kind: 'overhang' | 'overlap', sequence: string): Junction => ({ index: after, leftPart: '', rightPart: '', kind, sequence, enzyme: 'BsaI', stage: 1, start: 0, gc: 1, where: '', afterPart: after })
  const js = new Map<number, Junction>([
    [0, junction(0, 'overhang', 'ACAC')],
    [1, junction(1, 'overlap', 'A'.repeat(24))],
    [3, junction(3, 'overhang', 'TAGC')],
  ])
  const model = partsRingOf([part('a', 835), part('b', 641), part('c', 144), part('d', 21, true)], (i) => js.get(i), new Set(['d']), (i) => (i === 3 ? 'GCTT' : undefined))

  it('runs the arcs on from each other round the whole circle in the order of the list, the first from the top', () => {
    expect(model.arcs.map((a) => a.id)).toEqual(['a', 'b', 'c', 'd'])
    expect(model.arcs[0].start).toBe(0)
    for (let i = 1; i < model.arcs.length; i++) expect(model.arcs[i].start).toBeCloseTo(model.arcs[i - 1].end, 9)
    expect(model.arcs[3].end).toBe(TAU)
    expect(model.totalBp).toBe(1641)
    expect(model.arcs[3]).toMatchObject({ reversed: true, carried: true })
  })

  it('puts a seam after every part with what the plan chose there: the overhang, the length of an overlap, or nothing; a chosen overhang says so', () => {
    expect(model.seams.map((s) => [s.afterId, s.kind, s.label, s.chosen])).toEqual([
      ['a', 'overhang', 'ACAC', false],
      ['b', 'overlap', '24 nt', false],
      ['c', 'none', '', false], // the part after it is carried: no junction
      ['d', 'overhang', 'GCTT', true], // the junction the plan made after d is shown as the user fixed it
    ])
    expect(model.seams[3].angle).toBe(TAU)
    expect(model.seams[0].angle).toBeCloseTo(model.arcs[0].end, 9)
  })

  it('keeps the overhang as the label where the user fixed an ENZYME (One pot): the seam is marked chosen, and the label is the enzyme only where the plan made no junction', () => {
    const m = partsRingOf([part('a', 100), part('b', 100), part('c', 100)], (i) => js.get(i), new Set(), () => undefined, (i) => (i === 0 || i === 2 ? 'SapI' : undefined))
    expect(m.seams.map((s) => [s.afterId, s.kind, s.label, s.chosen])).toEqual([
      ['a', 'overhang', 'ACAC', true], // the plan's overhang stays, the seam says that something was fixed there
      ['b', 'overlap', '24 nt', false],
      ['c', 'overhang', 'SapI', true], // the plan made no junction after c: the fixed enzyme is all there is to show
    ])
    const failed = partsRingOf([part('a', 100), part('b', 100)], () => undefined, new Set(), () => undefined, (i) => (i === 1 ? 'BsaI' : undefined))
    expect(failed.seams.map((s) => [s.afterId, s.kind, s.chosen])).toEqual([
      ['a', 'none', false],
      ['b', 'overhang', true],
    ])
  })
})

describe('the angle of a point', () => {
  it('is measured from the top, clockwise', () => {
    expect(angleFromTop(0, -10)).toBeCloseTo(0, 9) // straight up
    expect(angleFromTop(10, 0)).toBeCloseTo(Math.PI / 2, 9) // to the right
    expect(angleFromTop(0, 10)).toBeCloseTo(Math.PI, 9) // down
    expect(angleFromTop(-10, 0)).toBeCloseTo((3 * Math.PI) / 2, 9) // to the left
  })
})

describe('a drop at an angle', () => {
  // four parts of 90 degrees each: a 0-90, b 90-180, c 180-270, d 270-360
  const m = partsRingOf(['a', 'b', 'c', 'd'].map((id) => part(id, 100)), () => undefined, new Set())
  const deg = (d: number) => (d / 360) * TAU

  it('puts the part before the one it is dropped on in its first half and after it in its second half', () => {
    expect(dropIndex(m, 0, deg(200))).toBe(1) // a dropped on the first half of c: before c, c is the second of b, c, d once a is out: place 1
    expect(dropIndex(m, 0, deg(250))).toBe(2) // second half of c: after c
    expect(dropIndex(m, 3, deg(100))).toBe(1) // d dropped on the first half of b: place 1
    expect(dropIndex(m, 3, deg(170))).toBe(2) // second half of b
  })

  it('leaves the part where it is when it is dropped on itself, and puts it first or last at the ends of the circle', () => {
    expect(dropIndex(m, 1, deg(120))).toBe(1)
    expect(dropIndex(m, 2, deg(10))).toBe(0) // first half of a
    expect(dropIndex(m, 0, deg(350))).toBe(3) // second half of d, a out of the list: after d is the end
  })

  it('draws the drop at the seam where the part lands: the start of the part it goes before, the end of the last part at the end of the list', () => {
    expect(dropSeamAngle(m, 0, 1)).toBeCloseTo(deg(270 - 90), 9) // rest = b, c, d: before c, which starts at 180
    expect(dropSeamAngle(m, 0, 3)).toBeCloseTo(TAU, 9)
  })

  it('makes the list that results: the element taken out and put at its place', () => {
    expect(movedTo(['a', 'b', 'c', 'd'], 0, 2)).toEqual(['b', 'c', 'a', 'd'])
    expect(movedTo(['a', 'b', 'c', 'd'], 3, 1)).toEqual(['a', 'd', 'b', 'c'])
    expect(movedTo(['a', 'b'], 1, 1)).toEqual(['a', 'b'])
    expect(movedTo(['a', 'b'], 0, 5)).toEqual(['a', 'b'])
    // the drop and the move agree: dropping a on the second half of c puts it after c
    const to = dropIndex(m, 0, deg(250))
    expect(movedTo(['a', 'b', 'c', 'd'], 0, to)).toEqual(['b', 'c', 'a', 'd'])
  })
})

describe('the labels of the seams, spread along the ring', () => {
  // The condition is written here, from the geometry of boxes on a circle, and not read from the function: two labels clear each other where their centres are further apart than half the sum of their sizes (plus the gap) on at least one axis.
  const RADIUS = 200
  const GAP = 6
  const centre = (a: number): [number, number] => [RADIUS * Math.cos(a), RADIUS * Math.sin(a)]
  const clear = (a: number, b: number, la: LabelBox, lb: LabelBox) => {
    const [x1, y1] = centre(a)
    const [x2, y2] = centre(b)
    return Math.abs(x1 - x2) >= (la.w + lb.w) / 2 + GAP || Math.abs(y1 - y2) >= (la.h + lb.h) / 2 + GAP
  }
  const box = (angle: number): LabelBox => ({ angle, w: 70, h: 30 })
  const top = -Math.PI / 2
  const allClear = (boxes: LabelBox[], out: number[]) => boxes.every((b, i) => boxes.every((c, j) => j <= i || clear(out[i], out[j], b, c)))

  it('leaves labels that fit where their seams are', () => {
    const boxes = [box(0), box(Math.PI / 2), box(Math.PI), box(top)]
    expect(spreadLabels(boxes, RADIUS, GAP)).toEqual(boxes.map((b) => b.angle))
  })

  it('moves two labels of seams that lie close together apart, in the order they had, and about the middle between their seams', () => {
    const boxes = [box(top - 0.065), box(top + 0.065)]
    const out = spreadLabels(boxes, RADIUS, GAP)
    expect(allClear(boxes, out)).toBe(true)
    expect(out[0]).toBeLessThan(out[1])
    expect((out[0] + out[1]) / 2).toBeCloseTo(top, 1)
    // not further than needed: the boxes are 76 px apart at the top of the ring, about 0.38 rad of arc, and one more step would not be needed
    expect(out[1] - out[0]).toBeLessThan(0.38 + 0.03)
  })

  it('treats the last label and the first as neighbours (a seam just before and a seam just after the top)', () => {
    const boxes = [box(top + 0.05), box(top + 1.5), box(top + TAU - 0.05)] // the last one stands just before the top, the first just after it
    const out = spreadLabels(boxes, RADIUS, GAP)
    expect(allClear(boxes, out)).toBe(true)
    expect(out[2] - TAU).toBeLessThan(out[0]) // still in the order round the ring
  })

  it('clears three labels stacked at the side of the ring, where the boxes meet on the vertical axis', () => {
    const boxes = [box(-0.06), box(0), box(0.06)]
    const out = spreadLabels(boxes, RADIUS, GAP)
    expect(allClear(boxes, out)).toBe(true)
    expect(out[0]).toBeLessThan(out[1])
    expect(out[1]).toBeLessThan(out[2])
  })

  it('is the angle given for a single label and for none', () => {
    expect(spreadLabels([box(1)], RADIUS)).toEqual([1])
    expect(spreadLabels([], RADIUS)).toEqual([])
  })
})
