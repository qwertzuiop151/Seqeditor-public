// The Sequence View of one primer pair in the PCR window, with the grip that makes it taller or shorter: shared by Suggested (RegionPrimersView) and Design
// (RegionDesignView), one height for both. Until 2026-11-20 this was inside RegionPrimersView.tsx (issue #208, a project rule).
//
// As tall as its rows need, unless it was made taller or shorter by hand with the grip; that height is remembered (a wish: it is clamped to the window when it is applied, ui/resizableBox.ts).
import { lazy, Suspense, useRef, useState } from 'react'
import type { PairMap } from './regionMapData'
import ResizeGrip from '../../ui/ResizeGrip'
import { clampBoxSize, readBoxSize, writeBoxSize } from '../../ui/resizableBox'
import { removeKey } from '../../util/localStore'

// The real OVE Sequence View comes in as its own chunk: a static import would pull OVE's store and stylesheet into this tool's module graph (the node tests cannot parse it).
const RegionSequenceCard = lazy(() => import('./RegionSequenceCard'))
const SEQUENCE_PLACEHOLDER_HEIGHT = 160
// Not set = as tall as the rows need.
const VIEW_SIZE_KEY = 'seqeditor.pcrPrimers.viewHeight.v1'
const VIEW_MIN_HEIGHT = 140
const viewLimits = () => ({ minW: 1, minH: VIEW_MIN_HEIGHT, maxW: 1, maxH: Math.max(VIEW_MIN_HEIGHT, Math.round(window.innerHeight * 0.85)) })

export default function PairSequenceView({ viewName, mapData }: { viewName: string; mapData: PairMap | null }) {
  // The Sequence View's height by hand: null = as tall as its rows need (the default).
  const [viewH, setViewH] = useState<number | null>(() => {
    const wish = readBoxSize(VIEW_SIZE_KEY)
    return wish ? clampBoxSize({ w: 1, h: wish.h }, viewLimits()).h : null
  })
  const viewBox = useRef<HTMLDivElement>(null)
  const viewFrom = useRef(0)
  const viewNow = useRef<number | null>(viewH)
  return (
    <div ref={viewBox} style={{ position: 'relative' }}>
      <Suspense fallback={<div style={{ height: SEQUENCE_PLACEHOLDER_HEIGHT }} />}>
        <RegionSequenceCard viewName={viewName} mapData={mapData} height={viewH ?? 'fit'} />
      </Suspense>
      <ResizeGrip
        title="Drag to change the height of the view; double-click for the automatic height"
        onStart={() => {
          viewFrom.current = viewH ?? viewBox.current?.clientHeight ?? SEQUENCE_PLACEHOLDER_HEIGHT
        }}
        onResize={(_dx, dy) => {
          const h = clampBoxSize({ w: 1, h: viewFrom.current + dy }, viewLimits()).h
          viewNow.current = h
          setViewH(h)
        }}
        onEnd={() => {
          if (viewNow.current != null) writeBoxSize(VIEW_SIZE_KEY, { w: 1, h: viewNow.current })
          window.dispatchEvent(new Event('resize')) // OVE measures on a window resize, not on a container resize
        }}
        onDoubleClick={() => {
          viewNow.current = null
          setViewH(null)
          removeKey(VIEW_SIZE_KEY)
        }}
      />
    </div>
  )
}
