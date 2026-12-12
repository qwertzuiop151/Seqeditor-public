import React, { memo, useRef, useState, useEffect, useMemo } from 'react'
import type { Feature } from './types'
import { rulerStep, fmtPos } from './alignment-utils'
import { overviewMarks, type OverviewMember } from './overviewMarks'
import { toAlignedIdx, featColor, isPrimer, minimapFeatures } from './feature-utils'

/** The three zones of the Overview (features, variants, ruler) for an svg height. */
export function minimapLayout(svgH: number) {
  const MM_RULER_H = 26
  const FEAT_H = Math.round(svgH * 0.44)
  const SEP_Y = FEAT_H + 2
  const MIS_Y = SEP_Y + 5
  const MIS_H = svgH - MIS_Y - MM_RULER_H - 2
  const RULER_Y = svgH - MM_RULER_H
  return { MM_RULER_H, FEAT_H, SEP_Y, MIS_Y, MIS_H, RULER_Y }
}

/**
 * The lowest svg height at which the variant zone is still 6 px high. Below it the zone had zero or negative height: the variant
 * marks vanished or were drawn upside down into the feature bars (whole-app review, align-view-05). The panel's resize grip stops here.
 */
export const MINIMAP_MIN_SVG_H = (() => {
  for (let h = 30; h < 300; h++) if (minimapLayout(h).MIS_H >= 6) return h
  return 100
})()

export type VariantTip = {
  x: number; y: number
  refPos: number
  items: Array<{ name: string; ref: string; alt: string; kind: 'substitution' | 'deletion' | 'insertion' | 'double-peak'; ratio?: number }>
}

function VariantTooltip({ tip }: { tip: VariantTip }) {
  const flipLeft = tip.x > window.innerWidth - 260
  const style: React.CSSProperties = {
    position: 'fixed',
    top: tip.y - 8,
    left: flipLeft ? tip.x - 14 : tip.x + 14,
    transform: flipLeft ? 'translate(-100%, -100%)' : 'translateY(-100%)',
    zIndex: 50,
    pointerEvents: 'none',
  }
  return (
    <div style={style}
      className="bg-[#1e2235] border border-slate-700 rounded-lg shadow-xl px-3 py-2 text-xs text-slate-200 min-w-[180px] max-w-[300px]"
    >
      <div className="font-semibold text-slate-300 mb-1.5">
        {tip.refPos > 0 ? `Position ${tip.refPos}` : 'Alignment position'}
      </div>
      {tip.items.map((it, i) => (
        <div key={i} className="flex flex-col gap-0.5 mb-1 last:mb-0">
          <span className="text-slate-500 text-[10px] truncate">{it.name}</span>
          {it.kind === 'substitution' ? (
            <span>
              <span className="font-mono font-bold" style={{ color: '#D55E00' }}>{it.ref}</span>
              <span className="text-slate-500 mx-1">{'->'}</span>
              <span className="font-mono font-bold text-white">{it.alt}</span>
              <span className="text-slate-400 ml-1.5">substitution</span>
            </span>
          ) : it.kind === 'insertion' ? (
            // An insertion used to fall into the deletion branch, so every one of them read
            // "- deletion": the word was wrong AND the base shown was the reference's gap.
            <span>
              <span className="font-mono font-bold text-white">{it.alt}</span>
              <span className="text-slate-400 ml-1.5">insertion</span>
            </span>
          ) : it.kind === 'double-peak' ? (
            <span>
              <span className="font-mono font-bold" style={{ color: '#F0E442' }}>{it.ref}/{it.alt}</span>
              <span className="text-slate-400 ml-1.5">
                double peak{it.ratio != null ? ` (${Math.round(it.ratio * 100)}%)` : ''}
              </span>
            </span>
          ) : (
            <span>
              <span className="font-mono font-bold text-white">{it.ref}</span>
              <span className="text-slate-400 ml-1.5">deletion</span>
            </span>
          )}
        </div>
      ))}
    </div>
  )
}

interface Props {
  seqLen: number
  CH_PX: number
  scrollRef: React.RefObject<HTMLDivElement>
  clusterReference: string
  clusterMembers: OverviewMember[]
  refFeatures: Feature[]
  height: number
  onFeatureHover: (feat: Feature | null, x: number, y: number) => void
  onFeatureClick?: (feat: Feature) => void
}

function MiniMap({ seqLen, CH_PX, scrollRef, clusterReference, clusterMembers, refFeatures, height, onFeatureHover, onFeatureClick }: Props) {
  const svgRef = useRef<SVGSVGElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const viewportRectRef = useRef<SVGRectElement>(null)
  const dragMovedRef = useRef(false)
  const [svgWidth, setSvgWidth] = useState(0)
  const [variantTip, setVariantTip] = useState<VariantTip | null>(null)

  const seqLenRef = useRef(seqLen)
  const chPxRef = useRef(CH_PX)
  useEffect(() => { seqLenRef.current = seqLen }, [seqLen])
  useEffect(() => { chPxRef.current = CH_PX }, [CH_PX])

  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const ro = new ResizeObserver(entries => setSvgWidth(entries[0].contentRect.width))
    ro.observe(el)
    setSvgWidth(el.getBoundingClientRect().width)
    return () => ro.disconnect()
  }, [])

  const updateViewportRef = useRef<(() => void) | null>(null)

  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const update = () => {
      const rect = viewportRectRef.current
      const svg  = svgRef.current
      if (!rect || !svg) return
      const sw = svg.getBoundingClientRect().width
      const sc = sw > 0 && seqLenRef.current * chPxRef.current > 0
        ? sw / (seqLenRef.current * chPxRef.current) : 0
      if (sc === 0) return
      const localLeft = Math.max(0, el.scrollLeft)
      rect.setAttribute('x', String(localLeft * sc))
      rect.setAttribute('width', String(Math.min(el.clientWidth * sc, sw)))
    }
    updateViewportRef.current = update
    update()
    el.addEventListener('scroll', update, { passive: true })
    window.addEventListener('resize', update, { passive: true })
    return () => {
      el.removeEventListener('scroll', update)
      window.removeEventListener('resize', update)
      updateViewportRef.current = null
    }
  }, [scrollRef])

  // Also after a zoom or a change of the strip's width (issue #202): a zoom that does not move the
  // scroll position (the view at the left end) fires no scroll event, and the frame kept its old width.
  // Declared after the two effects above, so the refs it reads are current.
  useEffect(() => {
    updateViewportRef.current?.()
  }, [clusterReference, clusterMembers, CH_PX, seqLen, svgWidth])

  const contentPx = seqLen * CH_PX
  const scale = svgWidth > 0 && contentPx > 0 ? svgWidth / contentPx : 0

  const { mismatches, gaps, insertions, doublePeaks, variantDetails, alignedToRefPos } = useMemo(() => {
    let refPos = 0
    const a2r = [...clusterReference].map(ch => ch === '-' ? -1 : ++refPos)
    return { ...overviewMarks(clusterReference, clusterMembers), alignedToRefPos: a2r }
  }, [clusterReference, clusterMembers])

  const displayFeatures = useMemo(
    () => minimapFeatures(refFeatures),
    [refFeatures]
  )
  // A feature's palette colour is keyed on its index in refFeatures, as in the feature track: displayFeatures is filtered and sorted
  // by size, and its own index gave the same feature another colour in the Overview (whole-app review, align-view-06).
  const refIndex = useMemo(() => new Map(refFeatures.map((f, i) => [f, i] as const)), [refFeatures])

  // Each feature's columns in the gapped reference: two O(length) walks per feature, so not per render.
  const featureCols = useMemo(
    () => displayFeatures.map((f) => [toAlignedIdx(f.start, clusterReference), toAlignedIdx(f.end, clusterReference)] as const),
    [displayFeatures, clusterReference]
  )

  const svgH = height
  const { MM_RULER_H, FEAT_H, SEP_Y, MIS_Y, MIS_H, RULER_Y } = minimapLayout(svgH)

  const mmStep = rulerStep(CH_PX * scale)
  const mmTicks = useMemo(
    () => alignedToRefPos
      .map((refPos, alignedIdx) => ({ refPos, alignedIdx }))
      .filter(({ refPos }) => refPos > 0 && refPos % mmStep === 0),
    [alignedToRefPos, mmStep]
  )

  const handleMouseDown = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!svgRef.current || !scrollRef.current || scale === 0) return
    e.preventDefault()
    const scroll = (clientX: number) => {
      const svgRect = svgRef.current!.getBoundingClientRect()
      const localPos = (clientX - svgRect.left) / scale
      scrollRef.current!.scrollLeft = localPos - scrollRef.current!.clientWidth / 2
    }
    scroll(e.clientX)
    const onMove = (me: MouseEvent) => scroll(me.clientX)
    const onUp = () => {
      document.removeEventListener('mousemove', onMove)
      document.removeEventListener('mouseup', onUp)
    }
    document.addEventListener('mousemove', onMove)
    document.addEventListener('mouseup', onUp)
  }

  return (
    <div ref={containerRef} className="flex-1 overflow-hidden" style={{ minWidth: 0, position: 'relative' }}>
      <svg
        ref={svgRef}
        width="100%"
        height={svgH}
        style={{ display: 'block', cursor: 'crosshair', userSelect: 'none' }}
        onMouseDown={handleMouseDown}
        onMouseLeave={() => { onFeatureHover(null, 0, 0); setVariantTip(null) }}
      >
        <rect x={0} y={0} width="100%" height={svgH} fill="#090b13" />

        {/* Feature zone */}
        <rect x={0} y={0} width="100%" height={SEP_Y} fill="rgba(30,100,220,0.07)" />
        <text x={4} y={Math.min(10, FEAT_H - 2)} fontSize={8} fill="rgba(96,165,250,0.7)"
          fontFamily="system-ui,sans-serif" fontWeight="600" style={{ pointerEvents: 'none' }}>
          Features
        </text>

        <line x1={0} x2="100%" y1={SEP_Y} y2={SEP_Y}
          stroke="rgba(148,163,184,0.6)" strokeWidth={1} />

        {/* Variant zone */}
        <rect x={0} y={MIS_Y} width="100%" height={svgH - MIS_Y} fill="rgba(140,40,0,0.08)" />
        <text x={4} y={MIS_Y + Math.min(9, MIS_H - 2)} fontSize={8} fill="rgba(244,130,30,0.7)"
          fontFamily="system-ui,sans-serif" fontWeight="600" style={{ pointerEvents: 'none' }}>
          Variants
        </text>

        {/* Feature bars */}
        {scale > 0 && displayFeatures.map((feat, idx) => {
          const [ax, ax2] = featureCols[idx]
          const x = ax * CH_PX * scale
          const w = Math.max(1, (ax2 - ax + 1) * CH_PX * scale)
          const primer = isPrimer(feat)
          const color = primer
            ? (feat.strand === 1 ? '#F5C518' : feat.strand === -1 ? '#E53E3E' : '#CC79A7')
            : featColor(feat.type, refIndex.get(feat) ?? idx)
          const barH = FEAT_H - 2
          const maxChars = Math.floor((w - 4) / 4)
          const label = maxChars >= 2
            ? feat.label.length > maxChars ? feat.label.slice(0, maxChars) + '...' : feat.label
            : null
          return (
            <g key={idx} style={{ cursor: 'pointer' }}
              onMouseDown={(e) => { dragMovedRef.current = false; const sx = e.clientX; const onMv = (ev: MouseEvent) => { if (Math.abs(ev.clientX - sx) >= 3) dragMovedRef.current = true }; const onUp = () => { window.removeEventListener('mousemove', onMv); window.removeEventListener('mouseup', onUp) }; window.addEventListener('mousemove', onMv); window.addEventListener('mouseup', onUp) }}
              onClick={() => { if (!dragMovedRef.current && onFeatureClick) onFeatureClick(feat) }}
              onMouseMove={e => onFeatureHover(feat, e.clientX, e.clientY)}
              onMouseLeave={() => onFeatureHover(null, 0, 0)}
            >
              <rect x={x} y={2} width={w} height={barH} fill={color} opacity={0.85} rx={1}
                stroke="rgba(0,0,0,0.45)" strokeWidth={0.75} />
              {label && (
                <text x={x + 2} y={2 + barH / 2} fontSize={6.5} fill="rgba(0,0,0,0.75)" fontWeight="700"
                  fontFamily="system-ui,sans-serif" dominantBaseline="middle" style={{ pointerEvents: 'none' }}>
                  {label}
                </text>
              )}
            </g>
          )
        })}

        {/* Structural stretches (inverted / matching elsewhere), one band per stretch, under the marks */}
        {scale > 0 && clusterMembers.flatMap((q, qi) => (q.bands ?? []).map((b, bi) => (
          <rect key={`band${qi}-${bi}`} className={`align-seg-mm align-seg-mm--${b.kind}`}
            x={b.from * CH_PX * scale} y={MIS_Y} width={Math.max(2, (b.to - b.from + 1) * CH_PX * scale)} height={MIS_H}>
            <title>{`${q.name}: ${b.kind === 'inverted' ? 'inverted relative to the construct' : 'matches the construct elsewhere'} (${b.refFrom}-${b.refTo})`}</title>
          </rect>
        )))}

        {/* Mismatch marks */}
        {scale > 0 && mismatches.map(i => {
          const cx = i * CH_PX * scale
          return (
            <g key={`m${i}`}
              onMouseEnter={e => {
                const items = variantDetails.get(i) ?? []
                setVariantTip({ x: e.clientX, y: e.clientY, refPos: alignedToRefPos[i] ?? -1, items })
              }}
              onMouseLeave={() => setVariantTip(null)}
            >
              <line x1={cx} x2={cx} y1={MIS_Y} y2={MIS_Y + MIS_H} stroke="#D55E00" strokeWidth={1.5} opacity={0.9} />
              <rect x={cx - 3} y={MIS_Y} width={6} height={MIS_H} fill="transparent" style={{ cursor: 'crosshair' }} />
            </g>
          )
        })}
        {scale > 0 && gaps.map(i => {
          const cx = i * CH_PX * scale
          return (
            <g key={`g${i}`}
              onMouseEnter={e => {
                const items = variantDetails.get(i) ?? []
                setVariantTip({ x: e.clientX, y: e.clientY, refPos: alignedToRefPos[i] ?? -1, items })
              }}
              onMouseLeave={() => setVariantTip(null)}
            >
              <line x1={cx} x2={cx} y1={MIS_Y} y2={MIS_Y + MIS_H} stroke="#CC79A7" strokeWidth={1.5} opacity={0.9} />
              <rect x={cx - 3} y={MIS_Y} width={6} height={MIS_H} fill="transparent" style={{ cursor: 'crosshair' }} />
            </g>
          )
        })}
        {scale > 0 && insertions.map(i => {
          const cx = i * CH_PX * scale
          return (
            <g key={`i${i}`}
              onMouseEnter={e => {
                const items = variantDetails.get(i) ?? []
                setVariantTip({ x: e.clientX, y: e.clientY, refPos: alignedToRefPos[i] ?? -1, items })
              }}
              onMouseLeave={() => setVariantTip(null)}
            >
              <line x1={cx} x2={cx} y1={MIS_Y} y2={MIS_Y + MIS_H} stroke="#2DD4BF" strokeWidth={1.5} opacity={0.9} />
              <rect x={cx - 3} y={MIS_Y} width={6} height={MIS_H} fill="transparent" style={{ cursor: 'crosshair' }} />
            </g>
          )
        })}
        {/* Double-peak marks (Issue #172): Okabe-Ito yellow + top triangle cap (shape + colour, colorblind-safe) */}
        {scale > 0 && doublePeaks.map(i => {
          const cx = i * CH_PX * scale
          return (
            <g key={`dp${i}`} data-minimap-double-peak={i}
              onMouseEnter={e => {
                const items = variantDetails.get(i) ?? []
                setVariantTip({ x: e.clientX, y: e.clientY, refPos: alignedToRefPos[i] ?? -1, items })
              }}
              onMouseLeave={() => setVariantTip(null)}
            >
              <line x1={cx} x2={cx} y1={MIS_Y + 3} y2={MIS_Y + MIS_H} stroke="#F0E442" strokeWidth={1.6} opacity={0.95} />
              <polygon points={`${cx - 3.5},${MIS_Y} ${cx + 3.5},${MIS_Y} ${cx},${MIS_Y + 4.5}`} fill="#F0E442" />
              <rect x={cx - 4} y={MIS_Y} width={8} height={MIS_H} fill="transparent" style={{ cursor: 'crosshair' }} />
            </g>
          )
        })}

        {/* Ruler */}
        <rect x={0} y={RULER_Y} width="100%" height={MM_RULER_H} fill="rgba(0,0,0,0.25)" style={{ pointerEvents: 'none' }} />
        <line x1={0} x2="100%" y1={RULER_Y} y2={RULER_Y} stroke="rgba(100,116,139,0.25)" strokeWidth={1} style={{ pointerEvents: 'none' }} />
        {scale > 0 && mmTicks.map(({ refPos, alignedIdx }) => {
          const tx = alignedIdx * CH_PX * scale
          return (
            <g key={`r${refPos}`} style={{ pointerEvents: 'none' }}>
              <line x1={tx} x2={tx} y1={RULER_Y} y2={RULER_Y + 3} stroke="rgba(100,116,139,0.6)" strokeWidth={1} />
              <text x={tx} y={svgH - 2} fontSize={20} fill="rgba(148,163,184,0.85)"
                fontFamily="system-ui,sans-serif" textAnchor="middle">
                {fmtPos(refPos, mmStep)}
              </text>
            </g>
          )
        })}

        {/* Viewport indicator */}
        <rect
          ref={viewportRectRef}
          x={0} y={0} width={0} height={svgH}
          fill="rgba(255,255,255,0.05)" stroke="rgba(255,255,255,0.2)" strokeWidth={1}
          style={{ pointerEvents: 'none' }}
        />
      </svg>

      {variantTip && <VariantTooltip tip={variantTip} />}
    </div>
  )
}

// MEMOISED (04.11.2026): the panel re-renders while the view moves, and none of this strip's props change
// then (the viewport rectangle follows the scroll through its own listener above). Before, every scroll
// frame redrew every mark, feature and tick of the strip.
export default memo(MiniMap)
