// BL-11 — custom CIRCULAR (plasmid) map (replaces OVE's Circular Map panel).
//
// One lane of features/primers greedy-stacked into concentric rings (ring count
// = deepest stack). Continuous Ctrl+wheel zoom grows the plasmid gradually and
// stays centered; wheel rotates the map with the step capped so no arc is
// skipped; drag pans a zoomed-in ring. Hover shows a cursor-anchored tooltip on
// the arc itself; click selects the feature range in OVE. Feature NAMES are drawn
// curving inside the feature band (#20 / three-maps parity, a project rule), truncated
// to what the arc can hold.
import { useId, useMemo, useRef, useState } from 'react'
import { formatBp, formatNumber } from '../util/formatNumber'
import { useDragGesture } from '../util/useDragGesture'
import { useElementSize } from './useElementSize'
import { useMapModel } from './useMapModel'
import { useSequenceData } from './useMapData'
import { type MapAnnotation } from './annotations'
import {
  TAU,
  arcPathForText,
  bpToAngle,
  circleDragSelection,
  clamp,
  describeAnnularSector,
  describeDirectionalAnnularSector,
  describeBidirectionalAnnularSector,
  pointOnCircle,
} from './geometry'
import { annotationMouseProps, selectionDragEnded } from './mapInteraction'
import { setMapSelection } from './selection'
import { useNonPassiveWheel } from './useNonPassiveWheel'
import { useEditorName } from '../editor/editorNameContext'
import { shapeKindFor, ringThicknessForShape, ringOffsetForThickness, fitLabel, cutsiteColor, ringTickStep } from './shapes'
import { HoverTooltip, useHoverStore } from './FeatureTooltip'
import {
  clusterCutsites,
  circularLabelTiers,
  cutsiteTitle,
  CUT_FONT_SIZE,
  CUT_LABEL_TIERS,
  CUT_TIER_HEIGHT,
} from './cutsiteLabels'
import {
  CIRC_ZOOM_K,
  CIRC_ZOOM_MAX,
  CIRC_ZOOM_MIN,
  ROTATE_K,
} from './mapConstants'

const RING_H = 12
const RING_GAP = 3
const BACKBONE_GAP = 14 // radial gap between backbone and first feature ring
const MAX_ROTATE_PER_EVENT = TAU / 20 // cap so wheel rotation never skips an arc

// End bp used for the arc's far edge, unrolled past the origin for wrapping
// features so the annular sector is drawn the correct (long) way around.
function arcEndBp(a: MapAnnotation, seqLen: number): number {
  return a.wraps ? a.end + 1 + seqLen : a.end + 1
}

export default function CircularMap() {
  const startDrag = useDragGesture()
  const editorName = useEditorName()
  const uid = useId() // collision-free <textPath> id prefix (several maps can mount at once)
  const [ref, size] = useElementSize<HTMLDivElement>()
  // Shared map data pipeline — identical filtering/stacking as LinearMap.
  const { seqLen, selection, annotations, rows, rowCount, cutsites } = useMapModel()
  // the topology decides whether a drag may run across the origin (circleDragSelection)
  const isCircular = !!useSequenceData()?.circular

  const [zoom, setZoom] = useState(1)
  const [rotation, setRotation] = useState(0)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  // Hover lives in a store outside the map, so moving over an annotation does not re-render the map (04.11.2026).
  const hoverStore = useHoverStore()
  const setHover = hoverStore.set
  const drag = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null)

  // BL-21: non-passive native wheel listener so Ctrl+wheel zooms the MAP, not the browser.
  // The returned ref is assigned the latest onWheel below (after geometry is computed).
  const onWheelRef = useNonPassiveWheel(ref, [ref, seqLen])
  // Grouping the cut sites does not depend on rotation or zoom: once per cut-site set, not per wheel step (04.11.2026).
  const clustered = useMemo(() => clusterCutsites(cutsites), [cutsites])

  if (seqLen <= 0) return (
    // An empty construct ("New sequence") drew a black panel with no word, read as "the map hangs"
    // (newcomer audit 2026-10-10). Both maps say the same.
    <div ref={ref} style={{ ...panelStyle, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <span style={{ color: '#94a3b8', fontSize: 13 }}>No sequence yet.</span>
    </div>
  )

  const w = size.width
  const h = size.height
  const cx = w / 2 + pan.x
  const cy = h / 2 + pan.y
  // Fit radius: leave room for the outward feature rings.
  const ringsThickness = Math.max(rowCount, 1) * (RING_H + RING_GAP) + BACKBONE_GAP
  const fitRadius = Math.max(20, Math.min(w, h) / 2 - ringsThickness - 16)
  const backboneR = fitRadius * zoom

  const onWheel = (e: WheelEvent) => {
    e.preventDefault()
    if (e.ctrlKey || e.metaKey) {
      // Zoom feel (BL-11): steps FINER near the overview end (z≈MIN), full strength when
      // zoomed in, so the plasmid grows gradually. t=0 fully-out … 1 fully-in.
      const t = (zoom - CIRC_ZOOM_MIN) / (CIRC_ZOOM_MAX - CIRC_ZOOM_MIN)
      const k = CIRC_ZOOM_K * (0.35 + 0.65 * t)
      const newZoom = clamp(zoom * Math.exp(-e.deltaY * k), CIRC_ZOOM_MIN, CIRC_ZOOM_MAX)
      const f = newZoom / zoom
      if (f !== 1) {
        // FB-3: zoom TOWARD the cursor — shift pan so the point under the mouse stays put.
        // (screen offset from center scales by f; compensate center by offset*(1-f).)
        const rect = ref.current?.getBoundingClientRect()
        const mx = e.clientX - (rect?.left ?? 0)
        const my = e.clientY - (rect?.top ?? 0)
        setPan((p) => ({
          x: p.x + (mx - (w / 2 + p.x)) * (1 - f),
          y: p.y + (my - (h / 2 + p.y)) * (1 - f),
        }))
        setZoom(newZoom)
      }
    } else {
      const raw = e.deltaY * ROTATE_K
      const step = clamp(raw, -MAX_ROTATE_PER_EVENT, MAX_ROTATE_PER_EVENT)
      setRotation((r) => r + step)
    }
  }
  onWheelRef.current = onWheel

  // issue #18 (option B): pressing down ON the ring band (backbone + feature rings) starts a
  // SELECT-drag along the circle; pressing down elsewhere (the empty center / outside the
  // rings) PANS as before. So "feature or ring under the cursor → select, otherwise move".
  const onMouseDown = (e: React.MouseEvent) => {
    const rect = ref.current?.getBoundingClientRect()
    if (rect && e.button === 0) {
      const mx = e.clientX - rect.left
      const my = e.clientY - rect.top
      const r = Math.hypot(mx - cx, my - cy)
      const outerRingR = backboneR + BACKBONE_GAP + Math.max(rowCount, 1) * (RING_H + RING_GAP)
      const onRing = r >= backboneR - 10 && r <= outerRingR + 10
      if (onRing) {
        const angleAt = (px: number, py: number) => Math.atan2(py - cy, px - cx)
        const bpAt = (ang: number) => {
          const bp = (((ang + Math.PI / 2 - rotation) / TAU) * seqLen) % seqLen
          return Math.max(0, Math.min(seqLen - 1, Math.round(((bp % seqLen) + seqLen) % seqLen)))
        }
        const startBp = bpAt(angleAt(mx, my))
        let prev = angleAt(mx, my)
        let acc = 0 // signed angular travel so a drag ACROSS the origin selects the traced arc
        let moved = false
        // Angular travel is read off the raw event, not the dx/dy the gesture reports — a drag
        // around a circle is not a linear displacement.
        startDrag(e, {
          onMove: (_dx, _dy, ev) => {
            const cur = angleAt(ev.clientX - rect.left, ev.clientY - rect.top)
            let d = cur - prev
            if (d > Math.PI) d -= TAU
            else if (d < -Math.PI) d += TAU
            acc = clamp(acc + d, -TAU, TAU)
            prev = cur
            if (!moved && Math.abs(acc) < 0.008) return
            moved = true
            // OVE reads start>end as an origin-wrapping selection, so the endpoints in travel order
            // (CW start→end, CCW end→start) select exactly the traced arc; a whole turn is everything.
            const range = circleDragSelection(startBp, acc, seqLen, isCircular)
            setMapSelection(range.start, range.end, editorName)
          },
          // The release is followed by a click on whatever lies under the pointer; after a drag that
          // click must not select the whole feature (mapInteraction.selectionDragEnded).
          onEnd: () => {
            if (moved) selectionDragEnded()
          },
        })
        return
      }
    }
    drag.current = { x: e.clientX, y: e.clientY, panX: pan.x, panY: pan.y }
  }
  const onMouseMove = (e: React.MouseEvent) => {
    if (!drag.current) return
    setPan({
      x: drag.current.panX + (e.clientX - drag.current.x),
      y: drag.current.panY + (e.clientY - drag.current.y),
    })
  }
  const endDrag = () => {
    drag.current = null
  }

  const ringInner = (row: number) => backboneR + BACKBONE_GAP + row * (RING_H + RING_GAP)

  // #71: one label per cut POSITION rather than per enzyme, named off the lab's kit sheet, then
  // pushed outward in tiers where neighbours would overprint. Same shared layer as the linear map
  //; only the axis differs — here it is ARC LENGTH along the label circle, so the
  // same greedy packing applies. Sorted by ANGLE, not by bp, because rotation moves the seam.
  const cutTickR = ringInner(Math.max(rowCount, 1)) + 6
  const cutLabelR = cutTickR + 12
  const cutClusters = clustered
    .map((cluster) => {
      const raw = bpToAngle(cluster.position, seqLen, rotation)
      const TAU = Math.PI * 2
      return { cluster, angle: ((raw % TAU) + TAU) % TAU }
    })
    .sort((a, b) => a.angle - b.angle)
  // Packed along the label circle, with the room each name needs where it stands (its width near 12
  // and 6 o'clock, its line height near 3 and 9) and with no seam (cutsiteLabels.circularLabelTiers).
  const cutTiers = circularLabelTiers(
    cutClusters.map(({ cluster, angle }) => ({ angle, text: cluster.label })),
    cutLabelR,
    CUT_FONT_SIZE,
    CUT_LABEL_TIERS,
  )

  // Backbone tick marks at ROUND positions (`ringTickStep`: 1-2-5 steps, at most 12 labels).
  // Twelve equal divisions printed 373, 746, 1,119 … on a 4,477 bp plasmid, which read as random
  // (newcomer audit 2026-10-10). A last tick crowding the origin is dropped.
  const tickStep = ringTickStep(seqLen)
  const ticks: number[] = []
  for (let t = 0; t < seqLen - tickStep * 0.4; t += tickStep) ticks.push(t)

  return (
    <div
      ref={ref}
      style={panelStyle}
      onMouseDown={onMouseDown}
      onMouseMove={onMouseMove}
      onMouseUp={endDrag}
      onMouseLeave={() => {
        endDrag()
        setHover(null)
      }}
    >
      <svg data-map="circular" width={w} height={h} style={{ display: 'block' }}>
        {/* Backbone ring. */}
        <circle
          cx={cx}
          cy={cy}
          r={backboneR}
          fill="none"
          stroke="rgba(255,255,255,0.35)"
          strokeWidth={2}
        />
        {/* Ticks. */}
        {ticks.map((bp) => {
          const ang = bpToAngle(bp, seqLen, rotation)
          const p0 = pointOnCircle(cx, cy, backboneR - 4, ang)
          const p1 = pointOnCircle(cx, cy, backboneR + 4, ang)
          const lp = pointOnCircle(cx, cy, backboneR - 14, ang)
          return (
            <g key={bp}>
              <line x1={p0.x} y1={p0.y} x2={p1.x} y2={p1.y} stroke="rgba(255,255,255,0.4)" />
              <text
                x={lp.x}
                y={lp.y}
                fill="rgba(255,255,255,0.5)"
                fontSize={9}
                textAnchor="middle"
                dominantBaseline="middle"
              >
                {formatNumber(bp)}
              </text>
            </g>
          )
        })}

        {/* Selection band across all rings. */}
        {selection && selection.start >= 0 && selection.end >= 0 && (
          <path
            d={describeAnnularSector(
              cx,
              cy,
              backboneR - 6,
              ringInner(Math.max(rowCount, 1)) + 6,
              bpToAngle(selection.start, seqLen, rotation),
              bpToAngle(
                selection.end >= selection.start ? selection.end + 1 : selection.end + 1 + seqLen,
                seqLen,
                rotation,
              ),
            )}
            fill="rgba(120,170,255,0.16)"
            stroke="rgba(120,170,255,0.5)"
            strokeWidth={1}
          />
        )}

        {/* Feature/primer rings + the feature NAME curving inside the band (#20 / a project rule:
            same in-feature label as the linear + sequence maps), truncated to arc length. */}
        {annotations.map((ann, i) => {
          const inner = ringInner(rows[i])
          const a0 = bpToAngle(ann.start, seqLen, rotation)
          const a1 = bpToAngle(arcEndBp(ann, seqLen), seqLen, rotation)
          // Per-type thickness: block-arrow fills the ring; thin variants
          // (source line, primer bar) are thinner arcs centered in the band.
          const kind = shapeKindFor(ann)
          const thickness = ringThicknessForShape(kind, RING_H)
          const rInner = inner + ringOffsetForThickness(RING_H, thickness)
          const rMid = inner + RING_H / 2 // band centerline — where the curved label sits
          // Truncate the name to what the arc at rMid can hold (arc length = r * angle).
          const arcLen = rMid * (a1 - a0)
          const label = ann.name ? fitLabel(ann.name, arcLen) : ''
          const textId = `${uid}-arc-${i}`
          const arc = label ? arcPathForText(cx, cy, rMid, a0, a1) : null
          // issue #43: give primers/features a directional arrowhead like the linear + sequence
          // maps. The thin `source` line stays a plain centered arc.
          // issue #88: the three orientation states, from the shared model so the linear map and
          // the Sequence Map draw the same thing. A `source` line stays a plain arc.
          const body =
            kind === 'thin-line' || ann.directionality === 'none'
              ? describeAnnularSector(cx, cy, rInner, rInner + thickness, a0, a1)
              : ann.directionality === 'bi'
                ? describeBidirectionalAnnularSector(cx, cy, rInner, rInner + thickness, a0, a1, 8)
                : describeDirectionalAnnularSector(
                    cx,
                    cy,
                    rInner,
                    rInner + thickness,
                    a0,
                    a1,
                    ann.forward,
                    8,
                  )
          return (
            <g key={ann.id}>
              <path
                d={body}
                fill={ann.color}
                stroke="rgba(0,0,0,0.4)"
                strokeWidth={0.5}
                style={{ cursor: 'pointer' }}
                {...annotationMouseProps(ann, editorName, setHover)}
              />
              {arc && (
                <>
                  <defs>
                    <path id={textId} d={arc.d} />
                  </defs>
                  <text
                    fontSize={Math.min(11, RING_H - 2)}
                    fontWeight={600}
                    fill="#fff"
                    stroke="rgba(0,0,0,0.55)"
                    strokeWidth={2}
                    paintOrder="stroke"
                    dominantBaseline="middle"
                    style={{ pointerEvents: 'none' }}
                  >
                    <textPath href={`#${textId}`} startOffset="50%" textAnchor="middle">
                      {label}
                    </textPath>
                  </text>
                </>
              )}
            </g>
          )
        })}

        {/* FB-39: restriction cut sites — a short radial tick just outside the outermost ring
            at the cut position, with the enzyme name beyond it. Colour by cut multiplicity,
            matching the Sequence Map's displayed set. */}
        {cutClusters.map(({ cluster, angle }, i) => {
          const tier = cutTiers[i] ?? 0
          const rOut = cutTickR + 9
          const rLabel = cutLabelR + tier * CUT_TIER_HEIGHT
          const p0 = pointOnCircle(cx, cy, cutTickR, angle)
          const p1 = pointOnCircle(cx, cy, rOut, angle)
          // A label pushed outward needs its own tick extended, or it reads as belonging to the
          // neighbour it was moved away from.
          const pLead = pointOnCircle(cx, cy, rLabel - 3, angle)
          const lp = pointOnCircle(cx, cy, rLabel, angle)
          const color = cutsiteColor(cluster.cuts)
          return (
            <g key={cluster.id}>
              <line x1={p0.x} y1={p0.y} x2={p1.x} y2={p1.y} stroke={color} strokeWidth={1.5} style={{ pointerEvents: 'none' }} />
              {tier > 0 && (
                <line
                  x1={p1.x}
                  y1={p1.y}
                  x2={pLead.x}
                  y2={pLead.y}
                  stroke={color}
                  strokeWidth={0.75}
                  opacity={0.45}
                  style={{ pointerEvents: 'none' }}
                />
              )}
              <text
                x={lp.x}
                y={lp.y}
                fill={color}
                fontSize={CUT_FONT_SIZE}
                textAnchor={lp.x >= cx ? 'start' : 'end'}
                dominantBaseline="middle"
              >
                {/* The "+n" is a truncation, so the hidden names must stay reachable. */}
                <title>{cutsiteTitle(cluster)}</title>
                {cluster.label}
              </text>
            </g>
          )
        })}

        {/* Center caption: length. */}
        <text
          x={cx}
          y={cy}
          fill="rgba(255,255,255,0.6)"
          fontSize={13}
          textAnchor="middle"
          dominantBaseline="middle"
        >
          {formatBp(seqLen)}
        </text>
      </svg>
      <HoverTooltip store={hoverStore} />
    </div>
  )
}

const panelStyle: React.CSSProperties = {
  width: '100%',
  height: '100%',
  overflow: 'hidden',
  background: '#151a21',
  position: 'relative',
  userSelect: 'none',
}
