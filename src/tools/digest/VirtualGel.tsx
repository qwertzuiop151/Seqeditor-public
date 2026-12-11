// A simple SVG agarose-gel simulation: one lane per digest combo (+ a MW ladder), bands placed by
// log-scaled migration (bigger fragments migrate less → sit higher) and drawn WHITE on dark, at an
// opacity proportional to fragment length — a stained gel, not a chart (see `bandOpacity`). Every
// band looks the same, and there is no way to make one look different: on a real gel they all do,
// so anything singled out would read as a property of the DNA. Lane labels are the actual
// enzyme combinations, drawn HORIZONTALLY below each lane and wrapped onto multiple lines when a
// combination is too long; the label zone height feeds the window's fit-to-content sizing.
import type { CSSProperties } from 'react'
// The gel MODEL lives in comparator.ts — where a fragment lands, whether it can be seen, and how
// bright it is. This file only draws what that model says.
import { bandOpacity } from './comparator'

export interface GelLane {
  label: string
  fragments: number[]
}

// THE GEL IS HOMOGENEOUS: nothing in it singles out a band, and there is no way to ask it to
// (2026-08-21). A `highlight` prop drew an amber arrowhead beside an off-target PCR band
// for about twenty minutes; the answer was that a second band IS the finding — "if there are two
// lanes with two bands then the PCR can only have gone wrong, you work that out yourself". Pointing
// at the only band that could be meant adds nothing and breaks the one property that makes the
// picture read as a gel. The PCR table beside it does not name an "off-target" either any more
// (2026-10-11): which product was intended is the user's call.


// The lab's ladder: Thermo GeneRuler 1 kb (SM0311), all fourteen fragments, always drawn in full
// (2026-10-11: it goes up to 10000). It used to be cut at 1.5x the construct length, which
// dropped 8 and 10 kb on every plasmid under 5.3 kb and made it look like a different ladder.
const LADDER = [10000, 8000, 6000, 5000, 4000, 3500, 3000, 2500, 2000, 1500, 1000, 750, 500, 250]
// The orientation bands. GeneRuler 1 kb carries THREE reference fragments at higher mass, 6000,
// 3000 and 1000 bp (manual MAN0013004), so they stand out and one can count up and down from them
// without reading the numbers. 6000 was missing here until 2026-10-11.
const REFERENCE_BANDS = new Set([6000, 3000, 1000])
const LANE_W = 96
const LINE_H = 13
const MAX_CHARS = 15 // chars per label line at this lane width / font size

const MAX_LINES = 3 // a label taller than this ends in an ellipsis (the whole label is the tooltip)

/** One chunk that is wider than a lane, broken at its spaces; a single word wider than a lane is cut. */
function breakAtSpaces(chunk: string): string[] {
  const out: string[] = []
  let cur = ''
  for (const w of chunk.split(' ')) {
    const word = w.length > MAX_CHARS ? `${w.slice(0, MAX_CHARS - 1)}…` : w
    if (cur && `${cur} ${word}`.length > MAX_CHARS) {
      out.push(cur)
      cur = word
    } else {
      cur = cur ? `${cur} ${word}` : word
    }
  }
  if (cur) out.push(cur)
  return out
}

/**
 * Greedily wrap a label onto lines ≤ MAX_CHARS wide: an "A + B + C" combo breaks at its " + ", and what is still too wide for a lane
 * (the name of a part, "enhanced GFP with monomerizing A206K") breaks at its spaces. Without that the names of neighbouring lanes
 * were drawn into one another. At most MAX_LINES lines; the last one ends in an ellipsis when more would follow.
 */
export function wrapLabel(text: string): string[] {
  const parts = text.split(' + ')
  const lines: string[] = []
  let cur = ''
  parts.forEach((p, i) => {
    const chunk = p + (i < parts.length - 1 ? ' +' : '')
    const candidate = cur ? `${cur} ${chunk}` : chunk
    if (candidate.length > MAX_CHARS && cur) {
      lines.push(cur)
      cur = chunk
    } else {
      cur = candidate
    }
  })
  if (cur) lines.push(cur)
  const wrapped = lines.flatMap((l) => (l.length > MAX_CHARS ? breakAtSpaces(l) : [l]))
  if (wrapped.length <= MAX_LINES) return wrapped
  const kept = wrapped.slice(0, MAX_LINES)
  const last = kept[MAX_LINES - 1]
  kept[MAX_LINES - 1] = `${last.length >= MAX_CHARS ? last.slice(0, MAX_CHARS - 1) : last}…`
  return kept
}

export default function VirtualGel({
  lanes,
  seqLen,
  dataTour,
  minLabelLines,
}: {
  lanes: GelLane[]
  seqLen: number
  /** The `data-tour` value of the drawing when a tour step points at it (src/tour/tourDefs.ts). */
  dataTour?: string
  /** Reserve at least this many label lines so switching between 1-line and 2-line lane labels does not shift content below the gel. */
  minLabelLines?: number
}) {
  const ladder = LADDER
  const bpMax = Math.max(seqLen * 1.5, LADDER[0])
  const bpMin = 100
  const gutter = 62
  const top = 24
  const bandsBottom = 300

  // The exposure reference: the biggest fragment anywhere in the SAMPLE lanes. The ladder is left
  // out of it — its bands are loaded to their own recipe, not cut from the construct, so letting a
  // 10 kb rung set the scale would dim every real band by something that is not part of the sample.
  const brightestBp = Math.max(0, ...lanes.flatMap((l) => l.fragments))

  const laneLines = ['Ladder', ...lanes.map((l) => l.label)].map(wrapLabel)
  const maxLines = Math.max(minLabelLines ?? 1, ...laneLines.map((l) => l.length))
  const labelZone = maxLines * LINE_H + 14
  const width = gutter + (lanes.length + 1) * LANE_W + 16
  const height = bandsBottom + labelZone + 8

  const yFor = (bp: number) => {
    const t = (Math.log10(Math.max(bp, bpMin)) - Math.log10(bpMin)) / (Math.log10(bpMax) - Math.log10(bpMin))
    return bandsBottom - t * (bandsBottom - top)
  }
  const laneX = (i: number) => gutter + i * LANE_W + LANE_W / 2

  const label = (lines: string[], x: number, active: boolean, full?: string) => (
    <text x={x} y={bandsBottom + 15} textAnchor="middle" fill={active ? '#cbd6e2' : '#9fb2c8'} fontSize={11}>
      {full && <title>{full}</title>}
      {lines.map((ln, i) => (
        <tspan key={i} x={x} dy={i === 0 ? 0 : LINE_H}>{ln}</tspan>
      ))}
    </text>
  )

  return (
    <div style={wrap}>
      <svg width={width} height={height} style={{ display: 'block' }} data-tour={dataTour}>
        <text x={gutter - 8} y={top - 8} fill="#9fb2c8" fontSize={11} textAnchor="end">bp</text>
        {ladder.map((bp) => {
          const y = yFor(bp)
          return (
            <g key={`L${bp}`}>
              <line x1={gutter - 30} y1={y} x2={gutter - 18} y2={y} stroke="#8aa" strokeWidth={2} />
              <text x={gutter - 34} y={y + 3} fill="#9fb2c8" fontSize={10} textAnchor="end">{bp}</text>
            </g>
          )
        })}
        {ladder.map((bp) => {
          const ref = REFERENCE_BANDS.has(bp)
          const h = ref ? 5 : 3
          return (
            <rect
              key={`lad${bp}`}
              x={laneX(0) - (ref ? 28 : 26)}
              y={yFor(bp) - h / 2}
              width={ref ? 56 : 52}
              height={h}
              fill="#ffffff"
              opacity={ref ? 0.95 : 0.5}
              rx={1}
            >
              <title>{`${bp} bp${ref ? ' (reference band)' : ''}`}</title>
            </rect>
          )
        })}
        {label(laneLines[0], laneX(0), false)}

        {lanes.map((lane, li) => {
          const x = laneX(li + 1)
          return (
            <g key={lane.label + li}>
              {lane.fragments.map((bp, bi) => (
                <rect
                  key={bi}
                  x={x - 30}
                  y={yFor(bp) - 2}
                  width={60}
                  height={4}
                  fill="#ffffff"
                  rx={1.5}
                  opacity={bandOpacity(bp, brightestBp)}
                >
                  <title>{`${bp} bp`}</title>
                </rect>
              ))}
              {label(laneLines[li + 1], x, true, lane.label)}
            </g>
          )
        })}
      </svg>
    </div>
  )
}

// Natural size (no internal scroll) so the whole gel drives the window's fit-to-content sizing.
const wrap: CSSProperties = { width: 'max-content', background: '#12151a', borderRadius: 6, padding: 8 }
