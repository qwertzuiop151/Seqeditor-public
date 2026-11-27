// Six defects of the Circular and Linear maps from the whole-app review (calibration run, 22.11.2026):
//   1. Track switches (Features, Primers, Cut sites) were honoured by the Sequence Map only.
//   2. Dragging a selection a full turn round the circle collapsed it to one base.
//   3. A span of the whole circle (Select all, a full-length feature) was drawn as nothing.
//   4. Cut-site labels near 12 and 6 o'clock were packed as if they needed a line height, and overprinted.
//   5. Labels on either side of the place where the angle jumps to 0 were packed as if far apart.
//   6. Releasing a selection drag on a feature selected the whole feature.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { applyVisibility, trackIsOn, type MapAnnotation } from './annotations'
import { TAU, arcPathForText, bpToAngle, circleDragSelection, describeAnnularSector } from './geometry'
import { CUT_FONT_SIZE, CUT_LABEL_TIERS, circularLabelTiers } from './cutsiteLabels'

vi.mock('./selection', () => ({ setMapSelection: vi.fn() }))
vi.mock('./primerPickMode', () => ({ tryPickFromAnnotation: vi.fn(() => false) }))

const ann = (over: Partial<MapAnnotation>): MapAnnotation => ({
  id: 'x', name: 'x', type: 'CDS', kind: 'feature', start: 10, end: 500, forward: true, color: '#fff', wraps: false, directionality: 'forward', ...over,
} as MapAnnotation)

describe('track switches count for the custom maps', () => {
  const all = [ann({ id: 'f1', kind: 'feature' }), ann({ id: 'p1', kind: 'primer', type: 'primer_bind' })]
  const none = { featureIndividualToHide: {}, featureTypesToHide: {}, primerIndividualToHide: {} }

  it('Features off drops every feature, Primers off every primer', () => {
    expect(applyVisibility(all, { ...none, features: false }).map((a) => a.id)).toEqual(['p1'])
    expect(applyVisibility(all, { ...none, primers: false }).map((a) => a.id)).toEqual(['f1'])
    expect(applyVisibility(all, { ...none, features: false, primers: false })).toEqual([])
  })

  it('a track that is on, or not stated at all, shows as before (control)', () => {
    expect(applyVisibility(all, { ...none, features: true, primers: true })).toHaveLength(2)
    expect(applyVisibility(all, none)).toHaveLength(2)
    expect(applyVisibility(all, undefined)).toHaveLength(2)
  })

  it('only an explicit false switches a track off', () => {
    expect(trackIsOn({ cutsites: false }, 'cutsites')).toBe(false)
    expect(trackIsOn({ cutsites: true }, 'cutsites')).toBe(true)
    expect(trackIsOn({}, 'cutsites')).toBe(true)
    expect(trackIsOn(undefined, 'cutsites')).toBe(true)
  })
})

describe('a selection dragged round the circle', () => {
  const n = 5000
  const covered = (r: { start: number; end: number }) => (r.end >= r.start ? r.end - r.start + 1 : n - r.start + r.end + 1)

  it('a whole turn is the whole sequence, clockwise and counter-clockwise, and stays it', () => {
    expect(circleDragSelection(100, TAU, n)).toEqual({ start: 100, end: 99 })
    expect(covered(circleDragSelection(100, TAU, n))).toBe(n)
    expect(circleDragSelection(100, -TAU, n)).toEqual({ start: 101, end: 100 })
    expect(covered(circleDragSelection(100, -TAU, n))).toBe(n)
    // just short of the turn it is already everything, and it must not fall back to one base
    expect(covered(circleDragSelection(100, TAU * 0.99999, n))).toBe(n)
  })

  it('a part of a turn selects the traced arc, across the origin too (control)', () => {
    expect(circleDragSelection(100, TAU / 10, n)).toEqual({ start: 100, end: 600 })
    expect(circleDragSelection(100, -TAU / 10, n)).toEqual({ start: 4600, end: 100 })
    expect(circleDragSelection(4900, TAU / 10, n)).toEqual({ start: 4900, end: 400 })
    expect(circleDragSelection(100, 0, n)).toEqual({ start: 100, end: 100 })
  })
})

describe('a span of the whole circle is drawn', () => {
  /** The arcs of an SVG path as [from, to] point pairs. */
  function arcs(d: string): { from: [number, number]; to: [number, number] }[] {
    const t = d.replace(/[MALZ]/g, (m) => ` ${m} `).trim().split(/\s+/)
    const out: { from: [number, number]; to: [number, number] }[] = []
    let cur: [number, number] = [0, 0]
    for (let i = 0; i < t.length; ) {
      const c = t[i++]
      if (c === 'M' || c === 'L') {
        cur = [+t[i], +t[i + 1]]
        i += 2
      } else if (c === 'A') {
        const to: [number, number] = [+t[i + 5], +t[i + 6]]
        out.push({ from: cur, to })
        cur = to
        i += 7
      }
    }
    return out
  }
  // SVG leaves out an arc whose ends coincide; the browser reads path numbers at float precision.
  const coincide = (a: { from: [number, number]; to: [number, number] }) => Math.fround(a.from[0]) === Math.fround(a.to[0]) && Math.fround(a.from[1]) === Math.fround(a.to[1])

  it('Select all on a circular construct: no arc of the band has coinciding ends, at any rotation', () => {
    for (const rotation of [0, 0.3, 1, 2.5, -1.7, Math.PI]) {
      const d = describeAnnularSector(300, 300, 120, 160, bpToAngle(0, 5386, rotation), bpToAngle(5386, 5386, rotation))
      const parts = arcs(d)
      expect(parts).toHaveLength(4) // two half circles outside, two inside
      expect(parts.filter(coincide)).toEqual([])
    }
  })

  it('the name path of a full-length feature has two different ends', () => {
    const { d } = arcPathForText(300, 300, 140, bpToAngle(0, 5386), bpToAngle(5386, 5386))
    expect(arcs(d).filter(coincide)).toEqual([])
  })

  it('a shorter span is one sector as before (control)', () => {
    const d = describeAnnularSector(300, 300, 120, 160, bpToAngle(0, 5386), bpToAngle(2000, 5386))
    expect(arcs(d)).toHaveLength(2)
    expect(d.trim().endsWith('Z')).toBe(true)
  })
})

describe('cut-site labels round the circle', () => {
  const R = 250
  // bp -> screen angle on a 3 kb plasmid at rotation 0; 3.7 px of arc per 7 bp
  const at = (bp: number) => bpToAngle(bp, 3000, 0)
  const tiers = (labels: { angle: number; text: string }[]) => circularLabelTiers(labels, R, CUT_FONT_SIZE, CUT_LABEL_TIERS)

  it('four names a few pixels apart at 12 o\'clock each get a tier of their own', () => {
    // 14 px of arc between the first and the last; each name is 21 to 26 px wide and runs along the arc there
    const t = tiers([{ angle: at(10), text: 'EcoRI' }, { angle: at(17), text: 'BamHI' }, { angle: at(24), text: 'HindIII' }, { angle: at(38), text: 'PstI' }])
    expect(new Set(t).size).toBe(4)
  })

  it('two names 14 px apart: different tiers at 12 o\'clock, the same tier at 3 o\'clock (where a name needs only its line height)', () => {
    const top = tiers([{ angle: at(10), text: 'EcoRI' }, { angle: at(38), text: 'PstI' }])
    expect(top[0]).not.toBe(top[1])
    const right = tiers([{ angle: at(750 + 10), text: 'EcoRI' }, { angle: at(750 + 38), text: 'PstI' }])
    expect(right).toEqual([0, 0])
  })

  it('two names on either side of the angle jump are neighbours, not a circle apart', () => {
    // 3 o'clock is angle 0: bp 748 lies just before it (angle near 2 pi), bp 752 just behind it; 2 px apart.
    const t = tiers([{ angle: at(752), text: 'EcoRI' }, { angle: at(748), text: 'PstI' }])
    expect(t[0]).not.toBe(t[1])
  })

  it('names far apart all stay on the first tier, and the order of the answers is the order of the question', () => {
    expect(tiers([{ angle: at(2000), text: 'A' }, { angle: at(100), text: 'B' }, { angle: at(1000), text: 'C' }])).toEqual([0, 0, 0])
    expect(tiers([])).toEqual([])
    expect(tiers([{ angle: at(5), text: 'Only' }])).toEqual([0])
  })
})

describe('the click that ends a selection drag', () => {
  afterEach(() => vi.useRealTimers())

  it('does not select the whole annotation; a click of its own does', async () => {
    vi.useFakeTimers()
    const { annotationMouseProps, selectionDragEnded } = await import('./mapInteraction')
    const { setMapSelection } = await import('./selection')
    const select = setMapSelection as unknown as ReturnType<typeof vi.fn>
    select.mockClear()
    const feature = ann({ id: 'f1', start: 50, end: 499 })
    const click = () => annotationMouseProps(feature, 'doc-1', () => {}).onClick({ stopPropagation() {} } as never)

    selectionDragEnded() // the button came up after a drag that moved
    click() // the browser's click on the shape under the pointer, same turn of the event loop
    expect(select).not.toHaveBeenCalled()

    vi.runAllTimers() // the mark is gone before anything else can happen
    click()
    expect(select).toHaveBeenCalledTimes(1)
    expect(select).toHaveBeenCalledWith(50, 499, 'doc-1')
  })

  it('a drag released where no click follows does not swallow the next real click', async () => {
    vi.useFakeTimers()
    const { annotationMouseProps, selectionDragEnded } = await import('./mapInteraction')
    const { setMapSelection } = await import('./selection')
    const select = setMapSelection as unknown as ReturnType<typeof vi.fn>
    select.mockClear()
    selectionDragEnded()
    vi.runAllTimers()
    annotationMouseProps(ann({ id: 'f2', start: 5, end: 9 }), 'doc-1', () => {}).onClick({ stopPropagation() {} } as never)
    expect(select).toHaveBeenCalledWith(5, 9, 'doc-1')
  })
})
