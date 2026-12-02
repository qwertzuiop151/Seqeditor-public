// The ring map of the Modular cloning window: the slots of the system round a circle with the overhangs marked at the seams (A, B, C ... for GreenGate), every slot a chosen part fills drawn as a filled
// stretch of the ring with the part's name along it, every empty slot as a dashed outline with a plus sign. A SCHEMA of the assembly (equal slots), not a map of a sequence: what a closed ring looks like in
// bases is the product the window opens. The state is told by fill against outline and by the name, never by colour alone. The segments answer the pointer and the keyboard: the one under the pointer (or
// holding the focus) is drawn lifted, and the one the user pinned is drawn with a heavier outline; what a segment does is the caller's (`RingStage.tsx`). Pure drawing; the model is `slotRingModel.ts`.
import { useId, type KeyboardEvent } from 'react'
import { CHROME_MUTED, CHROME_TEXT } from '../../ui/chromeColors'
import { isActivationKey } from '../../util/keyActivate'
import type { RingSegment, SlotRingModel } from './slotRingModel'

const TAU = Math.PI * 2
const PART_FILL = '#2b79c2'
const PART_FILL_LIFTED = '#3f8fdc'

/** What stands on the ring for a plasmid: the name inside the brackets where it has one ("002 (pGGA002)" is "pGGA002"), else the name. */
export const shortPartName = (name: string): string => /\(([^)]+)\)/.exec(name)?.[1] ?? name

const slotsOf = (s: RingSegment, n: number): number => (s.to - s.from + n) % n || n

/** The measures of a ring of `n` slots drawn in a square of `size`: one definition for the drawing and for whatever stands beside it. */
const geometryOf = (size: number, n: number) => {
  const c = size / 2
  const rOut = size * 0.36
  const rIn = rOut - size * 0.1
  return {
    c,
    rOut,
    rIn,
    rMid: (rOut + rIn) / 2,
    rLabel: rOut + size * 0.085,
    gap: 0.02,
    at: (k: number) => -Math.PI / 2 + (k / n) * TAU,
  }
}

/** The angles a segment covers (the small gap left on both sides included) and the one in its middle. */
const anglesOf = (s: RingSegment, n: number, g: ReturnType<typeof geometryOf>) => {
  const a0 = g.at(s.from) + g.gap
  const a1 = g.at(s.from) + (slotsOf(s, n) / n) * TAU - g.gap
  return { a0, a1, mid: (a0 + a1) / 2 }
}

/**
 * Where a box beside a segment starts from, in the square the ring is drawn in: `edge` is on the outer edge of the segment (where a short line to the box begins), `box` is the point the box stands at:
 * level with the middle of the segment and always beyond the names of the overhangs (their reach is measured from the centre), so that no box covers a name; `right` tells on which side of the ring that is.
 */
export function segmentAnchor(model: SlotRingModel, size: number, index: number): { edge: { x: number; y: number }; box: { x: number; y: number }; right: boolean } {
  const g = geometryOf(size, model.slotCount)
  const { mid } = anglesOf(model.segments[index], model.slotCount, g)
  const at = (r: number) => ({ x: g.c + r * Math.cos(mid), y: g.c + r * Math.sin(mid) })
  const right = Math.cos(mid) >= 0
  const reach = g.rLabel + Math.max(14, size * 0.04)
  const radial = at(g.rLabel + size * 0.04)
  const dx = right ? Math.max(radial.x - g.c, reach) : Math.min(radial.x - g.c, -reach)
  return { edge: at(g.rOut + size * 0.015), box: { x: g.c + dx, y: radial.y }, right }
}

export interface SlotRingProps {
  model: SlotRingModel
  size?: number
  /** The segments (by their place in `model.segments`) the pointer or the focus is on, and the one the user pinned. */
  hoverIndex?: number | null
  pinnedIndex?: number | null
  onHover?: (index: number | null) => void
  /** A click, or Enter or Space, on a segment. Without it the ring is a picture. */
  onSegment?: (segment: RingSegment, index: number) => void
  /** Delete or Backspace on a segment that holds a part. */
  onSegmentDelete?: (segment: RingSegment, index: number) => void
}

export default function SlotRing({ model, size = 240, hoverIndex = null, pinnedIndex = null, onHover, onSegment, onSegmentDelete }: SlotRingProps) {
  const uid = useId().replace(/[^A-Za-z0-9]/g, '')
  const n = model.slotCount
  if (n < 2) return null
  const g = geometryOf(size, n)
  const { c, rOut, rIn, rMid, rLabel } = g
  const pt = (r: number, a: number) => `${(c + r * Math.cos(a)).toFixed(2)} ${(c + r * Math.sin(a)).toFixed(2)}`
  const arcs = (s: RingSegment) => {
    const { a0, a1, mid } = anglesOf(s, n, g)
    const large = a1 - a0 > Math.PI ? 1 : 0
    return {
      a0,
      a1,
      mid,
      large,
      d: `M ${pt(rOut, a0)} A ${rOut} ${rOut} 0 ${large} 1 ${pt(rOut, a1)} L ${pt(rIn, a1)} A ${rIn} ${rIn} 0 ${large} 0 ${pt(rIn, a0)} Z`,
    }
  }
  // the measures follow the size up to a limit, so that a large ring does not carry large letters
  const fontPx = Math.min(15, Math.max(9, size * 0.045))
  const seamPx = Math.min(19, Math.max(11, size * 0.06))
  const countPx = Math.min(46, size * 0.12)
  const wordPx = Math.min(15, Math.max(10, size * 0.05))
  const parts = model.segments.filter((s) => s.kind === 'part').length
  const labelOf = (s: RingSegment) => `${model.junctions[s.from].label} to ${model.junctions[s.to].label}`
  const onKey = (s: RingSegment, i: number) => (e: KeyboardEvent) => {
    if (isActivationKey(e)) {
      e.preventDefault()
      onSegment?.(s, i)
    } else if ((e.key === 'Delete' || e.key === 'Backspace') && s.kind === 'part' && onSegmentDelete) {
      e.preventDefault()
      onSegmentDelete(s, i)
    }
  }
  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      role="img"
      aria-label={`Slots of the ring: ${model.filledSlots} of ${n} filled`}
      style={{ display: 'block', flex: 'none' }}
    >
      {model.segments.map((s, i) => {
        const a = arcs(s)
        const part = s.kind === 'part'
        const pathId = `${uid}p${i}`
        const pinned = pinnedIndex === i
        const lifted = pinned || hoverIndex === i
        // the text runs along the middle of the stretch, the right way up: the lower half of the circle is read against the clockwise run
        const lower = Math.sin(a.mid) > 0
        const run = lower ? `M ${pt(rMid, a.a1)} A ${rMid} ${rMid} 0 ${a.large} 0 ${pt(rMid, a.a0)}` : `M ${pt(rMid, a.a0)} A ${rMid} ${rMid} 0 ${a.large} 1 ${pt(rMid, a.a1)}`
        const room = Math.floor((rMid * (a.a1 - a.a0)) / (fontPx * 0.62))
        const full = part ? shortPartName(s.name) : ''
        const text = full.length <= room ? full : room >= 4 ? `${full.slice(0, room - 1)}…` : ''
        const arm = Math.min(size * 0.028, (rMid * (a.a1 - a.a0)) / 5)
        const [px, py] = pt(rMid, a.mid).split(' ').map(Number)
        return (
          <g
            key={`${s.kind}-${s.from}-${i}`}
            role={onSegment ? 'button' : undefined}
            tabIndex={onSegment ? 0 : undefined}
            aria-label={onSegment ? (part ? `${labelOf(s)}: ${s.name}` : `${labelOf(s)}: empty`) : undefined}
            aria-pressed={onSegment && part ? pinned : undefined}
            style={{
              cursor: onSegment ? 'pointer' : undefined,
              outline: 'none',
            }}
            onClick={onSegment ? () => onSegment(s, i) : undefined}
            onKeyDown={onSegment ? onKey(s, i) : undefined}
            onMouseEnter={onHover ? () => onHover(i) : undefined}
            onMouseLeave={onHover ? () => onHover(null) : undefined}
            onFocus={onHover ? () => onHover(i) : undefined}
            onBlur={onHover ? () => onHover(null) : undefined}
          >
            <path
              d={a.d}
              fill={part ? (lifted ? PART_FILL_LIFTED : PART_FILL) : lifted ? 'rgba(255,255,255,0.12)' : 'rgba(255,255,255,0.03)'}
              stroke={part ? (pinned ? '#ffffff' : lifted ? 'rgba(255,255,255,0.9)' : 'none') : lifted ? 'rgba(232,236,242,0.95)' : 'rgba(232,236,242,0.5)'}
              strokeWidth={pinned ? 2.6 : lifted ? 1.8 : 1.2}
              strokeDasharray={part ? undefined : '4 3'}
            />
            {!part && (
              // the plus sign of an empty slot: a part can be put here
              <path
                d={`M ${px - arm} ${py} L ${px + arm} ${py} M ${px} ${py - arm} L ${px} ${py + arm}`}
                stroke={lifted ? CHROME_TEXT : CHROME_MUTED}
                strokeWidth={lifted ? 2.4 : 1.8}
                strokeLinecap="round"
                style={{ pointerEvents: 'none' }}
              />
            )}
            {text && (
              <>
                <path id={pathId} d={run} fill="none" />
                <text fontSize={fontPx} fill="#fff" dominantBaseline="central" style={{ pointerEvents: 'none', fontWeight: 600 }}>
                  <textPath href={`#${pathId}`} startOffset="50%" textAnchor="middle">
                    {text}
                  </textPath>
                </text>
              </>
            )}
          </g>
        )
      })}
      {model.junctions.map((j, k) => {
        if (j.inside) return null // a part runs across this overhang: it is no seam
        const a = g.at(k)
        const [x, y] = pt(rLabel, a).split(' ').map(Number)
        return (
          <g key={j.seq} style={{ pointerEvents: 'none' }}>
            <line
              x1={c + (rOut + 1) * Math.cos(a)}
              y1={c + (rOut + 1) * Math.sin(a)}
              x2={c + (rOut + size * 0.03) * Math.cos(a)}
              y2={c + (rOut + size * 0.03) * Math.sin(a)}
              stroke={CHROME_MUTED}
              strokeWidth={1.2}
            />
            <text x={x} y={y} fontSize={seamPx} fill={CHROME_TEXT} textAnchor="middle" dominantBaseline="central" style={{ fontWeight: 700 }}>
              {j.label}
            </text>
          </g>
        )
      })}
      <text x={c} y={c - size * 0.02} fontSize={countPx} fill={CHROME_TEXT} textAnchor="middle" dominantBaseline="central" style={{ fontWeight: 700, pointerEvents: 'none' }}>
        {parts}
      </text>
      <text x={c} y={c + size * 0.08} fontSize={wordPx} fill={CHROME_MUTED} textAnchor="middle" dominantBaseline="central" style={{ pointerEvents: 'none' }}>
        {parts === 1 ? 'part' : 'parts'}
      </text>
    </svg>
  )
}
