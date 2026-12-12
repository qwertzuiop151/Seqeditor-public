import { memo } from 'react'
import type { TraceData } from './types'
import { CHROM_H, CHROM_BG } from './alignment-utils'
import { BASE_COLORS, BASES, type Base } from './base-colors'
import { displayedChannels, localEndSlopes } from './chromatogramMath'
import { formatDoublePeakLabel, type DoublePeakHit } from './doublePeaks'

interface Props {
  trace: TraceData
  alignedSeq: string
  chPx: number
  // For the k-th non-gap base of alignedSeq, the index of its base in the read's original
  // trace (trace.peaks), already in display orientation. This is what keeps the trace
  // aligned to the letters even when weak-insertion bases were dropped or the read reversed.
  baseIndices: number[]
  // Reversed reads: the displayed letters are the reverse complement of the forward trace,
  // so mirror the x-axis (falls out of baseIndices) and swap channels (A<->T, G<->C) so the
  // peak colours match the displayed bases.
  isReversed: boolean
  // Draw the low-quality ends that were trimmed off before alignment, IN PLACE: continuing the trace
  // past the read's first and last aligned base at the same bases-per-pixel (see below).
  showTrimmed: boolean
  /** Flagged chromatogram double peaks on this read (Issue #172). */
  doublePeaks?: readonly DoublePeakHit[]
}


/**
 * Whether the component below will draw ANYTHING. The left name column reserves the chromatogram's
 * height from its own copy of the conditions, and the two must not be able to disagree: if the left
 * side reserves 220-450 px that the right side does not draw, every row underneath slides against
 * its own name. The reference row is the case that would hit it first — it has no baseIndices.
 */
export function chromatogramWillRender(trace: TraceData | null | undefined, baseIndices: number[] | undefined): boolean {
  if (!trace || !trace.peaks.length) return false
  return (baseIndices?.length ?? 0) > 0
}


/** Gap columns between two neighbouring bases of a read from which the trace is broken, not stretched. */
const GAP_BREAK_COLS = 3

/**
 * Px per sample at control point `j`, read off its neighbours of the SAME run on the side away from a
 * break (`dir` -1: the points before it, 1: the points after it). Falls back to the other side, then to 0.
 */
function sideSlope(cp: Array<{ s: number; x: number; run: number }>, j: number, dir: -1 | 1): number {
  const span = 6
  for (const d of [dir, -dir]) {
    let k = j
    while (Math.abs(k + d - j) <= span && cp[k + d] && cp[k + d].run === cp[j].run) k += d
    if (k !== j && cp[k].s !== cp[j].s) return (cp[k].x - cp[j].x) / (cp[k].s - cp[j].s)
  }
  return 0
}

function AlignedChromatogram({
  trace, alignedSeq, chPx, baseIndices, isReversed, showTrimmed, doublePeaks,
}: Props) {
  const peaks = trace.peaks
  if (!peaks.length) return null

  const preTrimPeaks  = trace.preTrimPeaks  ?? []
  const postTrimPeaks = trace.postTrimPeaks ?? []

  // Column of each non-gap base, in display order (left -> right)
  const baseToCol: number[] = []
  for (let col = 0; col < alignedSeq.length; col++)
    if (alignedSeq[col] !== '-') baseToCol.push(col)

  const M = Math.min(baseToCol.length, baseIndices.length)
  if (M === 0) return null

  const svgW   = alignedSeq.length * chPx
  const traceH = CHROM_H - 4

  // Reversed reads display the reverse complement, so read each colour curve from the
  // complementary channel — green (A) follows the forward T channel, etc. (An inverted stretch shows the
  // read's own bases since 2026-11-03, so it needs no swap of its own.)
  const channels = displayedChannels(trace, isReversed)
  const channelFor = (base: Base): number[] => channels[base]

  // Control points: pair each displayed base's trace sample with its column centre, then
  // sort by sample so we can interpolate. For reversed reads the x values come out
  // descending, which mirrors the trace automatically.
  //
  // A read cut at the ORIGIN (issue #106) is two runs: its bases jump in the read's own order from
  // one end to the other at the seam (pDC131_II: displayed base 1871 is read base 0, base 1872 is
  // read base 3689). Interpolating sample -> x across that jump drew the few samples between the
  // two runs as ONE peak stretched over the whole construct (issue #146). So each control point
  // carries its run, and the sample interval between two neighbours from different runs is not drawn.
  //
  // A STRETCH OF GAP COLUMNS IN THE READ IS A BREAK TOO (issue #202, 13.11.2026). Two neighbouring bases
  // of the read can stand far apart in the alignment: a deletion in the clone, or columns another read
  // inserted. The dozen samples between their two peaks were stretched over all of those columns
  // (pDK590: one flat line per channel across a 1,590-column deletion). Nothing was sequenced there,
  // so nothing is drawn there: each side keeps its own half of the gap between the two peaks, at its
  // own pitch, and the trace stops (see t2x).
  const SEAM_JUMP = 20 // read-index step that is a seam, not a pruned insertion base
  const cp: Array<{ s: number; x: number; run: number }> = []
  let run = 0
  for (let k = 0; k < M; k++) {
    if (k > 0 && (Math.abs(baseIndices[k] - baseIndices[k - 1]) > SEAM_JUMP || baseToCol[k] - baseToCol[k - 1] > GAP_BREAK_COLS)) run++
    const s = peaks[baseIndices[k]]
    if (s == null) continue
    cp.push({ s, x: baseToCol[k] * chPx + chPx / 2, run })
  }
  if (!cp.length) return null
  cp.sort((a, b) => a.s - b.s)
  const SAMP = cp.map(p => p.s)
  const XS   = cp.map(p => p.x)
  const n = SAMP.length
  // A break between two control points that are neighbours by sample: the samples up to the middle
  // belong to the peak before it, the rest to the peak after it, each drawn at its own side's pitch
  // (px per sample, taken from the nearest control points of the same run).
  type Seam = { a: number; b: number; mid: number; xa: number; xb: number; slopeA: number; slopeB: number }
  const seams: Seam[] = []
  for (let j = 0; j + 1 < n; j++) {
    if (cp[j].run === cp[j + 1].run) continue
    seams.push({
      a: SAMP[j], b: SAMP[j + 1], mid: (SAMP[j] + SAMP[j + 1]) / 2, xa: XS[j], xb: XS[j + 1],
      slopeA: sideSlope(cp, j, -1), slopeB: sideSlope(cp, j + 1, 1),
    })
  }
  const seamAt = (t: number): Seam | null => {
    for (const sm of seams) if (t > sm.a && t < sm.b) return sm
    return null
  }

  // Piecewise-linear: trace sample t -> screen x (over the sorted control points)
  function t2x(t: number): number {
    if (n === 1) return XS[0]
    if (t <= SAMP[0])     return XS[0] + (t - SAMP[0]) * (XS[1] - XS[0]) / ((SAMP[1] - SAMP[0]) || 1)
    if (t >= SAMP[n - 1]) return XS[n - 1] + (t - SAMP[n - 1]) * (XS[n - 1] - XS[n - 2]) / ((SAMP[n - 1] - SAMP[n - 2]) || 1)
    const sm = seamAt(t)
    if (sm) return t <= sm.mid ? sm.xa + (t - sm.a) * sm.slopeA : sm.xb + (t - sm.b) * sm.slopeB
    let lo = 0, hi = n - 2
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (SAMP[mid + 1] <= t) lo = mid + 1
      else hi = mid
    }
    const frac = (t - SAMP[lo]) / ((SAMP[lo + 1] - SAMP[lo]) || 1)
    return XS[lo] + frac * (XS[lo + 1] - XS[lo])
  }

  const first = SAMP[0], last2 = SAMP[n - 1]

  // Normalize to the visible sample range so traces fill the full height
  let maxVal = 1
  for (const ch of [trace.A, trace.T, trace.G, trace.C])
    for (let i = first; i <= last2; i++) if (ch[i] > maxVal) maxVal = ch[i]
  const normY = (h: number) => (v: number) => h - (v / maxVal) * h
  const step = Math.max(1, Math.round((last2 - first) / Math.max(svgW, 4000)))

  // THE TRACE IS DRAWN IN SHORT PIECES (2026-09-27). One polyline per channel spanned the whole
  // alignment (27 000 px on pDC134), and Chromium can only skip painting an element that lies wholly
  // outside the visible area — so every sideways scroll step, which re-renders the letter columns and
  // repaints the scroller, re-recorded all four full-length paths of every open trace. Measured in the
  // packaged build, six real traces: 14 fps scrolling sideways, 81 fps with the paths hidden
  // (dev/harness/align-scroll-fps.cjs). Pieces of ~CHUNK_PX, each sharing its first point with the
  // previous piece's last so the line stays continuous, are culled individually.
  const CHUNK_PX = 400
  const toPointChunks = (ch: number[]): string[] => {
    const chunks: string[] = []
    let pts: string[] = []
    let chunkStartX = -Infinity
    let prev = ''
    let side = '' // which half of which break the previous sample was in
    for (let i = first; i <= last2; i += step) {
      const sm = seamAt(i)
      const nowSide = sm ? `${sm.a}${i <= sm.mid ? 'L' : 'R'}` : ''
      if (sm && side !== nowSide && nowSide.endsWith('R')) {
        // The far half of a break: close the piece and start fresh (no shared point, no line across).
        if (pts.length > 1) chunks.push(pts.join(' '))
        pts = []
        prev = ''
      }
      side = nowSide
      const x = t2x(i)
      const p = `${x.toFixed(1)},${normY(traceH)(ch[i] ?? 0).toFixed(1)}`
      if (pts.length && Math.abs(x - chunkStartX) >= CHUNK_PX) {
        chunks.push(pts.join(' '))
        pts = [prev]
        chunkStartX = x
      }
      if (!pts.length) chunkStartX = x
      pts.push(p)
      prev = p
    }
    if (pts.length > 1) chunks.push(pts.join(' '))
    return chunks
  }

  // THE TRIMMED ENDS (reworked 2026-09-27). They used to be drawn in two extra strips above and below,
  // each stretching its ~20-80 trimmed bases over the WHOLE alignment width — waves with no relation
  // to any column (reported: two new, extremely stretched chromatograms). A trimmed base was
  // never aligned, so it has no column; what it does have is a POSITION: right before the first
  // aligned base, or right after the last, in the read's own order. So the trace simply continues
  // there, at the read's average samples-per-column, in its own orientation (for a reversed read the
  // slope is negative and the pre-trim end lands on the RIGHT, as it should). Shaded and dimmed,
  // because these bases were judged too poor to align; no column letters are claimed for them.
  // The slope is taken LOCALLY at each end (review 2026-11-03): taken from the first to the last
  // control point it crossed the seam of an origin-cut read, came out with the wrong sign and drew
  // both trimmed ends on top of the read's own aligned trace.
  const { before: slopeBefore, after: slopeAfter } = localEndSlopes(cp)
  const xBefore = (t: number) => XS[0] + (t - SAMP[0]) * slopeBefore
  const xAfter = (t: number) => XS[n - 1] + (t - SAMP[n - 1]) * slopeAfter
  const slope = Math.max(Math.abs(slopeBefore), Math.abs(slopeAfter))
  const halfPitch = slope > 0 ? chPx / 2 / slope : 0 // samples per half column
  const preFrom = preTrimPeaks.length ? Math.max(0, Math.round(preTrimPeaks[0] - halfPitch)) : first
  const postTo = postTrimPeaks.length ? Math.min(trace.A.length - 1, Math.round(postTrimPeaks[postTrimPeaks.length - 1] + halfPitch)) : last2
  const clampY = (h: number) => (v: number) => Math.max(0, normY(h)(v))
  const toPointsRange = (ch: number[], from: number, to: number, xOf: (t: number) => number) => {
    const pts: string[] = []
    for (let i = from; i <= to; i += step) pts.push(`${xOf(i).toFixed(1)},${clampY(traceH)(ch[i] ?? 0).toFixed(1)}`)
    return pts.join(' ')
  }
  const trimmedSpans: Array<{ from: number; to: number; xOf: (t: number) => number; peaks: number[] }> = []
  if (showTrimmed && preTrimPeaks.length) trimmedSpans.push({ from: preFrom, to: first, xOf: xBefore, peaks: preTrimPeaks })
  if (showTrimmed && postTrimPeaks.length) trimmedSpans.push({ from: last2, to: postTo, xOf: xAfter, peaks: postTrimPeaks })

  return (
    <div>
      {/* Main aligned chromatogram */}
      {/* ONE dark background over the whole strip (2026-09-27: the lighter panel colour that
          showed through in 2.8.1 looked lighter, which was not wanted). Uniform: no gap-column
          shading and no tint, which is what had made it two-toned. */}
      <div style={{ height: CHROM_H, overflow: 'hidden', width: svgW, background: CHROM_BG }}>
        <svg width={svgW} height={CHROM_H} style={{ display: 'block' }}>
          {/* NO column shading at all (2026-09-27: lighter and darker bands, patterned). Gap
              columns used to be shaded, so every deletion in this read and every insertion in another
              drew a band; the letters row already shows the gap, the trace needs no second marker. */}
          {/* Trimmed ends, in place (see THE TRIMMED ENDS above) */}
          {trimmedSpans.map((sp, si) => {
            const xa = sp.xOf(sp.from), xb = sp.xOf(sp.to)
            return (
              <g key={`trim${si}`}>
                <rect x={Math.min(xa, xb)} y={0} width={Math.abs(xb - xa)} height={traceH} fill="rgba(245,158,11,0.10)" />
                {BASES.map(base => (
                  <polyline key={base} points={toPointsRange(channelFor(base), sp.from, sp.to, sp.xOf)}
                    fill="none" stroke={BASE_COLORS[base]} strokeWidth="1" opacity="0.4" />
                ))}
                <path d={sp.peaks.map((pk) => `M${sp.xOf(pk).toFixed(1)} ${traceH - 6}V${traceH}`).join('')}
                  stroke="#78350f" strokeWidth="1" fill="none" />
              </g>
            )
          })}
          {/* Double-peak column highlight bands + top triangle caps (Issue #172) */}
          {doublePeaks && doublePeaks.length > 0 && doublePeaks.map((hit) => {
            const x = hit.col * chPx
            const cx = x + chPx / 2
            return (
              <g key={`dp${hit.col}`}>
                <rect x={x} y={0} width={Math.max(2, chPx)} height={traceH} fill="rgba(240,228,66,0.18)" />
                <polygon points={`${(cx - 3.5).toFixed(1)},0 ${(cx + 3.5).toFixed(1)},0 ${cx.toFixed(1)},5`} fill="#F0E442" />
                <title>{`Double peak: ${formatDoublePeakLabel(hit)}`}</title>
              </g>
            )
          })}
          {/* Trace lines */}
          {BASES.map(base => toPointChunks(channelFor(base)).map((pts, ci) => (
            <polyline key={`${base}${ci}`} points={pts}
              fill="none" stroke={BASE_COLORS[base]} strokeWidth="1.1" opacity="0.9" />
          )))}
          {/* Peak tick marks — one per displayed base, at its column centre. ONE path per trace (04.11.2026):
              ~1 000 <line> elements per read were as many display items to record on every paint while the
              view moved; the drawn marks are the same. */}
          <path d={Array.from({ length: M }, (_, k) => `M${(baseToCol[k] * chPx + chPx / 2).toFixed(1)} ${traceH - 6}V${traceH}`).join('')}
            stroke="#334155" strokeWidth="1" fill="none" />
        </svg>
      </div>

    </div>
  )
}

// MEMOISED (2026-09-27: very laggy with many traces open). The panel re-renders on every
// scroll frame — it tracks the visible column window for its own virtualisation — and one trace costs
// ~14 ms to rebuild at the size of a real Sanger read (four polylines over ~12 000 samples plus ~1 000
// peak ticks, measured with renderToStaticMarkup): eight open traces made every frame ~110 ms. None of
// this component's props change while scrolling (trace, aligned string, baseIndices and the flags are
// stable references), so a shallow comparison skips all of it until zoom or the data actually change.
export default memo(AlignedChromatogram)
