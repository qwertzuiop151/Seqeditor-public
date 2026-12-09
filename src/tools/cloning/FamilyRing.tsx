// The ring of ONE member of a family, small: the parts as arcs to scale, drawn with what every ring of the app shares (`ui/ringDrawing.ts`, the angles of `partsRingModel.ts anglesToScale`), without names, seams or
// fields. A part that the member before it does not have (cloningFamily.ts `changedPartIds`) is drawn hatched, so that a member that swaps one module reads at a glance. The hatching is a shape, never a colour alone.
import { useId } from 'react'
import { CHROME_BG, CHROME_TEXT } from '../../ui/chromeColors'
import { PART_FILL, ringArcPath, ringMeasures } from '../../ui/ringDrawing'
import { TAU, anglesToScale } from './partsRingModel'

export interface FamilyRingProps {
  parts: readonly { id: string; bp: number }[]
  /** The ids of the parts drawn hatched. */
  changed: ReadonlySet<string>
  /** The side of the square the ring is measured in, in px (the ring fills about three quarters of it: its diameter is 0.72 of it). */
  size?: number
  label: string
}

export default function FamilyRing({ parts, changed, size = 96, label }: FamilyRingProps) {
  const uid = useId().replace(/[^A-Za-z0-9]/g, '')
  const m = ringMeasures(size)
  const angles = anglesToScale(parts.map((p) => p.bp))
  const quarter = Math.PI / 2
  let at = 0
  const arcs = parts.map((p, i) => {
    // from the top, clockwise, as the big ring counts; the browser's angles start to the right
    const from = at - quarter
    at += angles[i]
    const to = (i === parts.length - 1 ? TAU : at) - quarter
    // a hair of room between two arcs, so that the parts can be told apart
    return { id: p.id, ...ringArcPath(m, from + m.gap / 2, to - m.gap / 2) }
  })
  const hatch = `famHatch${uid}`
  // the ring stands in the middle of its square with room round it (for the fields of a seam, which this ring has none of): the picture is cropped to the ring
  const room = size * 0.11
  const side = size - 2 * room
  return (
    <svg width={side} height={side} viewBox={`${room} ${room} ${side} ${side}`} role="img" aria-label={label} style={{ display: 'block', flex: 'none' }}>
      <defs>
        <pattern id={hatch} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect width="6" height="6" fill={CHROME_BG} />
          <line x1="0" y1="0" x2="0" y2="6" stroke={CHROME_TEXT} strokeWidth="3" />
        </pattern>
      </defs>
      {arcs.map((a) => (
        <g key={a.id}>
          <path d={a.d} fill={PART_FILL} stroke={CHROME_BG} strokeWidth="1" />
          {changed.has(a.id) && <path d={a.d} fill={`url(#${hatch})`} stroke="none" />}
        </g>
      ))}
    </svg>
  )
}
