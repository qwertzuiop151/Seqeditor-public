// Unified interactive circular and linear plasmid map renderer (shared visual engine).
// Renders double-hairline graduated backbone, origin triangle, compact directional feature tracks
// with high-contrast curved/horizontal labels, piercing cut-site slice lines with intersection beads,
// non-overlapping callout pills with feature-color swatches, and optional digest fragment dimension arcs.
import * as React from 'react'
import {
  RING_ELBOW_OFFSET,
  RING_LABEL_OFFSET,
  TAU,
  arcPath,
  barRibbonPath,
  buildIntervals,
  buildTicks,
  clamp,
  compactRows,
  estimateTextWidth,
  fitText,
  headLengthOn,
  headsFor,
  inkOn,
  intervalOverlapsExtent,
  packLinearCallouts,
  packRadialCallouts,
  pointsToPath,
  polar,
  ringBase,
  ringRibbonPath,
  sectorPath,
  segmentExtent,
  type Point,
  type RibbonShape,
  type SegmentExtent,
  type TrackInterval,
  type TrackMarker,
  type TrackMode,
  type TrackSegment,
} from './ringTrackLayout'
import { CutCalloutPill, MAP_INK, n2, pillSpecForMarker } from './mapCutCallouts'
import { useElementSize } from './useElementSize'
import { formatBp, formatNumber } from '../util/formatNumber'

export type { TrackMarker, TrackMode, TrackSegment } from './ringTrackLayout'

export interface PlasmidMapViewProps {
  title: string
  totalLength: number
  mode: TrackMode
  segments: readonly TrackSegment[]
  markers: readonly TrackMarker[]
  /** 'compact' packs rows dynamically so no unused rows remain; 'given' keeps caller-assigned rows. */
  rowPacking?: 'compact' | 'given'
  /** Show digest fragment dimension arcs/brackets between consecutive cut sites (Digest window). */
  showIntervals?: boolean
  /** Caption shown while there are no cut-site markers. */
  emptyMarkersHint?: string
  /** Optional `data-map` attribute on the SVG element. */
  dataMap?: string
  width?: number
  height?: number
  className?: string
  style?: React.CSSProperties
  onSegmentClick?: (segment: TrackSegment) => void
  onMarkerClick?: (marker: TrackMarker) => void
  /** Optional segment id kept visually highlighted (e.g. active feature filter in Digest). */
  selectedSegmentId?: string | null
}

const FONT = 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif'
const LINEAR_PAD_X = 14
const MAX_ZOOM_RING = 12
const MAX_ZOOM_LINEAR = 40

type Hover = { kind: 'segment'; id: string } | { kind: 'marker'; id: string } | { kind: 'interval'; index: number }

interface ViewState {
  k: number
  tx: number
  ty: number
}

const HOME: ViewState = { k: 1, tx: 0, ty: 0 }

interface SceneProps {
  uid: string
  W: number
  H: number
  total: number
  title: string
  lengthLabel: string
  segments: readonly TrackSegment[]
  markers: readonly TrackMarker[]
  extents: ReadonlyMap<string, SegmentExtent>
  intervals: readonly TrackInterval[]
  rowCount: number
  view: ViewState
  rotation: number
  hover: Hover | null
  setHover: (hover: Hover | null) => void
  emptyMarkersHint: string | undefined
  onSegmentClick: ((segment: TrackSegment) => void) | undefined
  onMarkerClick: ((marker: TrackMarker) => void) | undefined
  selectedSegmentId: string | null | undefined
}

function CountBadge(p: { x: number; y: number; count: number; anchor: 'start' | 'middle' }): React.ReactElement {
  const label = p.count === 1 ? '1 cut' : `${p.count} cuts`
  return (
    <text
      x={n2(p.x)}
      y={n2(p.y)}
      textAnchor={p.anchor}
      dominantBaseline="central"
      fontSize={9.5}
      fill={MAP_INK.muted}
      pointerEvents="none"
      style={{ fontVariantNumeric: 'tabular-nums' }}
    >
      {label}
    </text>
  )
}

type SegmentState = 'idle' | 'lit' | 'dim'

function segmentStateOf(p: SceneProps, seg: TrackSegment): SegmentState {
  const hover = p.hover
  if (!hover) {
    if (p.selectedSegmentId) return seg.id === p.selectedSegmentId ? 'lit' : 'dim'
    return 'idle'
  }
  if (hover.kind === 'segment') {
    return hover.id === seg.id || (p.selectedSegmentId != null && seg.id === p.selectedSegmentId) ? 'lit' : 'dim'
  }
  if (hover.kind === 'marker') {
    if (p.selectedSegmentId) return seg.id === p.selectedSegmentId ? 'lit' : 'dim'
    return 'idle'
  }
  const iv = p.intervals[hover.index]
  const ext = p.extents.get(seg.id)
  return iv && ext && intervalOverlapsExtent(iv, ext, p.total) ? 'lit' : 'dim'
}

function segmentPaint(state: SegmentState): { fillOpacity: number; stroke: string; strokeWidth: number } {
  if (state === 'lit') return { fillOpacity: 1, stroke: 'rgba(255,255,255,0.9)', strokeWidth: 1.1 }
  if (state === 'dim') return { fillOpacity: 0.34, stroke: 'rgba(255,255,255,0.1)', strokeWidth: 0.75 }
  return { fillOpacity: 0.9, stroke: 'rgba(255,255,255,0.24)', strokeWidth: 0.75 }
}

function ribbonShape(kind: TrackSegment['kind'], thickness: number): RibbonShape {
  if (kind === 'thin') {
    const headHalf = Math.min(thickness / 2, Math.max(2.6, thickness * 0.42))
    return { bodyHalf: Math.min(1.6, Math.max(0.9, thickness * 0.14)), headHalf, headLength: headHalf * 1.8 }
  }
  return { bodyHalf: thickness / 2, headHalf: thickness / 2, headLength: Math.min(thickness * 0.95, 14) }
}

/* ------------------------------------------------------------------ */
/* Circular scene                                                      */
/* ------------------------------------------------------------------ */

function CircularScene(p: SceneProps): React.ReactElement {
  const { W, H, total, view, rotation, hover, setHover, uid } = p
  const k = view.k
  const base = React.useMemo(() => ringBase(W, H, p.rowCount), [W, H, p.rowCount])
  const cx = (W / 2) * k + view.tx
  const cy = (H / 2) * k + view.ty
  const rB = base.rBackbone * k
  const th = base.thickness * k
  const pitch = base.pitch * k
  const rowIn = (row: number): number => base.rRow0 * k + row * pitch
  const rOuter = base.rTracksOuter * k
  const rCutEnd = rOuter + 6
  const tickLabels = rB >= 84
  const rDim = rB - (tickLabels ? 25 : 11)
  const dimsOn = p.intervals.length > 0 && rDim >= 16
  const angleOf = (pos: number): number => rotation + (pos / total) * TAU
  const inView = (q: Point, margin: number): boolean => q.x >= -margin && q.x <= W + margin && q.y >= -margin && q.y <= H + margin
  const hoverInterval = hover && hover.kind === 'interval' ? p.intervals[hover.index] : undefined

  const defs: React.ReactElement[] = []

  const ticks = React.useMemo(() => buildTicks(total, (TAU * rB) / total, 46, 5, false), [total, rB])
  let minorD = ''
  let majorD = ''
  const tickText: React.ReactElement[] = []
  for (const t of ticks.minor) {
    const a = angleOf(t)
    const q0 = polar(cx, cy, rB, a)
    if (!inView(q0, 8)) continue
    const q1 = polar(cx, cy, rB - 3.5, a)
    minorD += `M${n2(q0.x)} ${n2(q0.y)}L${n2(q1.x)} ${n2(q1.y)}`
  }
  for (const t of ticks.major) {
    const a = angleOf(t)
    const q0 = polar(cx, cy, rB, a)
    if (!inView(q0, 24)) continue
    if (t > 0) {
      const q1 = polar(cx, cy, rB - 6.5, a)
      majorD += `M${n2(q0.x)} ${n2(q0.y)}L${n2(q1.x)} ${n2(q1.y)}`
    }
    if (tickLabels && !(t > 0 && total - t < ticks.step * 0.55)) {
      const q = polar(cx, cy, rB - 15.5, a)
      const deg = (a * 180) / Math.PI + (Math.cos(a) < 0 ? 180 : 0)
      tickText.push(
        <text
          key={t}
          x={n2(q.x)}
          y={n2(q.y)}
          textAnchor="middle"
          dominantBaseline="central"
          fontSize={9}
          fill={MAP_INK.muted}
          fillOpacity={0.85}
          transform={`rotate(${n2(deg)} ${n2(q.x)} ${n2(q.y)})`}
          style={{ fontVariantNumeric: 'tabular-nums' }}
        >
          {formatNumber(Math.round(t))}
        </text>,
      )
    }
  }
  const aOrigin = angleOf(0)
  const wedge = 3.4 / Math.max(10, rB)
  const originD = `${pointsToPath([polar(cx, cy, rB - 4, aOrigin), polar(cx, cy, rB - 10, aOrigin + wedge), polar(cx, cy, rB - 10, aOrigin - wedge)])}Z`

  const segEls: React.ReactElement[] = []
  const segLabels: React.ReactElement[] = []
  p.segments.forEach((seg, i) => {
    const ext = p.extents.get(seg.id)
    if (!ext || th <= 0) return
    const rMid = rowIn(Math.max(0, Math.floor(seg.row))) + th / 2
    let a0 = angleOf(ext.start)
    let a1 = a0 + (ext.span / total) * TAU
    const minAngle = 1.6 / rMid
    if (a1 - a0 < minAngle) {
      const mid = (a0 + a1) / 2
      a0 = mid - minAngle / 2
      a1 = mid + minAngle / 2
    }
    const heads = headsFor(seg.direction)
    const shape = ribbonShape(seg.kind, th)
    const arcLen = (a1 - a0) * rMid
    const head = headLengthOn(arcLen, heads, shape)
    const state = segmentStateOf(p, seg)
    const paint = segmentPaint(state)
    const click = p.onSegmentClick
    segEls.push(
      <g
        key={seg.id}
        onPointerEnter={() => setHover({ kind: 'segment', id: seg.id })}
        onPointerLeave={() => setHover(null)}
        onClick={click ? () => click(seg) : undefined}
        style={{ cursor: click ? 'pointer' : 'default' }}
      >
        {seg.kind === 'thin' ? <path d={arcPath(cx, cy, rMid, a0, a1)} fill="none" stroke="transparent" strokeWidth={Math.max(6, th)} /> : null}
        <path
          d={ringRibbonPath(cx, cy, rMid, a0, a1, heads, shape)}
          fill={seg.color}
          fillOpacity={paint.fillOpacity}
          stroke={paint.stroke}
          strokeWidth={paint.strokeWidth}
          strokeLinejoin="round"
        />
      </g>,
    )
    if (seg.kind === 'band' && th >= 10.5) {
      const fontSize = clamp(th - 4.5, 8.5, 11)
      const lead = (heads.start ? head : 0) + 4
      const trail = (heads.end ? head : 0) + 4
      const room = Math.min(arcLen - lead - trail, TAU * rMid * 0.8)
      const text = fitText(seg.name, fontSize, room)
      if (text !== '' && (text === seg.name || Array.from(text).length >= 4)) {
        const s = a0 + lead / rMid
        const e = a1 - trail / rMid
        const flip = Math.cos((s + e) / 2) < 0
        const id = `${uid}-seg-${i}`
        const ink = inkOn(seg.color)
        defs.push(<path key={id} id={id} d={flip ? arcPath(cx, cy, rMid, e, s) : arcPath(cx, cy, rMid, s, e)} />)
        segLabels.push(
          <text
            key={id}
            fontSize={fontSize}
            fontWeight={600}
            letterSpacing={0.2}
            fill={ink.fill}
            fillOpacity={state === 'dim' ? 0.5 : 1}
            dominantBaseline="central"
            pointerEvents="none"
            stroke={ink.halo ? MAP_INK.kerf : 'none'}
            strokeWidth={ink.halo ? 2.4 : 0}
            paintOrder="stroke"
          >
            <textPath href={`#${id}`} startOffset="50%" textAnchor="middle">
              {text}
            </textPath>
          </text>,
        )
      }
    }
  })

  const dimEls: React.ReactElement[] = []
  let wash: React.ReactElement | null = null
  if (dimsOn) {
    p.intervals.forEach((iv) => {
      const aFrom = angleOf(iv.from)
      const sweep = (iv.span / total) * TAU
      const pad = Math.min(2.5 / rDim, sweep * 0.2)
      const a0 = aFrom + pad
      const a1 = aFrom + sweep - pad
      const arcLen = (a1 - a0) * rDim
      const label = formatBp(iv.span)
      const labelWidth = estimateTextWidth(label, 9.5) + 8
      const active = hoverInterval === iv
      const withLabel = arcLen >= labelWidth + 14
      const mid = (a0 + a1) / 2
      const half = labelWidth / 2 / rDim
      const id = `${uid}-dim-${iv.index}`
      if (withLabel) {
        const flip = Math.cos(mid) < 0
        const s = mid - half - 6 / rDim
        const e = mid + half + 6 / rDim
        defs.push(<path key={id} id={id} d={flip ? arcPath(cx, cy, rDim, e, s) : arcPath(cx, cy, rDim, s, e)} />)
      }
      dimEls.push(
        <g key={id} onPointerEnter={() => setHover({ kind: 'interval', index: iv.index })} onPointerLeave={() => setHover(null)}>
          <path d={arcPath(cx, cy, rDim, a0, a1)} fill="none" stroke="transparent" strokeWidth={14} />
          <path
            d={withLabel ? arcPath(cx, cy, rDim, a0, mid - half) + arcPath(cx, cy, rDim, mid + half, a1) : arcPath(cx, cy, rDim, a0, a1)}
            fill="none"
            stroke={active ? MAP_INK.accent : MAP_INK.muted}
            strokeOpacity={active ? 1 : 0.5}
            strokeWidth={active ? 1.8 : 1}
            pointerEvents="none"
          />
          {withLabel ? (
            <text fontSize={9.5} fill={active ? MAP_INK.text : MAP_INK.muted} dominantBaseline="central" pointerEvents="none" style={{ fontVariantNumeric: 'tabular-nums' }}>
              <textPath href={`#${id}`} startOffset="50%" textAnchor="middle">
                {label}
              </textPath>
            </text>
          ) : null}
        </g>,
      )
      if (active) {
        wash = (
          <g pointerEvents="none">
            <path d={sectorPath(cx, cy, rB + 1, rOuter + 1, aFrom, aFrom + sweep)} fill={MAP_INK.accent} fillOpacity={0.13} />
            <path d={arcPath(cx, cy, rB, aFrom, aFrom + sweep)} fill="none" stroke={MAP_INK.accent} strokeWidth={2} />
          </g>
        )
      }
    })
  }

  const mk = p.markers.map((m) => {
    const pos = clamp(m.position, 0, total)
    return { m, a: angleOf(pos) }
  })
  const rLineIn = dimsOn ? rDim - 3 : rB - 8
  const sliceEls: React.ReactElement[] = []
  for (const { m, a } of mk) {
    const active = hover !== null && hover.kind === 'marker' && hover.id === m.id
    const dim = hover !== null && hover.kind === 'marker' && !active
    const qIn = polar(cx, cy, rLineIn, a)
    const qOut = polar(cx, cy, rCutEnd, a)
    const full = `M${n2(qIn.x)} ${n2(qIn.y)}L${n2(qOut.x)} ${n2(qOut.y)}`
    const click = p.onMarkerClick
    sliceEls.push(
      <g key={m.id} opacity={dim ? 0.4 : 1}>
        <path d={full} stroke={MAP_INK.kerf} strokeWidth={active ? 4 : 2.8} strokeLinecap="round" pointerEvents="none" />
        <path d={full} stroke={active ? '#ffffff' : m.color} strokeWidth={active ? 2 : 1.35} strokeLinecap="round" pointerEvents="none" />
        <path
          d={full}
          stroke="transparent"
          strokeWidth={7}
          onPointerEnter={() => setHover({ kind: 'marker', id: m.id })}
          onPointerLeave={() => setHover(null)}
          onClick={click ? () => click(m) : undefined}
          style={{ cursor: click ? 'pointer' : 'default' }}
        />
      </g>,
    )
  }

  const visible = mk.filter((v) => inView(polar(cx, cy, rCutEnd, v.a), 2))
  const specs = new Map(visible.map((v) => [v.m.id, pillSpecForMarker(v.m, base.labelReserve)] as const))
  const packed = packRadialCallouts(
    visible.map((v) => ({ id: v.m.id, angle: v.a, width: specs.get(v.m.id)?.width ?? 0 })),
    {
      cx,
      cy,
      rPinTip: rCutEnd,
      rElbow: rOuter + RING_ELBOW_OFFSET,
      rLabel: rOuter + RING_LABEL_OFFSET,
      viewWidth: W,
      viewHeight: H,
      padX: 6,
      padY: 6,
      slotHeight: 16,
      minSlotHeight: 12.5,
    },
  )
  const byId = new Map(mk.map((v) => [v.m.id, v] as const))
  const leaderEls: React.ReactElement[] = []
  const calloutEls = packed.callouts.map((c) => {
    const v = byId.get(c.id)
    const spec = specs.get(c.id)
    if (!v || !spec) return null
    const active = hover !== null && hover.kind === 'marker' && hover.id === c.id
    const dim = hover !== null && hover.kind === 'marker' && !active
    const d = pointsToPath(c.leader)
    leaderEls.push(
      <g key={c.id} pointerEvents="none" fill="none" strokeLinejoin="round">
        <path d={d} stroke={MAP_INK.kerf} strokeWidth={2.6} opacity={dim ? 0.3 : 0.9} />
        <path d={d} stroke={active ? '#ffffff' : v.m.color} strokeOpacity={active ? 1 : dim ? 0.25 : 0.72} strokeWidth={active ? 1.5 : 1.1} />
      </g>,
    )
    const click = p.onMarkerClick
    return (
      <g
        key={c.id}
        onPointerEnter={() => setHover({ kind: 'marker', id: c.id })}
        onPointerLeave={() => setHover(null)}
        onClick={click ? () => click(v.m) : undefined}
        style={{ cursor: click ? 'pointer' : 'default' }}
      >
        <CutCalloutPill x0={c.x0} y={c.y} height={packed.slotHeight - 2} spec={spec} color={v.m.color} active={active} dim={dim} />
      </g>
    )
  })

  const centreRadius = (dimsOn ? rDim : rB - 3) - 9
  const inCorner = base.headerInCorner || cx < 30 || cx > W - 30 || cy < 24 || cy > H - 24
  let header: React.ReactElement
  if (inCorner) {
    header = (
      <g pointerEvents="none">
        <text x={10} y={19} fontSize={13} fontWeight={600} fill={MAP_INK.text} stroke={MAP_INK.bg} strokeWidth={3} paintOrder="stroke">
          {fitText(p.title, 13, W * 0.42)}
        </text>
        <text x={10} y={33} fontSize={10.5} fill={MAP_INK.muted} stroke={MAP_INK.bg} strokeWidth={3} paintOrder="stroke" style={{ fontVariantNumeric: 'tabular-nums' }}>
          {p.lengthLabel}
        </text>
      </g>
    )
  } else {
    const badge = p.markers.length > 0 && centreRadius >= 40
    const yTitle = cy - (badge ? 12 : 5)
    const chord = (dy: number): number => 2 * Math.sqrt(Math.max(0, centreRadius * centreRadius - dy * dy)) - 6
    header = (
      <g pointerEvents="none">
        <text x={n2(cx)} y={n2(yTitle)} textAnchor="middle" dominantBaseline="central" fontSize={13} fontWeight={600} fill={MAP_INK.text}>
          {fitText(p.title, 13, chord(Math.abs(yTitle - cy) + 7))}
        </text>
        <text x={n2(cx)} y={n2(yTitle + 15)} textAnchor="middle" dominantBaseline="central" fontSize={10.5} fill={MAP_INK.muted} style={{ fontVariantNumeric: 'tabular-nums' }}>
          {fitText(p.lengthLabel, 10.5, chord(Math.abs(yTitle + 15 - cy) + 6))}
        </text>
        {badge ? <CountBadge x={cx} y={yTitle + 33} count={p.markers.length} anchor="middle" /> : null}
      </g>
    )
  }

  return (
    <g fontFamily={FONT}>
      <defs>{defs}</defs>
      {wash}
      <g pointerEvents="none" fill="none">
        <circle cx={n2(cx)} cy={n2(cy)} r={n2(rB - 3.5)} stroke={MAP_INK.hairDim} strokeWidth={1} />
        <circle cx={n2(cx)} cy={n2(cy)} r={n2(rB)} stroke={MAP_INK.hair} strokeWidth={1} />
        {minorD ? <path d={minorD} stroke={MAP_INK.hairDim} strokeWidth={1} /> : null}
        {majorD ? <path d={majorD} stroke={MAP_INK.hair} strokeWidth={1} /> : null}
        <path d={originD} fill={MAP_INK.line} />
        {tickText}
      </g>
      {dimEls}
      {segEls}
      {segLabels}
      {sliceEls}
      {leaderEls}
      {calloutEls}
      {header}
      {p.markers.length === 0 && p.emptyMarkersHint ? (
        <text x={W / 2} y={H - 9} textAnchor="middle" fontSize={10.5} fill={MAP_INK.muted} fillOpacity={0.8} pointerEvents="none">
          {fitText(p.emptyMarkersHint, 10.5, W - 24)}
        </text>
      ) : null}
    </g>
  )
}

/* ------------------------------------------------------------------ */
/* Linear scene                                                        */
/* ------------------------------------------------------------------ */

function LinearScene(p: SceneProps): React.ReactElement {
  const { W, H, total, view, hover, setHover, uid } = p
  const k = view.k
  const plotL = LINEAR_PAD_X
  const plotW = Math.max(40, W - 2 * LINEAR_PAD_X)
  const plotR = plotL + plotW
  const xOf = (pos: number): number => plotL + (pos / total) * plotW * k + view.tx
  const hoverInterval = hover && hover.kind === 'interval' ? p.intervals[hover.index] : undefined

  const mk = p.markers.map((m) => ({ m, x: xOf(clamp(m.position, 0, total)) }))
  const visible = mk.filter((v) => v.x >= plotL - 0.5 && v.x <= plotR + 0.5)
  const specs = new Map(visible.map((v) => [v.m.id, pillSpecForMarker(v.m, clamp(W * 0.3, 60, 140))] as const))
  const packed = packLinearCallouts(
    visible.map((v) => ({ id: v.m.id, x: v.x, width: specs.get(v.m.id)?.width ?? 0 })),
    6,
    W - 6,
    4,
    4,
  )
  const rows = Math.max(1, packed.rows)
  const attachX = new Map(packed.callouts.map((c) => [c.id, clamp(c.x, c.x0 + 7, c.x1 - 7)] as const))
  const laneOf = new Map<string, number>()
  const rightward = packed.callouts.filter((c) => (attachX.get(c.id) ?? c.x) > c.x + 1).sort((a, b) => b.x - a.x)
  const leftward = packed.callouts.filter((c) => (attachX.get(c.id) ?? c.x) < c.x - 1).sort((a, b) => a.x - b.x)
  rightward.forEach((c, i) => laneOf.set(c.id, i))
  leftward.forEach((c, i) => laneOf.set(c.id, i))
  const laneMax = Math.max(rightward.length, leftward.length)

  const SLOT = 17
  const headerH = 32
  const calloutH = rows * SLOT
  const leaderH = clamp(9 + laneMax * 3, 13, 38)
  const laneGap = laneMax > 1 ? Math.min(3, (leaderH - 9) / (laneMax - 1)) : 0
  const pinH = 9
  const dimH = 17
  const backboneH = 9
  const axisH = 22
  const fixed = headerH + calloutH + leaderH + pinH + dimH + backboneH + axisH + 8
  const pitch = p.rowCount > 0 ? clamp((H - fixed) / p.rowCount, 7, 21) : 0
  const th = Math.max(3, pitch - (pitch > 12 ? 3 : 2))
  const y0 = clamp((H - fixed - pitch * p.rowCount) * 0.38, 0, 96)
  const yCallout = y0 + headerH
  const pillY = (row: number): number => yCallout + (rows - 1 - row) * SLOT + SLOT / 2
  const yLeaderEnd = yCallout + calloutH + leaderH
  const yPin = yLeaderEnd + 4.5
  const yDim = yLeaderEnd + pinH + dimH / 2
  const yB = yLeaderEnd + pinH + dimH + 1
  const yRows = yB + backboneH
  const yRowsEnd = yRows + p.rowCount * pitch
  const yAxis = yRowsEnd + 4
  const rowMid = (row: number): number => yRows + row * pitch + pitch / 2
  const clipId = `${uid}-plot`

  const ticks = buildTicks(total, (plotW * k) / total, 64, 5, true)
  let minorD = ''
  let majorD = ''
  let axisD = ''
  const tickText: React.ReactElement[] = []
  for (const t of ticks.minor) {
    const x = xOf(t)
    if (x < plotL - 0.5 || x > plotR + 0.5) continue
    minorD += `M${n2(x)} ${n2(yB)}L${n2(x)} ${n2(yB + 3.5)}`
  }
  let lastRight = -Infinity
  for (const t of ticks.major) {
    const x = xOf(t)
    if (x < plotL - 0.5 || x > plotR + 0.5) continue
    majorD += `M${n2(x)} ${n2(yB - 3)}L${n2(x)} ${n2(yB + 3.5)}`
    const label = formatNumber(Math.round(t))
    const w = estimateTextWidth(label, 9)
    const anchor: 'start' | 'middle' | 'end' = x - w / 2 < plotL ? 'start' : x + w / 2 > plotR ? 'end' : 'middle'
    const left = anchor === 'start' ? x : anchor === 'end' ? x - w : x - w / 2
    if (left < lastRight + 6) continue
    lastRight = left + w
    axisD += `M${n2(x)} ${n2(yAxis)}L${n2(x)} ${n2(yAxis + 3)}`
    tickText.push(
      <text key={t} x={n2(x)} y={n2(yAxis + 13)} textAnchor={anchor} fontSize={9} fill={MAP_INK.muted} fillOpacity={0.85} style={{ fontVariantNumeric: 'tabular-nums' }}>
        {label}
      </text>,
    )
  }

  const segEls: React.ReactElement[] = []
  const segLabels: React.ReactElement[] = []
  p.segments.forEach((seg) => {
    const ext = p.extents.get(seg.id)
    if (!ext || pitch <= 0) return
    const heads = headsFor(seg.direction)
    const shape = ribbonShape(seg.kind, th)
    const yMid = rowMid(Math.max(0, Math.floor(seg.row)))
    const pieces = ext.wraps
      ? [
          { a: ext.start, b: total, heads: { start: heads.start, end: false } },
          { a: 0, b: ext.start + ext.span - total, heads: { start: false, end: heads.end } },
        ]
      : [{ a: ext.start, b: ext.start + ext.span, heads }]
    const state = segmentStateOf(p, seg)
    const paint = segmentPaint(state)
    const click = p.onSegmentClick
    let best: { mid: number; room: number } | null = null
    const paths: React.ReactElement[] = []
    pieces.forEach((piece, j) => {
      let x0 = xOf(piece.a)
      let x1 = xOf(piece.b)
      if (x1 < plotL || x0 > plotR) return
      if (x1 - x0 < 1.6) {
        const mid = (x0 + x1) / 2
        x0 = mid - 0.8
        x1 = mid + 0.8
      }
      const head = headLengthOn(x1 - x0, piece.heads, shape)
      if (seg.kind === 'thin') paths.push(<rect key={`h${j}`} x={n2(x0)} y={n2(yMid - th / 2)} width={n2(x1 - x0)} height={n2(th)} fill="transparent" />)
      paths.push(
        <path
          key={j}
          d={barRibbonPath(x0, x1, yMid, piece.heads, shape)}
          fill={seg.color}
          fillOpacity={paint.fillOpacity}
          stroke={paint.stroke}
          strokeWidth={paint.strokeWidth}
          strokeLinejoin="round"
        />,
      )
      const left = Math.max(x0 + (piece.heads.start ? head : 0), plotL) + 4
      const right = Math.min(x1 - (piece.heads.end ? head : 0), plotR) - 4
      if (!best || right - left > best.room) best = { mid: (left + right) / 2, room: right - left }
    })
    if (paths.length === 0) return
    segEls.push(
      <g
        key={seg.id}
        onPointerEnter={() => setHover({ kind: 'segment', id: seg.id })}
        onPointerLeave={() => setHover(null)}
        onClick={click ? () => click(seg) : undefined}
        style={{ cursor: click ? 'pointer' : 'default' }}
      >
        {paths}
      </g>,
    )
    const spot = best as { mid: number; room: number } | null
    if (seg.kind === 'band' && th >= 10.5 && spot) {
      const fontSize = clamp(th - 4.5, 8.5, 11)
      const text = fitText(seg.name, fontSize, spot.room)
      if (text !== '' && (text === seg.name || Array.from(text).length >= 4)) {
        const ink = inkOn(seg.color)
        segLabels.push(
          <text
            key={seg.id}
            x={n2(spot.mid)}
            y={n2(yMid)}
            textAnchor="middle"
            dominantBaseline="central"
            fontSize={fontSize}
            fontWeight={600}
            letterSpacing={0.2}
            fill={ink.fill}
            fillOpacity={state === 'dim' ? 0.5 : 1}
            pointerEvents="none"
            stroke={ink.halo ? MAP_INK.kerf : 'none'}
            strokeWidth={ink.halo ? 2.4 : 0}
            paintOrder="stroke"
          >
            {text}
          </text>,
        )
      }
    }
  })

  const dimEls: React.ReactElement[] = []
  let wash: React.ReactElement | null = null
  p.intervals.forEach((iv) => {
    const xa = xOf(iv.from)
    const xb = xOf(iv.to)
    if (xb < plotL || xa > plotR) return
    const va = Math.max(xa, plotL)
    const vb = Math.min(xb, plotR)
    const a = va + (xa >= plotL ? 2.5 : 0)
    const b = vb - (xb <= plotR ? 2.5 : 0)
    if (b <= a) return
    const label = formatBp(iv.span)
    const labelWidth = estimateTextWidth(label, 9.5) + 8
    const withLabel = b - a >= labelWidth + 14
    const mid = (a + b) / 2
    const active = hoverInterval === iv
    let d = withLabel
      ? `M${n2(a)} ${n2(yDim)}L${n2(mid - labelWidth / 2)} ${n2(yDim)}M${n2(mid + labelWidth / 2)} ${n2(yDim)}L${n2(b)} ${n2(yDim)}`
      : `M${n2(a)} ${n2(yDim)}L${n2(b)} ${n2(yDim)}`
    if (iv.from <= 0 && xa >= plotL) d += `M${n2(xa)} ${n2(yDim - 3.5)}L${n2(xa)} ${n2(yDim + 3.5)}`
    if (iv.to >= total && xb <= plotR) d += `M${n2(xb)} ${n2(yDim - 3.5)}L${n2(xb)} ${n2(yDim + 3.5)}`
    dimEls.push(
      <g key={iv.index} onPointerEnter={() => setHover({ kind: 'interval', index: iv.index })} onPointerLeave={() => setHover(null)}>
        <rect x={n2(va)} y={n2(yDim - 7)} width={n2(vb - va)} height={14} fill="transparent" />
        <path d={d} fill="none" stroke={active ? MAP_INK.accent : MAP_INK.muted} strokeOpacity={active ? 1 : 0.5} strokeWidth={active ? 1.8 : 1} pointerEvents="none" />
        {withLabel ? (
          <text x={n2(mid)} y={n2(yDim)} textAnchor="middle" dominantBaseline="central" fontSize={9.5} fill={active ? MAP_INK.text : MAP_INK.muted} pointerEvents="none" style={{ fontVariantNumeric: 'tabular-nums' }}>
            {label}
          </text>
        ) : null}
      </g>,
    )
    if (active) {
      wash = (
        <g pointerEvents="none">
          <rect x={n2(va)} y={n2(yB + 3.5)} width={n2(vb - va)} height={n2(yRowsEnd - yB - 3.5)} fill={MAP_INK.accent} fillOpacity={0.13} />
          <path d={`M${n2(va)} ${n2(yB + 3.5)}L${n2(vb)} ${n2(yB + 3.5)}`} stroke={MAP_INK.accent} strokeWidth={2} />
        </g>
      )
    }
  })

  const sliceEls: React.ReactElement[] = []
  for (const { m, x } of visible) {
    const active = hover !== null && hover.kind === 'marker' && hover.id === m.id
    const dim = hover !== null && hover.kind === 'marker' && !active
    const full = `M${n2(x)} ${n2(yPin)}L${n2(x)} ${n2(yRowsEnd + 2)}`
    const click = p.onMarkerClick
    sliceEls.push(
      <g key={m.id} opacity={dim ? 0.4 : 1}>
        <path d={full} stroke={MAP_INK.kerf} strokeWidth={active ? 4 : 2.8} strokeLinecap="round" pointerEvents="none" />
        <path d={full} stroke={active ? '#ffffff' : m.color} strokeWidth={active ? 2 : 1.35} strokeLinecap="round" pointerEvents="none" />
        <path
          d={full}
          stroke="transparent"
          strokeWidth={7}
          onPointerEnter={() => setHover({ kind: 'marker', id: m.id })}
          onPointerLeave={() => setHover(null)}
          onClick={click ? () => click(m) : undefined}
          style={{ cursor: click ? 'pointer' : 'default' }}
        />
      </g>,
    )
  }

  const byId = new Map(visible.map((v) => [v.m.id, v] as const))
  const leaderEls: React.ReactElement[] = []
  const calloutEls = packed.callouts.map((c) => {
    const v = byId.get(c.id)
    const spec = specs.get(c.id)
    if (!v || !spec) return null
    const active = hover !== null && hover.kind === 'marker' && hover.id === c.id
    const dim = hover !== null && hover.kind === 'marker' && !active
    const y = pillY(c.row)
    const ax = attachX.get(c.id) ?? c.x
    const lane = laneOf.get(c.id)
    const yLane = yLeaderEnd - 5 - (lane ?? 0) * laneGap
    const d =
      lane === undefined
        ? `M${n2(c.x)} ${n2(yPin)}L${n2(ax)} ${n2(y + 7.5)}`
        : `M${n2(c.x)} ${n2(yPin)}L${n2(c.x)} ${n2(yLane)}L${n2(ax)} ${n2(yLane)}L${n2(ax)} ${n2(y + 7.5)}`
    leaderEls.push(
      <g key={c.id} pointerEvents="none" fill="none" strokeLinejoin="round">
        <path d={d} stroke={MAP_INK.kerf} strokeWidth={2.6} opacity={dim ? 0.3 : 0.9} />
        <path d={d} stroke={active ? '#ffffff' : v.m.color} strokeOpacity={active ? 1 : dim ? 0.25 : 0.72} strokeWidth={active ? 1.5 : 1.1} />
      </g>,
    )
    const click = p.onMarkerClick
    return (
      <g
        key={c.id}
        onPointerEnter={() => setHover({ kind: 'marker', id: c.id })}
        onPointerLeave={() => setHover(null)}
        onClick={click ? () => click(v.m) : undefined}
        style={{ cursor: click ? 'pointer' : 'default' }}
      >
        <CutCalloutPill x0={c.x0} y={y} height={15} spec={spec} color={v.m.color} active={active} dim={dim} />
      </g>
    )
  })

  const titleText = fitText(p.title, 13, W * 0.5)
  const titleWidth = estimateTextWidth(titleText, 13) * 1.06
  const lengthWidth = estimateTextWidth(p.lengthLabel, 10.5)

  return (
    <g fontFamily={FONT}>
      <defs>
        <clipPath id={clipId}>
          <rect x={plotL - 0.75} y={yB - 6} width={plotW + 1.5} height={yRowsEnd - yB + 12} />
        </clipPath>
      </defs>
      <g pointerEvents="none">
        <text x={plotL} y={n2(y0 + 20)} fontSize={13} fontWeight={600} fill={MAP_INK.text}>
          {titleText}
        </text>
        <text x={n2(plotL + titleWidth + 8)} y={n2(y0 + 20)} fontSize={10.5} fill={MAP_INK.muted} style={{ fontVariantNumeric: 'tabular-nums' }}>
          {p.lengthLabel}
        </text>
        {p.markers.length > 0 ? <CountBadge x={plotL + titleWidth + 8 + lengthWidth + 10} y={y0 + 16} count={p.markers.length} anchor="start" /> : null}
      </g>
      {wash}
      <g pointerEvents="none" fill="none">
        <path d={`M${n2(plotL)} ${n2(yB)}L${n2(plotR)} ${n2(yB)}`} stroke={MAP_INK.hairDim} strokeWidth={1} />
        <path d={`M${n2(plotL)} ${n2(yB + 3.5)}L${n2(plotR)} ${n2(yB + 3.5)}`} stroke={MAP_INK.hair} strokeWidth={1} />
        {minorD ? <path d={minorD} stroke={MAP_INK.hairDim} strokeWidth={1} /> : null}
        {majorD ? <path d={majorD} stroke={MAP_INK.hair} strokeWidth={1} /> : null}
        <path d={`M${n2(plotL)} ${n2(yAxis)}L${n2(plotR)} ${n2(yAxis)}`} stroke={MAP_INK.hairDim} strokeWidth={1} />
        {axisD ? <path d={axisD} stroke={MAP_INK.hairDim} strokeWidth={1} /> : null}
      </g>
      {tickText}
      {dimEls}
      <g clipPath={`url(#${clipId})`}>
        {segEls}
        {segLabels}
      </g>
      {sliceEls}
      {leaderEls}
      {calloutEls}
      {p.markers.length === 0 && p.emptyMarkersHint ? (
        <text x={W / 2} y={n2(yCallout + (calloutH + leaderH + pinH + dimH) / 2 + 3)} textAnchor="middle" fontSize={10.5} fill={MAP_INK.muted} fillOpacity={0.8} pointerEvents="none">
          {fitText(p.emptyMarkersHint, 10.5, W - 24)}
        </text>
      ) : null}
    </g>
  )
}

/* ------------------------------------------------------------------ */
/* Tooltip                                                             */
/* ------------------------------------------------------------------ */

const TIP_STYLE: React.CSSProperties = {
  position: 'absolute',
  left: 0,
  top: 0,
  maxWidth: 260,
  padding: '7px 9px',
  borderRadius: 6,
  background: 'rgba(18,21,26,0.97)',
  border: '1px solid rgba(255,255,255,0.14)',
  boxShadow: '0 6px 20px rgba(0,0,0,0.5)',
  color: MAP_INK.text,
  fontSize: 11.5,
  lineHeight: 1.45,
  pointerEvents: 'none',
  whiteSpace: 'normal',
  overflowWrap: 'anywhere',
  zIndex: 2,
}

const TIP_MUTED: React.CSSProperties = { color: MAP_INK.muted, fontVariantNumeric: 'tabular-nums' }

function Swatch(p: { color: string }): React.ReactElement {
  return (
    <span
      style={{
        display: 'inline-block',
        width: 8,
        height: 8,
        borderRadius: 2,
        background: p.color,
        border: '1px solid rgba(255,255,255,0.45)',
        marginRight: 6,
        verticalAlign: 'baseline',
      }}
    />
  )
}

/* ------------------------------------------------------------------ */
/* Main component                                                      */
/* ------------------------------------------------------------------ */

export default function PlasmidMapView(props: PlasmidMapViewProps): React.ReactElement {
  const { title, mode, markers, showIntervals = false } = props
  const total = props.totalLength > 0 ? props.totalLength : 1
  const lengthLabel = formatBp(props.totalLength)
  const circular = mode === 'circular'

  const [hostRef, measured] = useElementSize<HTMLDivElement>()
  const tipRef = React.useRef<HTMLDivElement>(null)
  const W = Math.round(props.width ?? measured.width)
  const H = Math.round(props.height ?? measured.height)
  const ready = W >= 80 && H >= 80
  const uid = React.useId().replace(/[^a-zA-Z0-9_-]/g, '')

  const given = props.segments
  const rowPacking = props.rowPacking ?? 'compact'
  const extents = React.useMemo(() => {
    const map = new Map<string, SegmentExtent>()
    for (const s of given) map.set(s.id, segmentExtent(s, total))
    return map
  }, [given, total])

  const segments = React.useMemo(() => {
    if (rowPacking === 'given') return given
    const packed = compactRows(
      given.map((s) => ({ id: s.id, extent: extents.get(s.id) ?? segmentExtent(s, total), row: s.row })),
      total,
      circular,
      total * 0.004,
    )
    return given.map((s) => ({ ...s, row: packed.get(s.id) ?? s.row }))
  }, [given, rowPacking, extents, total, circular])

  const rowCount = React.useMemo(() => segments.reduce((m, s) => Math.max(m, Math.floor(s.row) + 1), 0), [segments])

  const intervals = React.useMemo(
    () => (showIntervals ? buildIntervals(markers.map((m) => m.position), total, circular) : []),
    [showIntervals, markers, total, circular],
  )

  const [view, setView] = React.useState<ViewState>(HOME)
  const [rotation, setRotation] = React.useState(0)
  const [hover, setHover] = React.useState<Hover | null>(null)
  const [dragging, setDragging] = React.useState(false)

  const live = React.useRef({ W, circular })
  live.current = { W, circular }
  const spin = React.useRef<{ value: number; target: number; raf: number | null }>({ value: 0, target: 0, raf: null })

  const stopSpin = React.useCallback((): void => {
    const s = spin.current
    if (s.raf !== null) cancelAnimationFrame(s.raf)
    s.raf = null
  }, [])

  const rotateBy = React.useCallback((delta: number): void => {
    const s = spin.current
    s.target += delta
    if (s.raf !== null) return
    const step = (): void => {
      const diff = s.target - s.value
      if (Math.abs(diff) < 0.0008) {
        s.value = s.target
        s.raf = null
      } else {
        s.value += diff * 0.3
        s.raf = requestAnimationFrame(step)
      }
      setRotation(s.value)
    }
    s.raf = requestAnimationFrame(step)
  }, [])

  const resetView = React.useCallback((): void => {
    stopSpin()
    spin.current.value = 0
    spin.current.target = 0
    setRotation(0)
    setView(HOME)
  }, [stopSpin])

  React.useEffect(() => {
    resetView()
  }, [mode, resetView])

  React.useEffect(() => stopSpin, [stopSpin])

  const clampLinear = (tx: number, k: number, width: number): number => clamp(tx, -(k - 1) * Math.max(40, width - 2 * LINEAR_PAD_X), 0)

  React.useEffect(() => {
    const el = hostRef.current
    if (!el) return undefined
    const onWheel = (e: WheelEvent): void => {
      const rect = el.getBoundingClientRect()
      const mx = e.clientX - rect.left
      const my = e.clientY - rect.top
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 240 : 1
      const dy = e.deltaY * unit
      const dx = e.deltaX * unit
      const now = live.current
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault()
        const factor = Math.exp(-dy * 0.0016)
        setView((v) => {
          const k = clamp(v.k * factor, 1, now.circular ? MAX_ZOOM_RING : MAX_ZOOM_LINEAR)
          if (k === 1) return HOME
          const ratio = k / v.k
          if (now.circular) return { k, tx: mx - (mx - v.tx) * ratio, ty: my - (my - v.ty) * ratio }
          const local = mx - LINEAR_PAD_X
          return { k, tx: clampLinear(local - (local - v.tx) * ratio, k, now.W), ty: 0 }
        })
        return
      }
      if (now.circular) {
        e.preventDefault()
        rotateBy((dy + dx) * 0.0022)
        return
      }
      setView((v) => {
        if (v.k <= 1) return v
        return { ...v, tx: clampLinear(v.tx - (Math.abs(dx) > Math.abs(dy) ? dx : dy), v.k, now.W) }
      })
      e.preventDefault()
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [hostRef, rotateBy])

  const pointer = React.useRef({ x: 0, y: 0 })
  const drag = React.useRef<{ id: number; x: number; y: number; active: boolean } | null>(null)

  const positionTip = React.useCallback((): void => {
    const el = tipRef.current
    if (!el) return
    const { x, y } = pointer.current
    const w = el.offsetWidth
    const h = el.offsetHeight
    let left = x + 14
    if (left + w > W - 4) left = x - 14 - w
    left = clamp(left, 4, Math.max(4, W - w - 4))
    let top = y + 16
    if (top + h > H - 4) top = y - 12 - h
    top = clamp(top, 4, Math.max(4, H - h - 4))
    el.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`
  }, [W, H])

  React.useLayoutEffect(() => {
    positionTip()
  }, [hover, positionTip])

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (e.button !== 0) return
    if (e.target instanceof Element && e.target.closest('button')) return
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, active: false }
  }

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>): void => {
    const rect = e.currentTarget.getBoundingClientRect()
    pointer.current = { x: e.clientX - rect.left, y: e.clientY - rect.top }
    positionTip()
    const d = drag.current
    if (!d || d.id !== e.pointerId) return
    const dx = e.clientX - d.x
    const dy = e.clientY - d.y
    if (!d.active) {
      if (Math.hypot(dx, dy) < 3) return
      d.active = true
      setDragging(true)
      setHover(null)
      try {
        e.currentTarget.setPointerCapture(e.pointerId)
      } catch {
        /* pointer already released */
      }
    }
    d.x = e.clientX
    d.y = e.clientY
    setView((v) => (circular ? { k: v.k, tx: v.tx + dx, ty: v.ty + dy } : { k: v.k, tx: clampLinear(v.tx + dx, v.k, W), ty: 0 }))
  }

  const endDrag = (): void => {
    if (drag.current && drag.current.active) setDragging(false)
    drag.current = null
  }

  const onSegmentClick = props.onSegmentClick
  const atHome = view.k === 1 && Math.abs(view.tx) < 0.5 && Math.abs(view.ty) < 0.5 && Math.abs(Math.sin(rotation / 2)) < 0.002

  let tip: React.ReactElement | null = null
  if (hover && !dragging) {
    if (hover.kind === 'segment') {
      const seg = segments.find((s) => s.id === hover.id)
      const ext = seg ? extents.get(seg.id) : undefined
      if (seg && ext) {
        const startBp = ext.start + 1
        const endBp = ext.wraps && ext.span >= total ? total : ((ext.start + ext.span - 1) % total) + 1
        tip = (
          <>
            <div style={{ fontWeight: 600 }}>
              <Swatch color={seg.color} />
              {seg.name}
            </div>
            <div style={TIP_MUTED}>
              {formatNumber(startBp)} to {formatNumber(endBp)} bp
              {ext.wraps ? ' (through the origin)' : ''}
            </div>
            <div style={TIP_MUTED}>Length {formatBp(ext.span)}</div>
            {seg.detail ? <div style={{ marginTop: 3 }}>{seg.detail}</div> : null}
          </>
        )
      }
    } else if (hover.kind === 'marker') {
      const m = markers.find((x) => x.id === hover.id)
      if (m) {
        tip = (
          <>
            <div style={{ fontWeight: 600, color: m.color }}>
              {m.label}
              {m.count > 1 ? <span style={{ ...TIP_MUTED, fontWeight: 400 }}> {`×${m.count}`}</span> : null}
            </div>
            {m.tooltip && m.tooltip !== m.label ? <div>{m.tooltip}</div> : null}
            <div style={TIP_MUTED}>Position {formatBp(m.position)}</div>
          </>
        )
      }
    } else {
      const iv = intervals[hover.index]
      if (iv) {
        const over = segments.filter((s) => {
          const ext = extents.get(s.id)
          return ext ? intervalOverlapsExtent(iv, ext, total) : false
        })
        tip = (
          <>
            <div style={{ fontWeight: 600 }}>Fragment: {formatBp(iv.span)}</div>
            <div style={TIP_MUTED}>
              {formatNumber(iv.from)} to {formatNumber(iv.to)} bp
              {iv.wraps ? ' (through the origin)' : ''}
            </div>
            {over.length > 0 ? (
              <div style={{ marginTop: 3, paddingTop: 3, borderTop: `1px solid ${MAP_INK.border}` }}>
                {over.slice(0, 5).map((s) => (
                  <div key={s.id}>
                    <Swatch color={s.color} />
                    {s.name}
                  </div>
                ))}
                {over.length > 5 ? <div style={TIP_MUTED}>and {over.length - 5} more</div> : null}
              </div>
            ) : null}
          </>
        )
      }
    }
  }

  const scene: SceneProps = {
    uid,
    W,
    H,
    total,
    title,
    lengthLabel,
    segments,
    markers,
    extents,
    intervals,
    rowCount,
    view,
    rotation,
    hover: dragging ? null : hover,
    setHover,
    emptyMarkersHint: props.emptyMarkersHint,
    onSegmentClick: onSegmentClick ? (seg) => onSegmentClick(given.find((s) => s.id === seg.id) ?? seg) : undefined,
    onMarkerClick: props.onMarkerClick,
    selectedSegmentId: props.selectedSegmentId,
  }

  return (
    <div
      ref={hostRef}
      className={props.className}
      style={{
        position: 'relative',
        width: props.width ?? '100%',
        height: props.height ?? '100%',
        overflow: 'hidden',
        background: MAP_INK.bg,
        color: MAP_INK.text,
        fontFamily: FONT,
        userSelect: 'none',
        touchAction: 'none',
        cursor: dragging ? 'grabbing' : 'default',
        ...props.style,
      }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onPointerLeave={() => setHover(null)}
    >
      {ready ? (
        <svg
          data-map={props.dataMap ?? mode}
          width={W}
          height={H}
          viewBox={`0 0 ${W} ${H}`}
          role="img"
          aria-label={`${title}, ${lengthLabel}`}
          style={{ display: 'block' }}
        >
          {circular ? <CircularScene {...scene} /> : <LinearScene {...scene} />}
        </svg>
      ) : null}
      {ready && !atHome ? (
        <button
          type="button"
          className="bp3-button bp3-small bp3-icon-reset"
          title="Reset view"
          aria-label="Reset view"
          onClick={resetView}
          style={{ position: 'absolute', right: 6, bottom: 6 }}
        />
      ) : null}
      {tip ? (
        <div ref={tipRef} role="tooltip" style={TIP_STYLE}>
          {tip}
        </div>
      ) : null}
    </div>
  )
}
