// The parts of Custom cloning as a RING TO SCALE: every part is an arc whose angle is its share of the circle in bases (a part that would be a hair beside its neighbours keeps a floor), in the order the
// parts sit in the finished circle, with a seam between each two of them that carries the junction the plan chose. Angles are RADIANS FROM THE TOP, CLOCKWISE (the first part begins at the top). Pure:
// the window draws what this returns and turns a drop at an angle into a place in the list.
import type { Junction } from './cloningTypes'
import { partLabel } from './partLabels'

export const TAU = Math.PI * 2
/** The least angle a part gets (about 10 degrees), so that a 21 bp part beside 800 bp stays something to point at. */
export const MIN_PART_ARC = 0.17

export interface RingPartInput {
  id: string
  name: string
  bp: number
  reversed?: boolean
  /** How the part is made where not by PCR on its source (annealed oligos, overlap extension): such a part is a "Part n", not a "PCR n". */
  madeBy?: string
}

export interface PartArc {
  id: string
  name: string
  /** What the ring writes on the arc: "PCR 2", "Part 3" (`partLabels.ts`); the name of the part stands in the card of the part. */
  label: string
  bp: number
  reversed: boolean
  /** From the top, clockwise; the arcs run on from each other and end at TAU. */
  start: number
  end: number
  /** The plan does not amplify this part: its bases ride in a neighbour's primer. */
  carried: boolean
}

/** The seam AFTER the part at `afterIndex` (the last seam closes the circle at the first part). */
export interface SeamMark {
  afterIndex: number
  afterId: string
  angle: number
  /** What the seam says: an overhang (Type IIS), an overlap (Gibson), or nothing where the plan made no junction here (a carried part). */
  kind: 'overhang' | 'overlap' | 'none'
  /** The overhang bases, or "N nt" for an overlap; '' where there is no junction. */
  label: string
  /** The overhang was chosen by the user, not by the plan. */
  chosen: boolean
  /** Gibson: the amplicon that carries the overlap as its 5' tail ('left': the part before the seam, whose tail reaches clockwise over the seam; 'right': the part after it, whose tail reaches back over the seam); absent where the seam is no overlap or the side is not known. */
  tailOn?: 'left' | 'right'
}

export interface PartsRingModel {
  arcs: PartArc[]
  seams: SeamMark[]
  totalBp: number
}

/**
 * The angle of every part: its share of TAU in bases, never below `floor`; what the floored parts take over is taken from the others in proportion (the floor is raised again where that pushes one of them under it).
 * Where `n * floor` is more than a circle every part gets the same angle.
 */
export function anglesToScale(bps: readonly number[], floor = MIN_PART_ARC): number[] {
  const n = bps.length
  if (n === 0) return []
  if (n * floor >= TAU) return bps.map(() => TAU / n)
  const total = bps.reduce((s, b) => s + Math.max(0, b), 0)
  if (total <= 0) return bps.map(() => TAU / n)
  const fixed = new Set<number>()
  let angles = bps.map((b) => (Math.max(0, b) / total) * TAU)
  for (let round = 0; round <= n; round++) {
    let changed = false
    const free = angles.map((_, i) => i).filter((i) => !fixed.has(i))
    const taken = fixed.size * floor
    const share = bps.reduce((s, b, i) => (fixed.has(i) ? s : s + Math.max(0, b)), 0)
    angles = bps.map((b, i) => (fixed.has(i) ? floor : share > 0 ? (Math.max(0, b) / share) * (TAU - taken) : (TAU - taken) / free.length))
    for (const i of free) {
      if (angles[i] < floor && !fixed.has(i)) {
        fixed.add(i)
        changed = true
      }
    }
    if (!changed) break
  }
  return angles
}

/**
 * The ring of the parts in list order. `junctionOf(i)` is the junction after the part at `i` (undefined where the plan made none), `chosen(i)` is the overhang the user fixed there, if any, `chosenEnzyme(i)` the
 * enzyme the user fixed there (One pot), `chosenOverlap(i)` the amplicon the user chose to carry the overlap there (Gibson), and `carriedIds` the parts the plan does not amplify. A seam is offered where the plan made a junction and where the user fixed something even though the plan failed; its
 * label is the overhang the user fixed, else the one of the plan, else (the plan failed and only an enzyme is fixed) the enzyme.
 */
export function partsRingOf(parts: readonly RingPartInput[], junctionOf: (index: number) => Junction | undefined, carriedIds: ReadonlySet<string>, chosen: (index: number) => string | undefined = () => undefined, chosenEnzyme: (index: number) => string | undefined = () => undefined, chosenOverlap: (index: number) => string | undefined = () => undefined): PartsRingModel {
  const angles = anglesToScale(parts.map((p) => p.bp))
  const arcs: PartArc[] = []
  const seams: SeamMark[] = []
  let at = 0
  parts.forEach((p, i) => {
    const start = at
    at += angles[i]
    arcs.push({ id: p.id, name: p.name, label: partLabel(i, { madeBy: p.madeBy, carried: carriedIds.has(p.id) }), bp: p.bp, reversed: !!p.reversed, start, end: i === parts.length - 1 ? TAU : at, carried: carriedIds.has(p.id) })
    const j = junctionOf(i)
    const pin = chosen(i)
    const enzyme = chosenEnzyme(i)
    const side = chosenOverlap(i)
    // where the plan failed and only the side of an overlap is fixed (Gibson), the seam stays, so that the choice keeps its place and its release button
    const kind: SeamMark['kind'] = j ? j.kind : pin || enzyme ? 'overhang' : side ? 'overlap' : 'none'
    seams.push({ afterIndex: i, afterId: p.id, angle: i === parts.length - 1 ? TAU : at, kind, label: kind === 'none' ? '' : kind === 'overlap' ? (j ? `${j.sequence.length} nt` : 'overlap') : (pin ?? j?.sequence ?? enzyme ?? ''), chosen: !!(pin || enzyme || side), ...(kind === 'overlap' && (j?.overlapOn ?? (side === 'left' || side === 'right' ? side : undefined)) ? { tailOn: (j?.overlapOn ?? side) as 'left' | 'right' } : {}) })
  })
  return { arcs, seams, totalBp: parts.reduce((s, p) => s + p.bp, 0) }
}

/** The angle of a point seen from the centre, in radians from the top, clockwise, in [0, TAU). */
export function angleFromTop(dx: number, dy: number): number {
  const a = Math.atan2(dx, -dy)
  return a < 0 ? a + TAU : a
}

/**
 * Where the part at `dragged` lands when it is dropped at `angle`: the place it takes in the list. Over another part, in its first half: before it; in its second half: after it. Over itself: where it is.
 * (The list is a circle that begins at the top: the place after the last part is the end of the list.)
 */
export function dropIndex(model: PartsRingModel, dragged: number, angle: number): number {
  const k = model.arcs.findIndex((a) => angle >= a.start && angle < a.end)
  if (k < 0 || k === dragged) return dragged
  const mid = (model.arcs[k].start + model.arcs[k].end) / 2
  const inList = k > dragged ? k - 1 : k // the place of that part once the dragged one is out of the list
  return angle < mid ? inList : inList + 1
}

/** The angle of the seam a drop at `target` is drawn at: the start of the part it goes before, or the end of the last part. `dragged` is the part that is moved. */
export function dropSeamAngle(model: PartsRingModel, dragged: number, target: number): number {
  const rest = model.arcs.filter((_, i) => i !== dragged)
  if (target >= rest.length) return rest.length ? rest[rest.length - 1].end : 0
  return rest[target].start
}

/** `list` with the element at `from` taken out and put at `to` (a place in the list that results). */
export function movedTo<T>(list: readonly T[], from: number, to: number): T[] {
  if (from < 0 || from >= list.length || to < 0 || to >= list.length || from === to) return [...list]
  const out = [...list]
  const [x] = out.splice(from, 1)
  out.splice(to, 0, x)
  return out
}

/** A label drawn on the ring as a box of `w` by `h` css px, with the screen angle it wants to stand at (radians, 0 to the right, clockwise): the angle of its seam. */
export interface LabelBox {
  angle: number
  w: number
  h: number
}

/**
 * The screen angles at which labels of the given sizes stand on a circle of `radius` (their centres) without their boxes coming within `gap` px of each other, as near as possible to the angles they asked for. Labels
 * that fit stay where they are; two that touch are moved apart along the ring, the earlier one back and the later one forward, a little at a time, so that the order round the ring never changes (a leader line joins
 * each label to its seam). The labels are given in the order round the ring, the last one is the neighbour of the first. Where they cannot all fit, the result is where the rounds ended.
 */
export function spreadLabels(labels: readonly LabelBox[], radius: number, gap = 6, step = 0.008, maxRounds = 500): number[] {
  const angles = labels.map((l) => l.angle)
  const n = angles.length
  if (n < 2) return angles
  const touching = (i: number, j: number) => {
    const dx = Math.abs(radius * (Math.cos(angles[i]) - Math.cos(angles[j])))
    const dy = Math.abs(radius * (Math.sin(angles[i]) - Math.sin(angles[j])))
    return dx < (labels[i].w + labels[j].w) / 2 + gap && dy < (labels[i].h + labels[j].h) / 2 + gap
  }
  // > 0 where `j` follows `i` going clockwise the shorter way round
  const follows = (i: number, j: number) => {
    let d = angles[j] - angles[i]
    while (d > Math.PI) d -= TAU
    while (d <= -Math.PI) d += TAU
    return d
  }
  for (let round = 0; round < maxRounds; round++) {
    let moved = false
    for (let i = 0; i < (n === 2 ? 1 : n); i++) {
      const j = (i + 1) % n
      if (!touching(i, j)) continue
      const dir = follows(i, j) >= 0 ? 1 : -1
      angles[i] -= dir * step
      angles[j] += dir * step
      moved = true
    }
    if (!moved) break
  }
  return angles
}
