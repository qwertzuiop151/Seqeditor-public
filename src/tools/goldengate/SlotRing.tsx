// The small ring map of the Modular cloning window: the slots of the system round a circle with the overhangs marked at the seams (A, B, C ... for GreenGate), every slot a chosen part fills drawn as a filled
// stretch of the ring with the part's name along it, every empty slot as a dashed outline. A SCHEMA of the assembly (equal slots), not a map of a sequence: what a closed ring looks like in bases is the product
// the window opens. The state is told by fill against outline and by the name, never by colour alone. Pure drawing; the model is `slotRingModel.ts`.
import { useId } from 'react'
import { CHROME_MUTED, CHROME_TEXT } from '../../ui/chromeColors'
import { keyActivate } from '../../util/keyActivate'
import type { RingSegment, SlotRingModel } from './slotRingModel'

const TAU = Math.PI * 2
const PART_FILL = '#2b79c2'

/** What stands on the ring for a plasmid: the name inside the brackets where it has one ("002 (pGGA002)" is "pGGA002"), else the name. */
export const shortPartName = (name: string): string => /\(([^)]+)\)/.exec(name)?.[1] ?? name

const slotsOf = (s: RingSegment, n: number): number => (s.to - s.from + n) % n || n

export default function SlotRing({ model, size = 240, onSegment }: { model: SlotRingModel; size?: number; onSegment?: (segment: RingSegment) => void }) {
  const uid = useId().replace(/[^A-Za-z0-9]/g, '')
  const n = model.slotCount
  if (n < 2) return null
  const c = size / 2
  const rOut = size * 0.36
  const rIn = rOut - size * 0.1
  const rMid = (rOut + rIn) / 2
  const rLabel = rOut + size * 0.085
  const gap = 0.02
  const at = (k: number) => -Math.PI / 2 + (k / n) * TAU
  const pt = (r: number, a: number) => `${(c + r * Math.cos(a)).toFixed(2)} ${(c + r * Math.sin(a)).toFixed(2)}`
  const arcs = (s: RingSegment) => {
    const a0 = at(s.from) + gap
    const a1 = at(s.from) + (slotsOf(s, n) / n) * TAU - gap
    const large = a1 - a0 > Math.PI ? 1 : 0
    return { a0, a1, large, d: `M ${pt(rOut, a0)} A ${rOut} ${rOut} 0 ${large} 1 ${pt(rOut, a1)} L ${pt(rIn, a1)} A ${rIn} ${rIn} 0 ${large} 0 ${pt(rIn, a0)} Z` }
  }
  const fontPx = Math.max(9, size * 0.045)
  const parts = model.segments.filter((s) => s.kind === 'part').length
  const labelOf = (s: RingSegment) => `${model.junctions[s.from].label} to ${model.junctions[s.to].label}`
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`Slots of the ring: ${model.filledSlots} of ${n} filled`} style={{ display: 'block', flex: 'none' }}>
      {model.segments.map((s, i) => {
        const g = arcs(s)
        const part = s.kind === 'part'
        const pathId = `${uid}p${i}`
        // the text runs along the middle of the stretch, the right way up: the lower half of the circle is read against the clockwise run
        const mid = (g.a0 + g.a1) / 2
        const lower = Math.sin(mid) > 0
        const run = lower ? `M ${pt(rMid, g.a1)} A ${rMid} ${rMid} 0 ${g.large} 0 ${pt(rMid, g.a0)}` : `M ${pt(rMid, g.a0)} A ${rMid} ${rMid} 0 ${g.large} 1 ${pt(rMid, g.a1)}`
        const room = Math.floor((rMid * (g.a1 - g.a0)) / (fontPx * 0.62))
        const full = part ? shortPartName(s.name) : ''
        const text = full.length <= room ? full : room >= 4 ? `${full.slice(0, room - 1)}…` : ''
        return (
          <g
            key={`${s.kind}-${s.from}-${i}`}
            role={onSegment ? 'button' : undefined}
            tabIndex={onSegment ? 0 : undefined}
            style={{ cursor: onSegment ? 'pointer' : undefined }}
            onClick={onSegment ? () => onSegment(s) : undefined}
            onKeyDown={onSegment ? keyActivate(() => onSegment(s)) : undefined}
          >
            <title>{part ? `${labelOf(s)}: ${s.name}` : `${labelOf(s)}: empty`}</title>
            <path d={g.d} fill={part ? PART_FILL : 'rgba(255,255,255,0.03)'} stroke={part ? 'none' : 'rgba(232,236,242,0.5)'} strokeWidth={1.2} strokeDasharray={part ? undefined : '4 3'} />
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
        const a = at(k)
        const [x, y] = pt(rLabel, a).split(' ').map(Number)
        return (
          <g key={j.seq}>
            <line x1={c + (rOut + 1) * Math.cos(a)} y1={c + (rOut + 1) * Math.sin(a)} x2={c + (rOut + size * 0.03) * Math.cos(a)} y2={c + (rOut + size * 0.03) * Math.sin(a)} stroke={CHROME_MUTED} strokeWidth={1.2} />
            <text x={x} y={y} fontSize={Math.max(11, size * 0.06)} fill={CHROME_TEXT} textAnchor="middle" dominantBaseline="central" style={{ fontWeight: 700 }}>
              {j.label}
            </text>
          </g>
        )
      })}
      <text x={c} y={c - size * 0.02} fontSize={size * 0.12} fill={CHROME_TEXT} textAnchor="middle" dominantBaseline="central" style={{ fontWeight: 700 }}>
        {parts}
      </text>
      <text x={c} y={c + size * 0.08} fontSize={Math.max(10, size * 0.05)} fill={CHROME_MUTED} textAnchor="middle" dominantBaseline="central">
        {parts === 1 ? 'part' : 'parts'}
      </text>
    </svg>
  )
}
