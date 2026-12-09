// The ring of the parts of the Custom cloning window: every part is an arc whose angle is its share of the circle IN BASES (a floor keeps a very short part something to point at), in the order the parts sit in the
// finished circle, the first from the top; at each seam the junction the plan chose (an overhang, the length of an overlap) in a large field outside the ring, joined to its seam by a line from the clasp that closes the gap between the two arcs (fields of seams that lie close
// together move apart along the ring and keep their lines). The arc under the pointer is lifted, the one the user picked has a heavier outline, a
// small arrowhead in the arc says which strand of its source the part reads, and a part is DRAGGED along the ring to another place (the drop is drawn at the seam where it lands; Alt+arrow moves a focused part one place).
// What a click or a drop does is the caller's (`PartsColumn.tsx`). A SCHEMA of the assembly, not a map of a sequence. Pure drawing and pointer handling; the model is `partsRingModel.ts`.
import { useId, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { CHROME_MUTED, CHROME_TEXT } from '../../ui/chromeColors'
import { JUNCTION_PILL, PART_FILL, PART_FILL_LIFTED, fitText, ringArcPath, ringMeasures, ringPoint, ringTextRoom, ringTextRun } from '../../ui/ringDrawing'
import { formatNumber } from '../../util/formatNumber'
import { isActivationKey } from '../../util/keyActivate'
import { angleFromTop, dropIndex, dropSeamAngle, spreadLabels, type PartsRingModel } from './partsRingModel'

export const partKey = (id: string) => `part:${id}`
export const seamKey = (afterId: string) => `seam:${afterId}`

/** How far the pointer has to travel before a press on a part is a drag and no longer a click. */
const DRAG_PX = 5
/** The room round the ring inside its box, for the fields of the seams (a field at the side of the ring reaches beyond the ring by about half its width). */
export const RING_LABEL_ROOM = 44
/** The box has more room above and below the ring than the fields need (a field at the top or the bottom stands about 20 px inside the box): the drawing is cropped by this much at both ends, so that the column does not hold empty height. */
const VERTICAL_CROP = 20
const CHOSEN_COLOR = '#e4a15c'
/** The clasp that holds two parts together at a junction (03.12.2026): a bar across the gap between the arcs, longer than the band is wide, this thick along the ring. */
const CLASP_THICK = 13
const CLASP_OVERHANG = 6
/** The same clasp, small and grey, where the next part is carried and there is no junction to name. */
const CLASP_QUIET_THICK = 7

export interface PartsRingProps {
  model: PartsRingModel
  size: number
  /** The part or the seam the user picked, the one under the pointer or the focus (by `partKey` / `seamKey`). */
  selectedKey: string | null
  hoverKey: string | null
  onHover: (key: string | null) => void
  onSelect: (key: string) => void
  /** A part dropped at a place of the list. */
  onMoveTo: (id: string, to: number) => void
  /** Alt+arrow on a focused part: one place earlier (-1) or later (+1). */
  onMoveBy: (id: string, delta: -1 | 1) => void
  /** Delete or Backspace on a focused part. */
  onDelete: (id: string) => void
}

export default function PartsRing({ model, size, selectedKey, hoverKey, onHover, onSelect, onMoveTo, onMoveBy, onDelete }: PartsRingProps) {
  const uid = useId().replace(/[^A-Za-z0-9]/g, '')
  const svgRef = useRef<SVGSVGElement>(null)
  const press = useRef<{ index: number; x: number; y: number } | null>(null)
  const [drag, setDrag] = useState<{ index: number; target: number; x: number; y: number } | null>(null)
  const box = size + 2 * RING_LABEL_ROOM
  const height = box - 2 * VERTICAL_CROP
  const m = { ...ringMeasures(size), c: box / 2 }
  const { c, rOut, rIn, rMid, rLabel, gap } = m
  // the centres of the fields of the seams stand on a circle outside the band
  const labelR = rLabel + 10
  const n = model.arcs.length
  const screen = (fromTop: number) => fromTop - Math.PI / 2
  const fontPx = Math.min(15, Math.max(10, size * 0.04))
  // along the ring the clasp of a seam covers half its thickness to each side of the gap: the arrowhead of the arc before it and the name along the arc stay clear of it
  const claspRoom = (CLASP_THICK / 2 + 3) / rMid
  // the clasp of a seam lies across the band, centred on the gap: ONE definition of its box (the rotation to the seam is the element's own)
  const claspBox = (thick: number) => ({ x: -(rOut - rIn) / 2 - CLASP_OVERHANG, y: -thick / 2, width: rOut - rIn + 2 * CLASP_OVERHANG, height: thick })

  const pointerAngle = (e: PointerEvent) => {
    const r = svgRef.current!.getBoundingClientRect()
    return { angle: angleFromTop(e.clientX - (r.left + r.width / 2), e.clientY - (r.top + r.height / 2)), x: e.clientX - r.left, y: e.clientY - r.top }
  }
  const begin = (e: PointerEvent, index: number) => {
    if (e.button !== 0) return
    press.current = { index, x: e.clientX, y: e.clientY }
    svgRef.current?.setPointerCapture(e.pointerId)
  }
  const move = (e: PointerEvent) => {
    const p = press.current
    if (!p || (!drag && Math.hypot(e.clientX - p.x, e.clientY - p.y) < DRAG_PX)) return
    const at = pointerAngle(e)
    setDrag({ index: p.index, target: dropIndex(model, p.index, at.angle), x: at.x, y: at.y })
  }
  const end = (e: PointerEvent) => {
    const p = press.current
    press.current = null
    if (svgRef.current?.hasPointerCapture(e.pointerId)) svgRef.current.releasePointerCapture(e.pointerId)
    if (!p) return
    if (drag) {
      if (drag.target !== drag.index) onMoveTo(model.arcs[drag.index].id, drag.target)
      setDrag(null)
    } else onSelect(partKey(model.arcs[p.index].id))
  }
  const onPartKey = (id: string) => (e: KeyboardEvent) => {
    if (isActivationKey(e)) {
      e.preventDefault()
      onSelect(partKey(id))
    } else if ((e.key === 'Delete' || e.key === 'Backspace') && !e.altKey) {
      e.preventDefault()
      onDelete(id)
    } else if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      e.preventDefault()
      onMoveBy(id, e.key === 'ArrowLeft' ? -1 : 1)
    }
  }

  const labelled = model.seams.filter((s) => s.kind !== 'none')
  const labelPx = labelled.length <= 6 ? 18 : labelled.length <= 10 ? 15 : 13
  const fieldSize = labelled.map((s) => ({ w: Math.max(46, s.label.length * (labelPx * 0.6 + 2) + 18), h: labelPx + 12 }))
  const standAt = spreadLabels(labelled.map((s, k) => ({ angle: screen(s.angle), ...fieldSize[k] })), labelR)
  const labelIndex = new Map(labelled.map((s, k) => [s.afterId, k]))
  const dropAt = drag && drag.target !== drag.index ? screen(dropSeamAngle(model, drag.index, drag.target)) : null
  return (
    <div style={{ position: 'relative', width: box, height, flex: 'none' }}>
      <svg
        ref={svgRef}
        width={box}
        height={height}
        viewBox={`0 ${VERTICAL_CROP} ${box} ${height}`}
        role="group"
        aria-label={`Parts of the circle, ${n} in order, ${formatNumber(model.totalBp)} bp`}
        style={{ display: 'block', overflow: 'visible', touchAction: 'none', userSelect: 'none', cursor: drag ? 'grabbing' : undefined }}
        onPointerMove={move}
        onPointerUp={end}
        onPointerCancel={() => {
          press.current = null
          setDrag(null)
        }}
      >
        {model.arcs.map((a, i) => {
          const key = partKey(a.id)
          const selected = selectedKey === key
          const lifted = selected || hoverKey === key
          const dragged = drag?.index === i
          const a0 = screen(a.start) + gap
          const a1 = screen(a.end) - gap
          const arc = ringArcPath(m, a0, a1)
          const span = a1 - a0
          const pathId = `${uid}p${i}`
          // the name runs along the arc, with room kept for the arrowhead at the end the strand points to
          const pad = 0.08 + claspRoom
          const text = fitText(a.name, ringTextRoom(m, a0 + pad, a1 - pad, fontPx), 3)
          const tip = a.reversed ? a0 + claspRoom + 0.015 : a1 - claspRoom - 0.015
          const base = a.reversed ? a0 + claspRoom + 0.075 : a1 - claspRoom - 0.075
          const arrow = span > 0.2 + claspRoom ? `M ${ringPoint(m, rMid - 6, base).join(' ')} L ${ringPoint(m, rMid, tip).join(' ')} L ${ringPoint(m, rMid + 6, base).join(' ')} Z` : ''
          return (
            <g
              key={a.id}
              role="button"
              tabIndex={0}
              aria-label={`Part ${i + 1}: ${a.name}, ${formatNumber(a.bp)} bp${a.reversed ? ', reverse strand' : ''}`}
              aria-pressed={selected}
              style={{ cursor: drag ? 'grabbing' : 'grab', outline: 'none', opacity: dragged ? 0.35 : 1 }}
              onPointerDown={(e) => begin(e, i)}
              onKeyDown={onPartKey(a.id)}
              onMouseEnter={() => !drag && onHover(key)}
              onMouseLeave={() => !drag && onHover(null)}
              onFocus={() => onHover(key)}
              onBlur={() => onHover(null)}
            >
              <path d={arc.d} fill={lifted ? PART_FILL_LIFTED : PART_FILL} stroke={selected ? '#ffffff' : lifted ? 'rgba(255,255,255,0.9)' : 'none'} strokeWidth={selected ? 2.6 : lifted ? 1.8 : 1} />
              {text && (
                <>
                  <path id={pathId} d={ringTextRun(m, a0 + pad, a1 - pad)} fill="none" />
                  <text fontSize={fontPx} fill="#fff" dominantBaseline="central" style={{ pointerEvents: 'none', fontWeight: 600 }}>
                    <textPath href={`#${pathId}`} startOffset="50%" textAnchor="middle">
                      {text}
                    </textPath>
                  </text>
                </>
              )}
              {arrow && <path d={arrow} fill="rgba(255,255,255,0.88)" style={{ pointerEvents: 'none' }} />}
            </g>
          )
        })}
        {model.seams.map((s) => {
          const a = screen(s.angle)
          if (s.kind === 'none') {
            // no junction here (the part after it is carried): a small grey clasp across the gap, nothing to name
            const [px, py] = ringPoint(m, rMid, a)
            return <rect key={s.afterId} {...claspBox(CLASP_QUIET_THICK)} rx={2.5} fill={JUNCTION_PILL.fill} stroke={CHROME_MUTED} strokeWidth={1.3} transform={`translate(${px} ${py}) rotate(${(a * 180) / Math.PI})`} style={{ pointerEvents: 'none' }} />
          }
          const k = labelIndex.get(s.afterId) ?? 0
          const [lx, ly] = ringPoint(m, labelR, standAt[k])
          const [dx, dy] = ringPoint(m, rOut + CLASP_OVERHANG, a)
          const { w, h } = fieldSize[k]
          const key = seamKey(s.afterId)
          const selected = selectedKey === key
          const lifted = selected || hoverKey === key
          const stroke = selected || lifted ? JUNCTION_PILL.strokeActive : s.chosen ? CHOSEN_COLOR : JUNCTION_PILL.stroke
          return (
            <g
              key={s.afterId}
              role="button"
              tabIndex={0}
              aria-label={`Junction after ${model.arcs[s.afterIndex].name}: ${s.label}${s.chosen ? ', chosen' : ''}`}
              aria-pressed={selected}
              style={{ cursor: 'pointer', outline: 'none' }}
              onClick={() => onSelect(key)}
              onKeyDown={(e) => isActivationKey(e) && (e.preventDefault(), onSelect(key))}
              onMouseEnter={drag ? undefined : () => onHover(key)}
              onMouseLeave={drag ? undefined : () => onHover(null)}
              onFocus={() => onHover(key)}
              onBlur={() => onHover(null)}
            >
              {/* the line from the seam on the band to its field; the field is drawn over its end */}
              <line x1={dx} y1={dy} x2={lx} y2={ly} stroke={lifted ? JUNCTION_PILL.strokeActive : '#aeb8c6'} strokeWidth={1.8} />
              <rect
                data-junction-ring-clasp={s.afterIndex}
                {...claspBox(CLASP_THICK)}
                rx={3}
                fill={lifted ? JUNCTION_PILL.fillLifted : JUNCTION_PILL.fill}
                stroke={selected || lifted ? JUNCTION_PILL.strokeActive : '#ffffff'}
                strokeWidth={selected ? 2.4 : 1.8}
                transform={`translate(${ringPoint(m, rMid, a).join(' ')}) rotate(${(a * 180) / Math.PI})`}
              />
              <rect
                data-junction-ring-pill={s.afterIndex}
                x={lx - w / 2}
                y={ly - h / 2}
                width={w}
                height={h}
                rx={6}
                fill={lifted ? JUNCTION_PILL.fillLifted : JUNCTION_PILL.fill}
                stroke={stroke}
                strokeWidth={selected ? 2.4 : 1.6}
              />
              <text x={lx} y={ly} fontSize={labelPx} fill={s.chosen ? CHOSEN_COLOR : JUNCTION_PILL.text} textAnchor="middle" dominantBaseline="central" style={{ fontFamily: JUNCTION_PILL.mono, fontWeight: 700, letterSpacing: 2, pointerEvents: 'none' }} textDecoration={s.chosen ? 'underline' : undefined}>
                {s.label}
              </text>
            </g>
          )
        })}
        {dropAt !== null && (
          <g style={{ pointerEvents: 'none' }}>
            <line x1={ringPoint(m, rIn - 10, dropAt)[0]} y1={ringPoint(m, rIn - 10, dropAt)[1]} x2={ringPoint(m, rOut + 12, dropAt)[0]} y2={ringPoint(m, rOut + 12, dropAt)[1]} stroke="#ffffff" strokeWidth={3} strokeLinecap="round" />
          </g>
        )}
        <text x={c} y={c - size * 0.025} fontSize={Math.min(46, size * 0.12)} fill={CHROME_TEXT} textAnchor="middle" dominantBaseline="central" style={{ fontWeight: 700, pointerEvents: 'none' }}>
          {n}
        </text>
        <text x={c} y={c + size * 0.06} fontSize={Math.min(15, Math.max(10, size * 0.045))} fill={CHROME_MUTED} textAnchor="middle" dominantBaseline="central" style={{ pointerEvents: 'none' }}>
          {n === 1 ? 'part' : 'parts'}
        </text>
        <text x={c} y={c + size * 0.115} fontSize={Math.min(13, Math.max(10, size * 0.04))} fill={CHROME_MUTED} textAnchor="middle" dominantBaseline="central" style={{ pointerEvents: 'none' }}>
          {formatNumber(model.totalBp)} bp
        </text>
      </svg>
      {drag && (
        // the name of the part that is being moved, beside the pointer
        <div style={{ position: 'absolute', left: drag.x + 14, top: drag.y + 12, pointerEvents: 'none', background: '#1b2029', border: '1px solid rgba(255,255,255,0.3)', borderRadius: 4, padding: '2px 8px', fontSize: 12, color: CHROME_TEXT, whiteSpace: 'nowrap' }}>
          {model.arcs[drag.index].name}
        </div>
      )}
    </div>
  )
}
