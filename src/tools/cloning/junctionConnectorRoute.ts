// The line that joins the field of a seam on the ring of the parts to the field in front of the same junction in the plan (JunctionConnector.tsx, route in junctionConnectorRoute.ts): pure geometry, all coordinates in one frame. The way it runs is
// chosen so that it crosses neither the ring nor the fields of the other seams: a field on the right half of the ring leaves to the right, straight to the gap between the two columns; a field on the left half leaves
// by its top or its bottom (whichever side of the ring's middle it stands on), runs along a lane above or below the ring, and only then to the gap; in the gap it runs up or down to the height of the field in the
// plan and enters that from the left.
export interface Box {
  left: number
  top: number
  right: number
  bottom: number
}

export type Point = [number, number]

export interface ConnectorInput {
  /** The field of the seam on the ring. */
  field: Box
  ringCentre: { x: number; y: number }
  /** The field in front of the junction in the plan. */
  target: Box
  /** The x of the vertical run, in the gap between the two columns. */
  gutterX: number
  /** The y of the lane above the ring and of the one below it, for a field on the left half of the ring. */
  laneTop: number
  laneBottom: number
}

/** The corners of the line from the field on the ring to the field in the plan, the first where it leaves the field on the ring, the last where it meets the field in the plan. */
export function connectorPoints({ field, ringCentre, target, gutterX, laneTop, laneBottom }: ConnectorInput): Point[] {
  const fx = (field.left + field.right) / 2
  const fy = (field.top + field.bottom) / 2
  const ty = (target.top + target.bottom) / 2
  const end: Point = [target.left - 1, ty]
  let corners: Point[]
  if (fx >= ringCentre.x - 6) corners = [[field.right, fy], [gutterX, fy], [gutterX, ty], end]
  else if (fy < ringCentre.y) corners = [[fx, field.top], [fx, laneTop], [gutterX, laneTop], [gutterX, ty], end]
  else corners = [[fx, field.bottom], [fx, laneBottom], [gutterX, laneBottom], [gutterX, ty], end]
  return corners.filter((p, i) => i === 0 || p[0] !== corners[i - 1][0] || p[1] !== corners[i - 1][1])
}
