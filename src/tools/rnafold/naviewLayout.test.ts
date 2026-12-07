// The NAVIEW port against ViennaRNA's own `RNA.naview_xy_coordinates`. naviewOracle.fixture.json is written by
// dev/rnafold/viennarna-naview-oracle-fixture.py (no app code): the coordinates of MFE and suboptimal structures of random sequences, designed
// hairpins and a sequence without structure. The big comparison is part of dev/rnafold/rnafold-against-viennarna-gate.mjs.
import { describe, expect, it } from 'vitest'
import oracle from './naviewOracle.fixture.json'
import { naviewCoordinates } from './naviewLayout'
import { dotBracketToPairTable } from './foldInput'
import { BASE_DISTANCE, arcDiagram, dotPlotCells, drawStructure, fitDrawing } from './structureDrawing'

const structures = (oracle as unknown as { structures: { structure: string; x: number[]; y: number[] }[] }).structures

/** Smallest distance between two bases that are not neighbours in the sequence, by the plain double loop (independent of the grid in structureDrawing.ts). */
function closest(x: ArrayLike<number>, y: ArrayLike<number>): { min: number; closePairs: number } {
  let min = Infinity
  let closePairs = 0
  for (let i = 0; i < x.length; i++) {
    for (let j = i + 2; j < x.length; j++) {
      const d = Math.hypot(x[i] - x[j], y[i] - y[j]) / BASE_DISTANCE
      if (d < min) min = d
      if (d < 0.5) closePairs++
    }
  }
  return { min, closePairs }
}

describe('naviewCoordinates equals ViennaRNA', () => {
  it('has a useful set of structures', () => {
    expect(structures.length).toBeGreaterThanOrEqual(45)
    expect(Math.max(...structures.map((s) => s.structure.length))).toBeGreaterThanOrEqual(100)
  })

  it('every base within half a base distance of ViennaRNA, nearly all structures identical', () => {
    let identical = 0
    let worstUnits = 0
    for (const s of structures) {
      const r = naviewCoordinates(dotBracketToPairTable(s.structure))
      let d = 0
      for (let i = 0; i < s.x.length; i++) d = Math.max(d, Math.hypot(r.x[i] - s.x[i], r.y[i] - s.y[i]))
      if (d < 1e-2) identical++
      worstUnits = Math.max(worstUnits, d)
    }
    // Exceptions are exact ties in the placement of one base on an extruded segment, resolved by the last bit of the floating-point
    // arithmetic (measured 2026-12-07 on 1092 structures of up to 500 bases: 1067 identical, 25 with one or two bases up to 0.5 base distances away)
    expect(identical / structures.length).toBeGreaterThanOrEqual(0.9)
    expect(worstUnits).toBeLessThanOrEqual(0.5 * BASE_DISTANCE + 1e-2)
  })

  it('draws the unstructured sequence and the empty one', () => {
    expect(naviewCoordinates(new Int32Array(0)).x.length).toBe(0)
    expect(naviewCoordinates(new Int32Array(20).fill(-1)).x.length).toBe(20)
  })
})

describe('the drawing geometry', () => {
  it('every pair is drawn one base distance apart, in every structure of the fixture', () => {
    for (const s of structures) {
      const d = drawStructure(dotBracketToPairTable(s.structure))
      for (const [i, j] of d.pairs) expect(Math.abs(Math.hypot(d.x[i] - d.x[j], d.y[i] - d.y[j]) / BASE_DISTANCE - 1)).toBeLessThan(0.02)
    }
  })

  it('the neighbour search finds the same closest approach as a plain double loop', () => {
    for (const s of structures.slice(0, 25)) {
      const d = drawStructure(dotBracketToPairTable(s.structure))
      const plain = closest(d.x, d.y)
      expect(d.minDistanceBetweenNonNeighbours).toBeCloseTo(plain.min, 9)
      expect(d.closeBasePairs).toBe(plain.closePairs)
    }
  })

  it('no two bases lie on top of each other in a cloverleaf and in stem-loops', () => {
    // a synthetic cloverleaf: acceptor stem, D arm, anticodon arm, T arm (pairs fixed, loops of unpaired bases)
    const cloverleaf = '(((((((..((((........)))).(((((.......)))))....(((((.......))))))))))))....'
    const hairpin = '((((((((((....))))))))))'
    const interior = '((((((...((((((....))))))...))))))'
    for (const st of [cloverleaf, hairpin, interior]) {
      const d = drawStructure(dotBracketToPairTable(st))
      expect(d.minDistanceBetweenNonNeighbours).toBeGreaterThanOrEqual(0.5)
      expect(d.closeBasePairs).toBe(0)
    }
  })

  it('the drawing starts at the disc radius and fits a canvas', () => {
    const d = drawStructure(dotBracketToPairTable('((((....))))'))
    expect(Math.min(...d.x)).toBeCloseTo(8, 9)
    expect(Math.min(...d.y)).toBeCloseTo(8, 9)
    const fit = fitDrawing(d, 452, 650, 10)
    expect(d.width * fit.scale).toBeLessThanOrEqual(452 - 20 + 1e-9)
    expect(d.height * fit.scale).toBeLessThanOrEqual(650 - 20 + 1e-9)
    expect(Math.max(d.width * fit.scale, d.height * fit.scale)).toBeGreaterThan(300)
  })

  it('arcs and dot-plot cells', () => {
    const arcs = arcDiagram([[0, 11], [1, 10]])
    expect(arcs.map((a) => [a.centre, a.radius])).toEqual([[5.5, 5.5], [5.5, 4.5]])
    const cells = dotPlotCells({ i: Int32Array.of(0), j: Int32Array.of(5), p: Float64Array.of(0.8) }, Int32Array.from([5, -1, -1, -1, -1, 0]))
    expect(cells.probabilities).toEqual([{ i: 0, j: 5, p: 0.8 }])
    expect(cells.mfe).toEqual([[0, 5]])
  })
})
