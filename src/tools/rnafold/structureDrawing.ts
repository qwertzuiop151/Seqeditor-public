// Geometry of the drawings of the RNA folding module, as plain numbers (no React, no SVG): the NAVIEW structure drawing in the dimensions of the
// RNAfold web server's SVG (a base distance of 15 units, bases as discs of radius 8, the drawing moved so that its bounding box starts at the
// disc radius), a fit of a drawing into a canvas, and the arc diagram of a set of pairs.
import { naviewCoordinates } from './naviewLayout'
import { pairsOf } from './foldInput'

/** One base distance of ViennaRNA's naview, in drawing units. */
export const BASE_DISTANCE = 15
/** Radius of the disc of a base in drawing units (the web server's SVG: 8, so that neighbouring discs overlap by one unit). */
export const BASE_RADIUS = 8

export interface StructureDrawing {
  n: number
  /** Position of every base (0-based), centre of its disc, in drawing units; the smallest x and y are BASE_RADIUS. */
  x: Float64Array
  y: Float64Array
  /** Width and height of the drawing including the disc radius on every side. */
  width: number
  height: number
  /** Base pairs (i < j, 0-based). */
  pairs: [number, number][]
  /** Smallest distance between two bases that are not neighbours in the sequence, in base distances. */
  minDistanceBetweenNonNeighbours: number
  /** Number of pairs of bases (not neighbours in the sequence) that are closer than half a base distance: their letters would lie on top of each other. */
  closeBasePairs: number
}

export function drawStructure(partner: ArrayLike<number>): StructureDrawing {
  const n = partner.length
  const { x: rawX, y: rawY } = naviewCoordinates(partner)
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (let i = 0; i < n; i++) {
    minX = Math.min(minX, rawX[i])
    maxX = Math.max(maxX, rawX[i])
    minY = Math.min(minY, rawY[i])
    maxY = Math.max(maxY, rawY[i])
  }
  const x = new Float64Array(n)
  const y = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    x[i] = rawX[i] - minX + BASE_RADIUS
    y[i] = rawY[i] - minY + BASE_RADIUS
  }
  const { minDistance, closePairs } = nearestNonNeighbours(x, y)
  return {
    n,
    x,
    y,
    width: n ? maxX - minX + 2 * BASE_RADIUS : 0,
    height: n ? maxY - minY + 2 * BASE_RADIUS : 0,
    pairs: pairsOf(partner),
    minDistanceBetweenNonNeighbours: minDistance,
    closeBasePairs: closePairs,
  }
}

/** Closest approach of two bases that are not sequence neighbours, by a grid so that thousands of bases stay fast. */
function nearestNonNeighbours(x: Float64Array, y: Float64Array): { minDistance: number; closePairs: number } {
  const n = x.length
  const cell = BASE_DISTANCE
  const grid = new Map<number, number[]>()
  const key = (cx: number, cy: number) => cx * 100003 + cy
  for (let i = 0; i < n; i++) {
    const k = key(Math.floor(x[i] / cell), Math.floor(y[i] / cell))
    const bucket = grid.get(k)
    if (bucket) bucket.push(i)
    else grid.set(k, [i])
  }
  let min = Infinity
  let close = 0
  for (let i = 0; i < n; i++) {
    const cx = Math.floor(x[i] / cell)
    const cy = Math.floor(y[i] / cell)
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const bucket = grid.get(key(cx + dx, cy + dy))
        if (!bucket) continue
        for (const j of bucket) {
          if (j <= i + 1) continue // each pair once, sequence neighbours excluded
          const d = Math.hypot(x[i] - x[j], y[i] - y[j]) / BASE_DISTANCE
          if (d < min) min = d
          if (d < 0.5) close++
        }
      }
    }
  }
  return { minDistance: min, closePairs: close }
}

export interface DrawingFit {
  scale: number
  offsetX: number
  offsetY: number
}

/** Scale and offset that centre the drawing in a canvas with a margin, as large as fits (the web server fits its 452 x 650 pixel frame this way). */
export function fitDrawing(drawing: Pick<StructureDrawing, 'width' | 'height'>, canvasWidth: number, canvasHeight: number, margin = 0): DrawingFit {
  if (!drawing.width || !drawing.height) return { scale: 1, offsetX: margin, offsetY: margin }
  const scale = Math.min((canvasWidth - 2 * margin) / drawing.width, (canvasHeight - 2 * margin) / drawing.height)
  return { scale, offsetX: (canvasWidth - drawing.width * scale) / 2, offsetY: (canvasHeight - drawing.height * scale) / 2 }
}

export interface Arc {
  /** The pair (0-based, i < j). */
  i: number
  j: number
  /** Centre position and radius of the half circle on the sequence axis, in bases. */
  centre: number
  radius: number
  /** Value attached to the arc (a probability), or 1. */
  value: number
}

/** Arcs of a set of pairs for an arc diagram: one half circle per pair on the sequence axis. */
export function arcDiagram(pairs: { i: ArrayLike<number>; j: ArrayLike<number>; p?: ArrayLike<number> } | [number, number][]): Arc[] {
  const arcs: Arc[] = []
  if (Array.isArray(pairs)) {
    for (const [i, j] of pairs) arcs.push({ i, j, centre: (i + j) / 2, radius: (j - i) / 2, value: 1 })
  } else {
    for (let k = 0; k < pairs.i.length; k++) arcs.push({ i: pairs.i[k], j: pairs.j[k], centre: (pairs.i[k] + pairs.j[k]) / 2, radius: (pairs.j[k] - pairs.i[k]) / 2, value: pairs.p ? pairs.p[k] : 1 })
  }
  return arcs
}

export interface DotPlotCell {
  i: number
  j: number
  /** Probability of the pair (upper right triangle) */
  p: number
}

/**
 * Cells of the dot plot as the web server draws it: the upper right triangle shows the base-pair probabilities as squares whose AREA is
 * proportional to the probability (side = sqrt(p) of a cell), the lower left triangle shows the pairs of the minimum free energy structure as
 * squares of full size. Returned as the two lists; a renderer puts pair (i, j) at column j and row i in the upper triangle and at column i and
 * row j in the lower one.
 */
export function dotPlotCells(pairs: { i: ArrayLike<number>; j: ArrayLike<number>; p: ArrayLike<number> }, mfePartner: ArrayLike<number>): { probabilities: DotPlotCell[]; mfe: [number, number][] } {
  const probabilities: DotPlotCell[] = []
  for (let k = 0; k < pairs.i.length; k++) probabilities.push({ i: pairs.i[k], j: pairs.j[k], p: pairs.p[k] })
  return { probabilities, mfe: pairsOf(mfePartner) }
}
