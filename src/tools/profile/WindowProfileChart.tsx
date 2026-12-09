// A window profile along a construct with the construct's FEATURES drawn on the same x-axis underneath: the chart of the GC profile
// (issue #50) and of the Local structure profile (issue #217). The caller computes the bands (windowSeries.ts) and says how the
// y-axis reads; this draws the band (lowest to highest window per pixel column), the mean line, an optional reference line, the
// hover cursor, the ruler and the feature track.
//
// WHY THE TRACK IS DRAWN HERE instead of embedding <LinearMap>: alignment is the entire point of putting a map under the plot, and
// LinearMap carries its own zoom/pan state — the moment the user scrolled it, the two axes would disagree. So the track shares this
// chart's x mapping and reuses the SHARED map layer for everything else: the same annotations + visibility filter
// (useMapModel), colours, stacking, glyphs, hover tooltip and click-to-select. Primers are left out on purpose (user, 2026-07-25).
// Everything is drawn in real pixels off a measured width, so plot and track line up exactly.
import { useMemo, useState } from 'react'
import { useMapModel } from '../../map/useMapModel'
import { isPrimerAnnotation } from '../../map/annotations'
import { assignRows } from '../../map/stacking'
import { arrowPath, thinLinePath, shapeKindFor, splitAcrossOrigin, fitLabel } from '../../map/shapes'
import { annotationMouseProps } from '../../map/mapInteraction'
import FeatureTooltip, { type HoverState } from '../../map/FeatureTooltip'
import { formatNumber } from '../../util/formatNumber'
import type { ProfileBand } from './windowSeries'

export const PROFILE_PAD = { left: 46, right: 14, top: 12 }
const PLOT_H = 200
const RULER_H = 18
const ROW_H = 14
const ROW_GAP = 3
const HEAD_PX = 6
export const PROFILE_ACCENT = '#7fb2e5'
/** The surface of the windows that draw a profile (GC content, local structure): the background of the window and of the bar at its top that stays in view (toolStickyBar). */
export const PROFILE_SURFACE = '#161a21'
const REFERENCE = '#e4a15c'

/** Plot width for a chart of `width` px: the number of columns to aggregate the series into. */
export const profilePlotWidth = (width: number) => width - PROFILE_PAD.left - PROFILE_PAD.right

export interface ProfileTick {
  value: number
  label: string
  dashed?: boolean
}

export interface WindowProfileChartProps {
  /** The source window: the feature track reads its live annotations, and a click on a feature selects there. */
  editorName: string
  len: number
  width: number
  bands: readonly ProfileBand[]
  /** Value drawn at the top and at the bottom of the plot. */
  yTop: number
  yBottom: number
  ticks: readonly ProfileTick[]
  /** A dashed horizontal line, e.g. the whole-construct value. */
  reference?: number | null
  className?: string
  /** The `data-tour` value of the plot when a tour step points at it (src/tour/tourDefs.ts). */
  dataTour?: string
  /** The column under the mouse, or null. */
  readout: ProfileBand | null
  onHover: (position: number | null) => void
  onPick: (position: number) => void
}

export default function WindowProfileChart(props: WindowProfileChartProps) {
  const { editorName, len, width, bands, yTop, yBottom, ticks, reference, readout } = props
  const [hover, setHover] = useState<HoverState | null>(null)
  const plotW = profilePlotWidth(width)

  const { annotations } = useMapModel(editorName)
  // NOT `kind !== 'primer'`: our own primers are typed PCR_primer and arrive in the FEATURES bucket (2026-07-25).
  const features = useMemo(() => annotations.filter((a) => !isPrimerAnnotation(a)), [annotations])
  const stack = useMemo(() => assignRows(features.map((f) => ({ start: f.start, end: f.end })), len), [features, len])
  const trackH = Math.max(1, stack.rowCount) * (ROW_H + ROW_GAP)
  const trackTop = PROFILE_PAD.top + PLOT_H + RULER_H
  const svgH = trackTop + trackH + 8

  const xOf = (position1Based: number) => PROFILE_PAD.left + (len <= 1 ? 0 : ((position1Based - 1) / (len - 1)) * plotW)
  const xOfBp0 = (bp0: number) => xOf(bp0 + 1)
  const span = yTop - yBottom || 1
  const yOf = (v: number) => PROFILE_PAD.top + ((yTop - v) / span) * PLOT_H

  // A filled band from the lowest to the highest window in each pixel column, and the mean on top: the band carries a narrow dip
  // through the downsampling.
  const { meanPath, bandPath } = useMemo(() => {
    let mean = ''
    let top = ''
    let bottom = ''
    bands.forEach((b, i) => {
      const x = xOf(b.position).toFixed(2)
      mean += `${i ? 'L' : 'M'}${x} ${yOf(b.mean).toFixed(2)}`
      top += `${i ? 'L' : 'M'}${x} ${yOf(b.max).toFixed(2)}`
      bottom = `L${x} ${yOf(b.min).toFixed(2)}` + bottom
    })
    return { meanPath: mean, bandPath: top && `${top}${bottom}Z` }
    // a pure function of the bands, the pixel box and the y-axis
  }, [bands, len, width, yTop, yBottom])

  const positionFromEvent = (e: React.MouseEvent<SVGSVGElement>): number | null => {
    if (len === 0) return null
    const rect = e.currentTarget.getBoundingClientRect()
    const t = (e.clientX - rect.left - PROFILE_PAD.left) / plotW
    if (t < 0 || t > 1) return null
    return Math.round(1 + t * (len - 1))
  }

  return (
    <>
      <svg
        className={props.className}
        data-tour={props.dataTour}
        width={width}
        height={svgH}
        style={{ display: 'block', cursor: 'crosshair' }}
        onMouseMove={(e) => props.onHover(positionFromEvent(e))}
        onMouseLeave={() => props.onHover(null)}
        onClick={(e) => {
          const position = positionFromEvent(e)
          if (position != null) props.onPick(position)
        }}
      >
        <rect x={PROFILE_PAD.left} y={PROFILE_PAD.top} width={plotW} height={PLOT_H} fill="#0e1116" stroke="rgba(255,255,255,0.08)" />
        {ticks.map((t) => (
          <g key={t.value}>
            <line x1={PROFILE_PAD.left} x2={width - PROFILE_PAD.right} y1={yOf(t.value)} y2={yOf(t.value)} stroke="rgba(255,255,255,0.09)" strokeDasharray={t.dashed ? '4 4' : undefined} />
            <text x={PROFILE_PAD.left - 8} y={yOf(t.value) + 4} textAnchor="end" fill="rgba(255,255,255,0.5)" fontSize={11} style={{ userSelect: 'none' }}>
              {t.label}
            </text>
          </g>
        ))}
        {reference != null && (
          <line x1={PROFILE_PAD.left} x2={width - PROFILE_PAD.right} y1={yOf(reference)} y2={yOf(reference)} stroke={REFERENCE} strokeOpacity={0.75} strokeDasharray="6 5" />
        )}
        {bandPath && <path d={bandPath} fill={PROFILE_ACCENT} fillOpacity={0.28} stroke="none" />}
        <path d={meanPath} fill="none" stroke={PROFILE_ACCENT} strokeWidth={1.4} />
        {readout && (
          <g>
            <line x1={xOf(readout.position)} x2={xOf(readout.position)} y1={PROFILE_PAD.top} y2={PROFILE_PAD.top + PLOT_H} stroke="rgba(255,255,255,0.35)" />
            <circle cx={xOf(readout.position)} cy={yOf(readout.mean)} r={3} fill="#eaf1fa" />
          </g>
        )}

        {/* x ruler, shared by the plot above and the feature track below */}
        {[0, 0.25, 0.5, 0.75, 1].map((t) => {
          const position = Math.round(1 + t * Math.max(0, len - 1))
          return (
            <text key={t} x={xOf(position)} y={PROFILE_PAD.top + PLOT_H + 14} textAnchor={t === 0 ? 'start' : t === 1 ? 'end' : 'middle'} fill="rgba(255,255,255,0.5)" fontSize={11} style={{ userSelect: 'none' }}>
              {formatNumber(position)}
            </text>
          )
        })}

        {/* --- feature track, same x-axis as the plot --- */}
        <g>
          {features.map((ann, i) => {
            const row = stack.rows[i] ?? 0
            const y = trackTop + row * (ROW_H + ROW_GAP)
            const kind = shapeKindFor(ann)
            const mouse = annotationMouseProps(ann, editorName, setHover)
            // An origin-spanning feature is drawn as its two visible pieces (same helper the linear map uses).
            return splitAcrossOrigin(ann.start, ann.end, len).map((piece, j) => {
              // BpSpan is half-open [from, to) — the same convention the linear map draws with.
              const x0 = xOfBp0(piece.from)
              const x1 = Math.max(x0 + 2, xOfBp0(piece.to))
              const d = kind === 'thin-line' ? thinLinePath(x0, x1, y + ROW_H / 2, ann.forward, HEAD_PX) : arrowPath(x0, x1, y, ROW_H, ann.forward, HEAD_PX)
              const label = fitLabel(ann.name, x1 - x0)
              return (
                <g key={`${ann.id}-${j}`} {...mouse} style={{ cursor: 'pointer' }}>
                  <path d={d} fill={ann.color} stroke="rgba(0,0,0,0.45)" strokeWidth={0.5} />
                  {label && (
                    <text x={(x0 + x1) / 2} y={y + ROW_H - 3.5} textAnchor="middle" fontSize={10} fill="#10151c" style={{ pointerEvents: 'none', userSelect: 'none' }}>
                      {label}
                    </text>
                  )}
                </g>
              )
            })
          })}
          {features.length === 0 && (
            <text x={PROFILE_PAD.left} y={trackTop + 12} fontSize={11} fill="rgba(255,255,255,0.4)">
              No features.
            </text>
          )}
        </g>
      </svg>
      <FeatureTooltip hover={hover} />
    </>
  )
}
