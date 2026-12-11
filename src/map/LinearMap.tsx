// BL-11 — custom LINEAR map (replaces OVE's "rail"/Linear Map panel).
//
// One lane: every feature/primer greedy-stacked into rows (lane height = deepest
// stack). Continuous cursor-anchored zoom (Ctrl+wheel), scroll to pan with the
// step capped to the visible span so every base is reachable. Hovering a feature
// shows a cursor-anchored tooltip; clicking it selects its range in OVE.
import { useEffect, useMemo, useRef, useState } from 'react'
import { formatNumber } from '../util/formatNumber'
import { useDragGesture } from '../util/useDragGesture'
import { useElementSize } from './useElementSize'
import { useMapModel } from './useMapModel'
import {
  bpToX,
  xToBp,
  clampViewStart,
  fitPxPerBp,
  visibleBpSpan,
  zoomLinear,
  type LinearView,
} from './geometry'
import {
  annotationPath,
  splitAcrossOrigin,
  niceTickStep,
  shapeKindFor,
  thinLinePath,
  fitLabel,
  cutsiteColor,
  LABEL_CHAR_PX,
} from './shapes'
import { annotationMouseProps, selectionDragEnded } from './mapInteraction'
import { setMapSelection } from './selection'
import { useNonPassiveWheel } from './useNonPassiveWheel'
import { useEditorName } from '../editor/editorNameContext'
import { HoverTooltip, useHoverStore, type HoverState } from './FeatureTooltip'
import { ZOOM_K, LINEAR_MAX_PX_PER_BP } from './mapConstants'
import {
  clusterCutsites,
  assignLabelTiers,
  labelWidth,
  cutsiteTitle,
  CUT_FONT_SIZE,
  CUT_LABEL_TIERS,
  CUT_TIER_HEIGHT,
  type CutsiteCluster,
} from './cutsiteLabels'
import type { MapAnnotation } from './annotations'
import { inkOn } from './ringTrackLayout'
import { MAP_INK } from './mapCutCallouts'

const ROW_HEIGHT = 18
const ROW_GAP = 4
const LANE_TOP = 54 // room for the ruler above the lane
const HEAD_PX = 7

export default function LinearMap() {
  const startDrag = useDragGesture()
  const editorName = useEditorName()
  const [ref, size] = useElementSize<HTMLDivElement>()
  // Shared map data pipeline — identical filtering/stacking as CircularMap.
  const { seqLen, selection, annotations, rows, rowCount, cutsites } = useMapModel()

  // View state: leftmost bp + zoom (pxPerBp). Width comes from the measured size.
  const [viewStartBp, setViewStartBp] = useState(0)
  const [pxPerBp, setPxPerBp] = useState(1)
  const fitWidth = useRef(0)
  const fittedLen = useRef(0)

  // Fit on a fresh load and on a resize. A change of LENGTH alone (an edit: one inserted or deleted base) keeps the zoom and the
  // position and only clamps them to the new molecule; refitting there threw the user out of a zoomed-in view on every edit
  // (whole-app review, map-10).
  useEffect(() => {
    if (seqLen <= 0 || size.width <= 0) return
    if (fitWidth.current === size.width && fittedLen.current === seqLen) return
    const fit = fitPxPerBp(seqLen, size.width)
    if (fitWidth.current === size.width && fittedLen.current > 0) {
      fittedLen.current = seqLen
      const px = Math.max(pxPerBp, fit)
      setPxPerBp(px)
      setViewStartBp((v) => clampViewStart(v, { widthPx: size.width, pxPerBp: px }, seqLen))
      return
    }
    fitWidth.current = size.width
    fittedLen.current = seqLen
    setPxPerBp(fit)
    setViewStartBp(clampViewStart(0, { widthPx: size.width, pxPerBp: fit }, seqLen))
    // pxPerBp is read, not followed: zooming must not refit
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seqLen, size.width])

  // Hover lives in a store outside the map, so moving over an annotation does not re-render the map (04.11.2026).
  const hoverStore = useHoverStore()
  const setHover = hoverStore.set

  // BL-21: non-passive native wheel listener so Ctrl+wheel zooms the MAP, not the browser.
  // The returned ref is assigned the latest onWheel below (after the view is computed).
  const onWheelRef = useNonPassiveWheel(ref, [ref, seqLen, size.width])

  // #71: one label per cut POSITION (not per enzyme), named off the lab's kit sheet, and staggered
  // over a few rows so labels that are merely close do not overprint each other. Both the grouping
  // and the tier assignment are the shared layer the circular map uses too.
  const cutClusters = useMemo(() => clusterCutsites(cutsites), [cutsites])
  // Keyed on the view's NUMBERS: `view` is a new object every render, so a memo on it recomputed every time
  // (performance review 04.11.2026). Above the empty-construct return, so the hook count never changes between
  // renders (React #310, the crash the Linear Map had when it was embedded before its data arrived, 03.11.2026).
  const visibleCuts = useMemo(() => {
    const out: { cluster: CutsiteCluster; x: number }[] = []
    if (seqLen <= 0) return out
    const v: LinearView = { viewStartBp, pxPerBp, widthPx: size.width }
    for (const cluster of cutClusters) {
      const x = bpToX(cluster.position, v)
      if (x < -30 || x > size.width + 30) continue // cull off-screen
      out.push({ cluster, x })
    }
    return out
  }, [cutClusters, viewStartBp, pxPerBp, size.width, seqLen])
  const cutTiers = useMemo(
    () =>
      assignLabelTiers(
        visibleCuts.map(({ cluster, x }) => ({ at: x, size: labelWidth(cluster.label, CUT_FONT_SIZE) + 4 })),
        CUT_LABEL_TIERS,
      ),
    [visibleCuts],
  )

  if (seqLen <= 0) {
    return (
      // An empty construct ("New sequence") drew a black panel with no word, read as "the map hangs"
      // (newcomer audit 2026-10-10). Both maps say the same.
      <div ref={ref} style={{ ...panelStyle, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <span style={{ color: '#94a3b8', fontSize: 13 }}>No sequence yet.</span>
      </div>
    )
  }

  const view: LinearView = { viewStartBp, pxPerBp, widthPx: size.width }
  const minPxPerBp = fitPxPerBp(seqLen, size.width)
  const span = visibleBpSpan(view)

  const onWheel = (e: WheelEvent) => {
    e.preventDefault()
    const rect = ref.current!.getBoundingClientRect()
    if (e.ctrlKey || e.metaKey) {
      const anchorX = e.clientX - rect.left
      const next = zoomLinear(view, Math.exp(-e.deltaY * ZOOM_K), anchorX, {
        min: minPxPerBp,
        max: LINEAR_MAX_PX_PER_BP,
      })
      setPxPerBp(next.pxPerBp)
      setViewStartBp(
        clampViewStart(next.viewStartBp, { widthPx: size.width, pxPerBp: next.pxPerBp }, seqLen),
      )
    } else {
      // Pan; cap the step to the visible span so nothing is skipped.
      const rawBp = (e.deltaY + e.deltaX) / pxPerBp
      const stepBp = Math.max(-span, Math.min(span, rawBp))
      setViewStartBp(clampViewStart(viewStartBp + stepBp, view, seqLen))
    }
  }
  onWheelRef.current = onWheel

  // issue #18: drag across the map background to SELECT a sequence range (previously the linear map
  // had no way to mark a region — only clicking a feature selected its range). mousedown maps
  // the cursor x → bp, each move extends the selection; a click that doesn't move is left to the
  // feature's own onClick (select that feature). Wheel still zooms/pans; this is mouse-drag only.
  // The base UNDER the cursor: base k is drawn from bpToX(k) to bpToX(k + 1), so the position is floored, not rounded (rounding
  // took the next base from the middle of a base on, and the selection was shifted or one base too long; whole-app review, map-11).
  const clampBp = (bp: number) => Math.max(0, Math.min(seqLen - 1, Math.floor(bp)))
  const onBgMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return
    const rect = ref.current?.getBoundingClientRect()
    if (!rect) return
    const startBp = clampBp(xToBp(e.clientX - rect.left, view))
    let moved = false
    // Uses the raw event x (a bp is an absolute position on the ruler), not the gesture's dx.
    startDrag(e, {
      onMove: (_dx, _dy, ev) => {
        const curBp = clampBp(xToBp(ev.clientX - rect.left, view))
        if (!moved && Math.abs(curBp - startBp) < 1) return
        moved = true
        setMapSelection(Math.min(startBp, curBp), Math.max(startBp, curBp), editorName)
      },
      // The release is followed by a click on whatever lies under the pointer; after a drag that
      // click must not select the whole feature (mapInteraction.selectionDragEnded).
      onEnd: () => {
        if (moved) selectionDragEnded()
      },
    })
  }

  const laneHeight = Math.max(rowCount, 1) * (ROW_HEIGHT + ROW_GAP)
  // FB-39: leave room below the lane for the cut-site enzyme labels when any are shown — now for as
  // many staggered rows as are actually in use, so the labels are never clipped by the viewport.
  const tiersUsed = cutTiers.length ? Math.max(...cutTiers) + 1 : 0
  const cutLabelPad = tiersUsed > 0 ? 14 + tiersUsed * CUT_TIER_HEIGHT : 12
  const svgHeight = Math.max(size.height, LANE_TOP + laneHeight + cutLabelPad)

  // Ruler ticks.
  const tickStep = niceTickStep(span)
  const firstTick = Math.ceil(viewStartBp / tickStep) * tickStep
  const ticks: number[] = []
  for (let t = firstTick; t <= viewStartBp + span; t += tickStep) ticks.push(t)

  const rowY = (row: number) => LANE_TOP + row * (ROW_HEIGHT + ROW_GAP)

  return (
    <div ref={ref} style={panelStyle}>
      <svg data-map="linear" width={size.width} height={svgHeight} style={{ display: 'block' }} onMouseDown={onBgMouseDown}>
        {/* Precision double-hairline ruler baseline (unified with PlasmidMapView). */}
        <line x1={0} y1={LANE_TOP - 11} x2={size.width} y2={LANE_TOP - 11} stroke={MAP_INK.hairDim} strokeWidth={1} />
        <line x1={0} y1={LANE_TOP - 8} x2={size.width} y2={LANE_TOP - 8} stroke={MAP_INK.hair} strokeWidth={1} />
        {ticks.map((t) => {
          const x = bpToX(t, view)
          return (
            <g key={t}>
              <line x1={x} y1={LANE_TOP - 14} x2={x} y2={LANE_TOP - 8} stroke={MAP_INK.hair} />
              <text x={x + 2} y={LANE_TOP - 17} fill={MAP_INK.muted} fillOpacity={0.85} fontSize={10} style={{ fontVariantNumeric: 'tabular-nums' }}>
                {formatNumber(Math.round(t))}
              </text>
            </g>
          )
        })}

        {/* Selection highlight (may wrap the origin). */}
        {selection && selection.start >= 0 && selection.end >= 0 &&
          splitAcrossOrigin(selection.start, selection.end, seqLen).map((s, i) => {
            const x0 = bpToX(s.from, view)
            const x1 = bpToX(s.to, view)
            return (
              <rect
                key={`sel-${i}`}
                x={Math.min(x0, x1)}
                y={LANE_TOP - 10}
                width={Math.abs(x1 - x0)}
                height={laneHeight + 12}
                fill="rgba(120,170,255,0.18)"
                stroke="rgba(120,170,255,0.5)"
                strokeWidth={1}
              />
            )
          })}

        {/* Features/primers, one arrow block per draw-segment. */}
        {annotations.map((ann, i) => (
          <FeatureBlocks
            key={ann.id}
            ann={ann}
            y={rowY(rows[i])}
            view={view}
            seqLen={seqLen}
            onHover={setHover}
          />
        ))}

        {/* Unified restriction cut sites: clean straight solid vertical line through the tracks + enzyme label. */}
        {visibleCuts.map(({ cluster, x }, i) => {
          const color = cutsiteColor(cluster.cuts)
          const tier = cutTiers[i] ?? 0
          const labelY = LANE_TOP + laneHeight + 13 + tier * CUT_TIER_HEIGHT
          return (
            <g key={cluster.id}>
              <line
                x1={x}
                y1={LANE_TOP - 8}
                x2={x}
                y2={LANE_TOP + laneHeight + 2}
                stroke={MAP_INK.kerf}
                strokeWidth={2.6}
                style={{ pointerEvents: 'none' }}
              />
              <line
                x1={x}
                y1={LANE_TOP - 8}
                x2={x}
                y2={LANE_TOP + laneHeight + 2}
                stroke={color}
                strokeWidth={1.3}
                style={{ pointerEvents: 'none' }}
              />
              {tier > 0 && (
                <line
                  x1={x}
                  y1={LANE_TOP + laneHeight + 2}
                  x2={x}
                  y2={labelY - 7}
                  stroke={color}
                  strokeWidth={0.75}
                  opacity={0.45}
                  style={{ pointerEvents: 'none' }}
                />
              )}
              <text x={x} y={labelY} fill={color} fontSize={CUT_FONT_SIZE} textAnchor="middle">
                <title>{cutsiteTitle(cluster)}</title>
                {cluster.label}
              </text>
            </g>
          )
        })}
      </svg>
      <HoverTooltip store={hoverStore} />
    </div>
  )
}

function FeatureBlocks({
  ann,
  y,
  view,
  seqLen,
  onHover,
}: {
  ann: MapAnnotation
  y: number
  view: LinearView
  seqLen: number
  onHover: (h: HoverState | null) => void
}) {
  const editorName = useEditorName()
  const segs = splitAcrossOrigin(ann.start, ann.end, seqLen)
  const kind = shapeKindFor(ann)
  return (
    // onMouseMove / onMouseLeave / onClick all come from the shared annotationMouseProps
    // (FB-33: leave clears the tooltip identically to the circular map).
    <g
      style={{ cursor: 'pointer' }}
      {...annotationMouseProps(ann, editorName, onHover)}
    >
      {segs.map((s, i) => {
        const x0 = bpToX(s.from, view)
        const x1 = bpToX(s.to, view)
        if (x1 < -20 || x0 > view.widthPx + 20) return null // cull off-screen
        const w = x1 - x0
        const midY = y + ROW_HEIGHT / 2
        // issue #20: always show the name, truncated with an ellipsis when the block is too narrow
        // (previously it was hidden entirely below a width threshold).
        // The name goes on the VISIBLE part of the block: a long feature whose start is scrolled off the left edge kept its name at
        // its off-screen start and showed none (whole-app review, map-14).
        const visX0 = Math.max(x0, 0)
        const visX1 = Math.min(x1, view.widthPx)
        const label = fitLabel(ann.name, Math.max(0, visX1 - visX0))
        const labelPx = label.length * LABEL_CHAR_PX + 4

        if (kind === 'thin-line') {
          // source: thin 2pt line, interrupted where its name label sits.
          const gap = label ? { start: visX0 + 3, end: visX0 + 3 + labelPx } : null
          return (
            <g key={i}>
              {/* transparent full-band hit area so the thin line stays clickable */}
              <rect x={Math.min(x0, x1)} y={y} width={Math.abs(w)} height={ROW_HEIGHT} fill="transparent" />
              <path
                d={thinLinePath(x0, x1, midY, ann.forward, HEAD_PX, gap)}
                fill="none"
                stroke={ann.color}
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              {label && (
                <text
                  x={visX0 + 5}
                  y={midY + 3.5}
                  fill={ann.color}
                  fontSize={11}
                  fontWeight={600}
                  style={{ pointerEvents: 'none' }}
                >
                  {label}
                </text>
              )}
            </g>
          )
        }

        // primers + cds + default: full-height block arrow. (FB-5b made primers use this same
        // glyph as the Sequence View; the separate thin-bar branch that used to sit here was
        // unreachable from then on and was removed 2026-07-25.)
        const ink = inkOn(ann.color)
        return (
          <g key={i}>
            <path
              d={annotationPath(x0, x1, y, ROW_HEIGHT, ann.forward, HEAD_PX, ann.directionality)}
              fill={ann.color}
              fillOpacity={0.92}
              stroke="rgba(255,255,255,0.22)"
              strokeWidth={0.65}
            />
            {label && (
              <text
                x={visX0 + 5}
                y={midY + 3.5}
                fill={ink.fill}
                stroke={ink.halo ? MAP_INK.kerf : 'none'}
                strokeWidth={ink.halo ? 2 : 0}
                paintOrder="stroke"
                fontSize={11}
                fontWeight={600}
                style={{ pointerEvents: 'none' }}
              >
                {label}
              </text>
            )}
          </g>
        )
      })}
    </g>
  )
}

const panelStyle: React.CSSProperties = {
  width: '100%',
  height: '100%',
  // Rows and cut-site labels below the panel height are reached by scrolling down (the svg grows with them; with overflow hidden they
  // were cut off for good, whole-app review map-13). The gutter is reserved so the measured width does not change when the
  // scrollbar comes and goes, which would refit the map.
  overflowX: 'hidden',
  overflowY: 'auto',
  scrollbarGutter: 'stable',
  background: MAP_INK.bg,
  position: 'relative',
}
