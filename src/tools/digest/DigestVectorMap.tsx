// Issue #245 — Vector map panel inside the Digest window (Variant B: full-height right column).
// Uses the unified PlasmidMapView (circular when circular, linear when linear) with live annotations
// from open windows (or parsed annotations for folder-loaded plasmids) and cut sites restricted strictly
// to the active digest enzymes.
import { useMemo, useState, type CSSProperties } from 'react'
import { useOveSelector } from '../../ove/useOveSelector'
import type { RootState } from '../../ove/selectors'
import { applyVisibility, isPrimerAnnotation, normalizeAnnotations, type AnnotationVisibility } from '../../map/annotations'
import { isPrimer } from '../../align/view/feature-utils'
import { assignRows } from '../../map/stacking'
import { annotationsToTrackSegments, cutMarksForEnzymes, cutsiteMarksToTrackMarkers } from '../../map/plasmidMapAdapter'
import PlasmidMapView from '../../map/PlasmidMapView'
import { enzymeNameWithKitNumber } from '../../enzymes/enzymeDisplayName'
import type { Enzyme } from '../../enzymes/enzymeTypes'
import { segmentButtonClass } from '../../ui/segmentButton'
import { CHROME_BG, CHROME_BORDER, CHROME_INPUT_BG, CHROME_MUTED } from '../../ui/chromeColors'
import type { PlasmidInput } from './comparator'
import type { FeatureCutFilter } from './featureCutFilter'

export function activePlasmidIndex(selectedIdx: number, count: number): number {
  if (count <= 0) return 0
  return Math.max(0, Math.min(selectedIdx, count - 1))
}

export function digestMapHeaderSummary(enzymes: readonly string[], cutCount: number): string {
  if (enzymes.length === 0) return 'No enzymes selected'
  const names = enzymes.map(enzymeNameWithKitNumber).join(' + ')
  const cutText = cutCount === 1 ? '1 cut' : `${cutCount} cuts`
  return `${names} · ${cutText}`
}

/** Minimum feature length (bp) shown on the Digest vector map so 1 bp notes and 4 bp overhangs do not stack extra rings. */
const DIGEST_MAP_MIN_FEATURE_BP = 30

/**
 * Annotations shown on the Digest vector map: real plasmid features only.
 * Drops primers (both primer_bind/PCR_primer and oligo-named misc_feature entries via the shared
 * isPrimer rule), full-construct `source` spans, and tiny micro-annotations (< 30 bp) that crowd
 * a restriction-digest overview without naming a functional region (ori, resistance marker, insert).
 */
export function digestMapAnnotations(
  seqData: { sequence?: string; features?: unknown; primers?: unknown } | undefined,
  visibility: AnnotationVisibility | undefined,
  seqLen: number,
) {
  if (!seqData || seqLen <= 0) return []
  return applyVisibility(normalizeAnnotations(seqData), { ...visibility, primers: false }).filter((ann) => {
    if (isPrimerAnnotation(ann)) return false
    if (isPrimer({ type: ann.type, label: ann.name } as never)) return false
    if (ann.type.toLowerCase() === 'source') return false
    const span = ann.wraps ? seqLen - ann.start + ann.end + 1 : ann.end - ann.start + 1
    return span >= DIGEST_MAP_MIN_FEATURE_BP
  })
}

export default function DigestVectorMap({
  plasmids,
  enzymes,
  circular,
  library,
  emptyHint,
  activeFeatureFilter,
  onFeatureClick,
}: {
  plasmids: readonly PlasmidInput[]
  enzymes: readonly string[]
  circular: boolean
  library: readonly Enzyme[]
  emptyHint: string
  activeFeatureFilter?: FeatureCutFilter | null
  onFeatureClick?: (filter: FeatureCutFilter) => void
}) {
  const [selectedIdx, setSelectedIdx] = useState(0)
  const idx = activePlasmidIndex(selectedIdx, plasmids.length)
  const active = plasmids[idx]
  const editorKey = active?.key

  const liveSeqData = useOveSelector((root: RootState) =>
    editorKey ? (root.VectorEditor?.[editorKey]?.sequenceData as { sequence?: string; features?: unknown; primers?: unknown } | undefined) : undefined,
  )
  const liveVisibility = useOveSelector((root: RootState) =>
    editorKey ? (root.VectorEditor?.[editorKey]?.annotationVisibility as AnnotationVisibility | undefined) : undefined,
  )

  const seqData = liveSeqData ?? active?.sequenceData
  const seqLen = active?.sequence.length ?? 0

  const segments = useMemo(() => {
    if (!active || seqLen <= 0 || !seqData) return []
    const anns = digestMapAnnotations(seqData, liveVisibility, seqLen)
    const { rows } = assignRows(
      anns.map((a) => ({ start: a.start, end: a.end })),
      circular ? seqLen : undefined,
    )
    return annotationsToTrackSegments(anns, rows, seqLen)
  }, [active, seqLen, seqData, liveVisibility, circular])

  const cutMarks = useMemo(
    () => (active ? cutMarksForEnzymes(active.sequence, circular, enzymes, library) : []),
    [active, circular, enzymes, library],
  )
  const markers = useMemo(() => cutsiteMarksToTrackMarkers(cutMarks), [cutMarks])

  if (!active || seqLen <= 0) {
    return (
      <div style={{ ...rootStyle, alignItems: 'center', justifyContent: 'center', color: CHROME_MUTED, fontSize: 12.5 }}>
        No plasmid selected.
      </div>
    )
  }

  return (
    <div style={rootStyle} data-digest-vector-map>
      <div style={topBarStyle}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, flexWrap: 'wrap' }}>
          <strong style={{ fontSize: 12.5, whiteSpace: 'nowrap' }}>Vector map</strong>
          <span
            style={{ fontSize: 11.5, color: CHROME_MUTED, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}
            title={digestMapHeaderSummary(enzymes, cutMarks.length)}
          >
            {digestMapHeaderSummary(enzymes, cutMarks.length)}
          </span>
        </div>
        {plasmids.length > 1 && (
          <div className="bp3-button-group bp3-small" role="tablist" aria-label="Plasmids" style={{ flexWrap: 'wrap' }}>
            {plasmids.map((p, i) => (
              <button
                key={p.key ?? p.folderFile?.id ?? `${p.title}:${i}`}
                type="button"
                role="tab"
                aria-selected={i === idx}
                className={segmentButtonClass(i === idx)}
                title={p.title}
                onClick={() => setSelectedIdx(i)}
                style={{ maxWidth: 150, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
              >
                {p.title}
              </button>
            ))}
          </div>
        )}
      </div>
      <div style={{ flex: 1, minHeight: 0, position: 'relative' }}>
        <PlasmidMapView
          title={active.title}
          totalLength={seqLen}
          mode={circular ? 'circular' : 'linear'}
          segments={segments}
          markers={markers}
          rowPacking="compact"
          showIntervals
          emptyMarkersHint={emptyHint}
          dataMap={circular ? 'digest-circular' : 'digest-linear'}
          selectedSegmentId={activeFeatureFilter && activeFeatureFilter.plasmidIndex === idx ? activeFeatureFilter.segmentId : null}
          onSegmentClick={onFeatureClick ? (seg) => onFeatureClick({
            plasmidIndex: idx,
            plasmidTitle: active.title,
            segmentId: seg.id,
            featureName: seg.name,
            start: seg.start,
            end: seg.end,
            wraps: !!seg.wraps,
            seqLen,
          }) : undefined}
        />
      </div>
    </div>
  )
}

const rootStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  height: '100%',
  minHeight: 0,
  minWidth: 0,
  background: CHROME_INPUT_BG,
}

const topBarStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 6,
  padding: '8px 12px',
  background: CHROME_BG,
  borderBottom: `1px solid ${CHROME_BORDER}`,
  flex: 'none',
}
