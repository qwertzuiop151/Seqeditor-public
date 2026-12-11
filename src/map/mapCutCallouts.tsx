// Shared visual primitives for cut-site callout pills and dark-mode ink palette
// across the unified plasmid maps (PlasmidMapView, CircularMap, LinearMap).
import * as React from 'react'
import { estimateTextWidth, fitText, type TrackMarker } from './ringTrackLayout'
import { CHROME_BG, CHROME_BORDER, CHROME_INPUT_BG, CHROME_MUTED, CHROME_TEXT } from '../ui/chromeColors'

export const MAP_INK = {
  bg: CHROME_INPUT_BG,
  surface: CHROME_BG,
  text: CHROME_TEXT,
  muted: CHROME_MUTED,
  border: CHROME_BORDER,
  accent: '#4a90d9',
  line: '#f4f7fb',
  kerf: 'rgba(5,7,11,0.92)',
  hair: 'rgba(232,236,242,0.58)',
  hairDim: 'rgba(232,236,242,0.2)',
} as const

export const PILL_FONT = 10.5
const PILL_PAD_X = 6

export const n2 = (v: number): number => Math.round(v * 100) / 100

export interface PillSpec {
  text: string
  textWidth: number
  countText: string
  countWidth: number
  width: number
}

/** Clean enzyme callout pill: just the enzyme name and optional ×N count when cutting more than once. */
export function pillSpecForMarker(marker: Pick<TrackMarker, 'label' | 'count'>, maxWidth: number): PillSpec {
  const fixed = PILL_PAD_X * 2
  let countText = marker.count > 1 ? `×${marker.count}` : ''
  let countWidth = countText ? estimateTextWidth(countText, PILL_FONT - 1.5) + 3 : 0
  const full = estimateTextWidth(marker.label, PILL_FONT)
  if (fixed + full + countWidth > maxWidth) {
    countText = ''
    countWidth = 0
  }
  const text = fitText(marker.label, PILL_FONT, maxWidth - fixed - countWidth) || '…'
  const textWidth = estimateTextWidth(text, PILL_FONT)
  return { text, textWidth, countText, countWidth, width: fixed + textWidth + countWidth }
}

export function CutCalloutPill(p: {
  x0: number
  y: number
  height: number
  spec: PillSpec
  color: string
  active?: boolean
  dim?: boolean
  title?: string
}): React.ReactElement {
  const { spec, x0, y, height } = p
  const tx = x0 + PILL_PAD_X
  const fontSize = height < 13 ? 9.5 : PILL_FONT
  return (
    <g opacity={p.dim ? 0.45 : 1}>
      {p.title ? <title>{p.title}</title> : null}
      <rect
        x={n2(x0)}
        y={n2(y - height / 2)}
        width={n2(spec.width)}
        height={n2(height)}
        rx={height / 2}
        fill={p.active ? '#1b2a3d' : MAP_INK.surface}
        stroke={p.active ? MAP_INK.accent : 'rgba(255,255,255,0.16)'}
        strokeWidth={1}
      />
      <text x={n2(tx)} y={n2(y)} dominantBaseline="central" fontSize={fontSize} fontWeight={500} fill={p.active ? '#ffffff' : p.color}>
        {spec.text}
      </text>
      {spec.countText ? (
        <text x={n2(tx + spec.textWidth + 3)} y={n2(y)} dominantBaseline="central" fontSize={fontSize - 1.5} fill={MAP_INK.muted}>
          {spec.countText}
        </text>
      ) : null}
    </g>
  )
}
