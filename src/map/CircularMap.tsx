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
import { shapeKindFor, ringThicknessForShape, ringOffsetForThickness, fitLabel, cutsiteColor } from './shapes'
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
  RING_ELBOW_OFFSET,
  RING_LABEL_OFFSET,
  buildTicks,
  inkOn,
  packRadialCallouts,
  pointsToPath,
  polar,
} from './ringTrackLayout'
import { CutCalloutPill, MAP_INK, n2, pillSpecForMarker } from './mapCutCallouts'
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
  // Fit radius: reserve room for outward feature rings and (when cut sites are shown) two-column callout pills.
  const usePillCallouts = clustered.length > 0 && clustered.length <= 24
  const ringsThickness = Math.max(rowCount, 1) * (RING_H + RING_GAP) + BACKBONE_GAP
  const sideReserve = usePillCallouts ? Math.min(110, Math.max(64, w * 0.16)) : 16
  const fitRadius = Math.max(24, Math.min(w / 2 - ringsThickness - sideReserve, h / 2 - ringsThickness - 26))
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
      return { cluster, angle: ((raw % TAU) + TAU) % TAU, clockAngle: (cluster.position / seqLen) * TAU + rotation }
    })
    .sort((a, b) => a.angle - b.angle)
  // Packed along the label circle for dense genome displays (>24 cut sites); for <=24 cut sites
  // we use the unified anti-collision two-column callout pills shared with the Digest vector map.
  const cutTiers = usePillCallouts
    ? []
    : circularLabelTiers(
        cutClusters.map(({ cluster, angle }) => ({ angle, text: cluster.label })),
        cutLabelR,
        CUT_FONT_SIZE,
        CUT_LABEL_TIERS,
      )

  // Precision double-hairline backbone graduation (major + minor ticks + origin triangle, unified with PlasmidMapView).
  const tickSet = buildTicks(seqLen, (TAU * backboneR) / seqLen, 48, 5, false)
  let minorTickD = ''
  let majorTickD = ''
  for (const t of tickSet.minor) {
    const a = (t / seqLen) * TAU + rotation
    const p0 = polar(cx, cy, backboneR, a)
    const p1 = polar(cx, cy, backboneR - 3.5, a)
    minorTickD += `M${n2(p0.x)} ${n2(p0.y)}L${n2(p1.x)} ${n2(p1.y)}`
  }
  for (const t of tickSet.major) {
    if (t === 0) continue
    const a = (t / seqLen) * TAU + rotation
    const p0 = polar(cx, cy, backboneR, a)
    const p1 = polar(cx, cy, backboneR - 6.5, a)
    majorTickD += `M${n2(p0.x)} ${n2(p0.y)}L${n2(p1.x)} ${n2(p1.y)}`
  }
  const aOrigin = rotation
  const originWedge = 3.4 / Math.max(10, backboneR)
  const originD = `${pointsToPath([
    polar(cx, cy, backboneR - 4, aOrigin),
    polar(cx, cy, backboneR - 10, aOrigin + originWedge),
    polar(cx, cy, backboneR - 10, aOrigin - originWedge),
  ])}Z`

  // Clean straight cut lines + non-overlapping callout pills (only enzyme name + optional ×N count).
  const rTracksOuter = ringInner(Math.max(rowCount, 1)) - RING_GAP
  const rCutEnd = rTracksOuter + 6
  const pillMaxW = Math.max(64, sideReserve - 10)
  const pillSpecs = usePillCallouts
    ? cutClusters.map(({ cluster }) => pillSpecForMarker({ label: cluster.label, count: cluster.cuts }, pillMaxW))
    : []
  const packedCallouts = usePillCallouts
    ? packRadialCallouts(
        cutClusters.map(({ cluster, clockAngle }, i) => ({
          id: cluster.id,
          angle: clockAngle,
          width: pillSpecs[i]?.width ?? 0,
        })),
        {
          cx,
          cy,
          rPinTip: rCutEnd,
          rElbow: rTracksOuter + RING_ELBOW_OFFSET,
          rLabel: rTracksOuter + RING_LABEL_OFFSET,
          viewWidth: w,
          viewHeight: h,
          padX: 6,
          padY: 6,
          slotHeight: 16,
          minSlotHeight: 12.5,
        },
      )
    : null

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
        {/* Precision double-hairline backbone ring + graduation + origin triangle (unified with PlasmidMapView). */}
        <g pointerEvents="none" fill="none">
          <circle cx={cx} cy={cy} r={Math.max(4, backboneR - 3.5)} stroke={MAP_INK.hairDim} strokeWidth={1} />
          <circle cx={cx} cy={cy} r={backboneR} stroke={MAP_INK.hair} strokeWidth={1.2} />
          {minorTickD ? <path d={minorTickD} stroke={MAP_INK.hairDim} strokeWidth={1} /> : null}
          {majorTickD ? <path d={majorTickD} stroke={MAP_INK.hair} strokeWidth={1} /> : null}
          <path d={originD} fill={MAP_INK.line} />
          {backboneR >= 74 &&
            tickSet.major.map((bp) => {
              if (bp > 0 && seqLen - bp < tickSet.step * 0.55) return null
              const a = (bp / seqLen) * TAU + rotation
              const lp = polar(cx, cy, backboneR - 16, a)
              return (
                <text
                  key={bp}
                  x={n2(lp.x)}
                  y={n2(lp.y)}
                  fill={MAP_INK.muted}
                  fillOpacity={0.8}
                  fontSize={9}
                  textAnchor="middle"
                  dominantBaseline="middle"
                  style={{ fontVariantNumeric: 'tabular-nums' }}
                >
                  {formatNumber(Math.round(bp))}
                </text>
              )
            })}
        </g>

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

        {/* Feature/primer rings + high-contrast curved feature names. */}
        {annotations.map((ann, i) => {
          const inner = ringInner(rows[i])
          const a0 = bpToAngle(ann.start, seqLen, rotation)
          const a1 = bpToAngle(arcEndBp(ann, seqLen), seqLen, rotation)
          const kind = shapeKindFor(ann)
          const thickness = ringThicknessForShape(kind, RING_H)
          const rInner = inner + ringOffsetForThickness(RING_H, thickness)
          const rMid = inner + RING_H / 2
          const arcLen = rMid * (a1 - a0)
          const label = ann.name ? fitLabel(ann.name, arcLen) : ''
          const textId = `${uid}-arc-${i}`
          const arc = label ? arcPathForText(cx, cy, rMid, a0, a1) : null
          const ink = inkOn(ann.color)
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
                fillOpacity={0.92}
                stroke="rgba(255,255,255,0.22)"
                strokeWidth={0.7}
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
                    fill={ink.fill}
                    stroke={ink.halo ? MAP_INK.kerf : 'none'}
                    strokeWidth={ink.halo ? 2 : 0}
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

        {/* Unified restriction cut sites: clean straight line through the ring + non-overlapping enzyme pills
            (falls back to radial tiers when >24 cut sites are displayed on a large genome). */}
        {usePillCallouts && packedCallouts ? (
          <>
            {cutClusters.map(({ cluster, clockAngle }) => {
              const color = cutsiteColor(cluster.cuts)
              const pIn = polar(cx, cy, backboneR - 6, clockAngle)
              const pOut = polar(cx, cy, rCutEnd, clockAngle)
              return (
                <g key={cluster.id} pointerEvents="none">
                  <line x1={n2(pIn.x)} y1={n2(pIn.y)} x2={n2(pOut.x)} y2={n2(pOut.y)} stroke={MAP_INK.kerf} strokeWidth={2.8} strokeLinecap="round" />
                  <line x1={n2(pIn.x)} y1={n2(pIn.y)} x2={n2(pOut.x)} y2={n2(pOut.y)} stroke={color} strokeWidth={1.35} strokeLinecap="round" />
                </g>
              )
            })}
            {packedCallouts.callouts.map((c) => {
              const idx = cutClusters.findIndex((x) => x.cluster.id === c.id)
              if (idx < 0) return null
              const color = cutsiteColor(cutClusters[idx]!.cluster.cuts)
              const d = pointsToPath(c.leader)
              return (
                <g key={`ld-${c.id}`} pointerEvents="none" fill="none" strokeLinejoin="round">
                  <path d={d} stroke={MAP_INK.kerf} strokeWidth={2.6} opacity={0.9} />
                  <path d={d} stroke={color} strokeOpacity={0.72} strokeWidth={1.1} />
                </g>
              )
            })}
            {packedCallouts.callouts.map((c) => {
              const idx = cutClusters.findIndex((x) => x.cluster.id === c.id)
              if (idx < 0) return null
              const { cluster } = cutClusters[idx]!
              const spec = pillSpecs[idx]!
              return (
                <CutCalloutPill
                  key={`pl-${c.id}`}
                  x0={c.x0}
                  y={c.y}
                  height={packedCallouts.slotHeight - 2}
                  spec={spec}
                  color={cutsiteColor(cluster.cuts)}
                  title={cutsiteTitle(cluster)}
                />
              )
            })}
          </>
        ) : (
          cutClusters.map(({ cluster, angle }, i) => {
            const tier = cutTiers[i] ?? 0
            const rOut = cutTickR + 9
            const rLabel = cutLabelR + tier * CUT_TIER_HEIGHT
            const p0 = pointOnCircle(cx, cy, cutTickR, angle)
            const p1 = pointOnCircle(cx, cy, rOut, angle)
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
                  <title>{cutsiteTitle(cluster)}</title>
                  {cluster.label}
                </text>
              </g>
            )
          })
        )}

        {/* Center caption: length. */}
        <text
          x={cx}
          y={cy}
          fill={MAP_INK.muted}
          fontSize={13}
          fontWeight={500}
          textAnchor="middle"
          dominantBaseline="middle"
          style={{ fontVariantNumeric: 'tabular-nums' }}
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
  background: MAP_INK.bg,
  position: 'relative',
  userSelect: 'none',
}
