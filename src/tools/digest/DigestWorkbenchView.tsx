// The 'digest-workbench' window, module "Digest" (issue #206, 2026-11-19: there were so
// many modules that some tidying was needed): ONE window for what Optimal digest,
// Manual digest and Compare digests each had a window for. It was accepted the same day
// and the three modules were removed.
//
// The layout follows the work. A digest is plasmids x enzymes -> gel. Which plasmids and which
// topology is the same for every question, so both stand once in the header. What differs is where
// the enzymes come from, and that is the one choice of the window:
//   Suggested, one plasmid       -> digests ranked by how well the bands resolve (Optimal digest)
//   Suggested, two or more       -> digests ranked by how well they distinguish them (Compare digests)
//   Manual                       -> the enzymes are ticked by hand (Manual digest)
// Each of the three is the component the old window showed (OptimalDigestBody, ComparatorResults,
// ManualDigestPanel); this file is the frame round them and draws no gel, table or enzyme list itself.
//
// What the single window adds: the comparison can be run on linear molecules, a second plasmid can
// be added to a digest planned for one, and a suggested digest opens under Manual with its enzymes
// ticked, where one can be added or dropped.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import PlasmidPicker, { usePlasmidSelection } from './PlasmidPicker'
import { plasmidShapeOf, type CompareResult, type PlasmidInput } from './comparator'
import type { DigestJob } from './digestJob'
import { useDigestJob } from './useDigestJob'
import { ComparatorResults } from './ComparatorResults'
import OptimalDigestBody, { useOptimalDigestPlan } from './OptimalDigestBody'
import ManualDigestPanel from './ManualDigestPanel'
import DigestVectorMap from './DigestVectorMap'
import DigestOptionsControls, { OptionsField } from './DigestOptionsControls'
import { DEFAULT_DIGEST_OPTIONS, cutPositionsByEnzyme, type DigestOptions } from './digestModel'
import { fastDigestEnzymeDefs } from './fastDigestSet'
import { manualNamesFor, plasmidSummary, plasmidsButtonLabel, suggestionKind, type EnzymeSource } from './digestWorkbench'
import TopologyToggle from '../TopologyToggle'
// R61: the chosen source is pressed, not blue; blue is the one next step (Use selection, Restore defaults).
import { segmentButtonClass } from '../../ui/segmentButton'
import SplitHandle, { useStoredShare } from '../../ui/SplitHandle'
import { useEnzymeDefs } from '../../enzymes/useEnzymeUniverse'
import { useLiveCandidates, withLiveSequence } from './useLiveCandidates'
import { useUniverseCutsitesReadyFor } from '../../enzymes/universeCutsites'
import CutsitesPending from '../../enzymes/CutsitesPending'
import { toolRoot, toolHeader, toolBody, toolMuted } from '../toolWindowStyles'
import { formatBp, formatNumber } from '../../util/formatNumber'
import type { FeatureCutFilter } from './featureCutFilter'

export interface DigestWorkbenchPayload {
  /** Every open sequence window, offered as a checklist. */
  candidates: PlasmidInput[]
  /** The construct the module was started on (its window key): ticked from the start, so the
   *  window opens on a result. */
  initialKeys: string[]
}

export default function DigestWorkbenchView({ payload }: { payload: DigestWorkbenchPayload }) {
  // #74/#66: never inherit the topology from the file. Circular is the assumption, linear an
  // explicit choice, and it holds for the whole set: these are lanes of one gel.
  const [circular, setCircular] = useState(true)
  // the open constructs as their windows hold them now, not as they were when the module started (whole-app review packet 3)
  const candidates = useLiveCandidates(payload.candidates)
  const sel = usePlasmidSelection(candidates, payload.initialKeys)
  // The set the window works on is TAKEN OVER with a button, not followed tick by tick: the
  // comparison enumerates thousands of combinations (the rule of PlasmidPicker: a selection is not
  // an instruction).
  const [applied, setApplied] = useState<PlasmidInput[]>(() => sel.selection)
  const [editing, setEditing] = useState(false)
  const [source, setSource] = useState<EnzymeSource>('suggested')
  const [opts, setOpts] = useState<DigestOptions>(DEFAULT_DIGEST_OPTIONS)
  // Starts EMPTY (issue #105): no enzyme is ticked unless the user ticks it or opens a suggestion.
  const [chosen, setChosen] = useState<string[]>([])
  // the count of cutting enzymes and combinations of the suggested digests, shown at the end of the settings row
  const [summary, setSummary] = useState('')
  // Issue #245 (Variant B): active enzymes for the right-hand vector map + draggable split share.
  const [suggestedEnzymes, setSuggestedEnzymes] = useState<string[]>([])
  // Issue #258: clicking an annotation on the plasmid map filters Manual digest to enzymes cutting once in that feature.
  const [featureFilter, setFeatureFilter] = useState<FeatureCutFilter | null>(null)
  const [mapShare, setMapShare] = useStoredShare('seqeditor.digest.mapSplit.v1', 0.58)
  const splitRef = useRef<HTMLDivElement>(null)
  const onSuggestedEnzymes = useCallback((next: string[]) => setSuggestedEnzymes(next), [])
  const onVectorFeatureClick = useCallback((next: FeatureCutFilter) => {
    setFeatureFilter((cur) => {
      if (source === 'manual' && cur && cur.plasmidIndex === next.plasmidIndex && cur.segmentId === next.segmentId) {
        return null
      }
      return next
    })
    setSource('manual')
  }, [source])

  const plasmids = useMemo(() => applied.map((p) => ({ ...withLiveSequence(p, candidates), circular })), [applied, candidates, circular])
  // subscribed, so a suggestion opens under Manual with the names of the enzyme set in force (whole-app review packet 3)
  const library = useEnzymeDefs()
  const kind = suggestionKind(plasmids.length)
  const mapEnzymes = source === 'manual' ? chosen : suggestedEnzymes
  const mapEmptyHint =
    source === 'manual'
      ? 'Select enzymes to show cut sites.'
      : kind === 'resolution'
        ? 'Click a digest row to show cut sites.'
        : 'Select a digest combination to show cut sites.'

  const openInManual = (enzymes: string[]) => {
    setChosen(manualNamesFor(enzymes, library))
    setSource('manual')
  }

  const sourceChoice = (
    <OptionsField label="Enzymes">
      <div className="bp3-button-group bp3-small" role="radiogroup" aria-label="Enzymes" data-tour="digest-mode">
        <button
          type="button"
          role="radio"
          aria-checked={source === 'suggested'}
          className={segmentButtonClass(source === 'suggested')}
          style={sourceButton}
          title={kind === 'discrimination' ? 'Digests ranked by how well they distinguish the plasmids' : 'Digests ranked by how well the bands resolve on a gel'}
          onClick={() => setSource('suggested')}
        >
          Suggested
        </button>
        <button
          type="button"
          role="radio"
          aria-checked={source === 'manual'}
          className={segmentButtonClass(source === 'manual')}
          style={sourceButton}
          title="Digest with a chosen set of enzymes"
          onClick={() => setSource('manual')}
        >
          Manual
        </button>
      </div>
    </OptionsField>
  )

  return (
    <div style={toolRoot}>
      <div style={toolHeader}>
        <strong>Digest</strong>
        <span
          style={{ ...toolMuted, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}
          title={plasmids.map((p) => p.title).join(', ')}
        >
          {plasmidSummary(plasmids, plasmids.length === 1 ? formatBp(plasmids[0].sequence.length) : '')}
        </span>
        {!editing && (
          // N3 (UI prototype 28.11.2026): with one plasmid the button names what it leads to, the comparison of plasmids
          // (Discriminating combinations), which "Add or change plasmids" hid.
          <button type="button" className="bp3-button bp3-minimal bp3-small bp3-icon-add" data-tour="digest-plasmids" style={{ flex: 'none' }} onClick={() => setEditing(true)}>
            {plasmidsButtonLabel(plasmids.length)}
          </button>
        )}
        {/* the choice between suggested and chosen enzymes stands in the header (20.11.2026, approved header proposal); the ranking settings in the row below */}
        {sourceChoice}
        <span style={{ marginLeft: 'auto' }} />
        <TopologyToggle
          circular={circular}
          onChange={setCircular}
          circularHint="Digest as circular plasmids (one cut → one fragment)"
          linearHint="Digest as linear molecules (one cut → two fragments)"
        />
      </div>

      {editing && (
        <PlasmidPicker candidates={candidates} sel={sel}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 10 }}>
            <button
              type="button"
              className="bp3-button bp3-intent-primary bp3-small"
              disabled={sel.selection.length === 0}
              onClick={() => { setApplied(sel.selection); setFeatureFilter(null); setEditing(false) }}
            >
              Use selection{sel.selection.length > 0 ? ` (${sel.selection.length})` : ''}
            </button>
            {sel.selection.length === 0 && <span style={{ opacity: 0.5, fontSize: 12 }}>At least one plasmid required.</span>}
          </div>
        </PlasmidPicker>
      )}

      <DigestOptionsControls value={opts} onChange={setOpts} showFields={source === 'suggested'} trailing={kind === 'resolution' ? summary : undefined} dataTour="digest-limits" />

      {plasmids.length === 0 ? (
        <div style={{ ...toolBody, opacity: 0.6 }}>No plasmid selected.</div>
      ) : (
        <div ref={splitRef} style={{ flex: 1, minHeight: 0, display: 'flex', overflow: 'hidden' }}>
          <div style={{ flex: `0 0 ${mapShare * 100}%`, minWidth: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
            {source === 'manual' ? (
              <div style={toolBody} data-fit-scroll>
                <ManualDigestPanel plasmids={plasmids} chosen={chosen} onChosenChange={setChosen} featureFilter={featureFilter} onClearFeatureFilter={() => setFeatureFilter(null)} />
              </div>
            ) : kind === 'resolution' ? (
              <SuggestedForOne
                plasmid={plasmids[0]}
                opts={opts}
                onOpenInManual={openInManual}
                onSummary={setSummary}
                onRestoreDefaults={() => setOpts(DEFAULT_DIGEST_OPTIONS)}
                onActiveEnzymesChange={onSuggestedEnzymes}
              />
            ) : (
              <SuggestedForSeveral
                plasmids={plasmids}
                opts={opts}
                setOpts={setOpts}
                onOpenInManual={openInManual}
                onActiveEnzymesChange={onSuggestedEnzymes}
              />
            )}
          </div>
          <SplitHandle
            direction="col"
            share={mapShare}
            onShare={setMapShare}
            containerRef={splitRef}
            resetShare={0.58}
            label="digest results and vector map"
          />
          <div style={{ flex: '1 1 0', minWidth: 240, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
            <DigestVectorMap
              plasmids={plasmids}
              enzymes={mapEnzymes}
              circular={circular}
              library={library}
              emptyHint={mapEmptyHint}
              activeFeatureFilter={source === 'manual' ? featureFilter : null}
              onFeatureClick={onVectorFeatureClick}
            />
          </div>
        </div>
      )}
    </div>
  )
}

// As tall as the number fields of the row (27 px, measured in the built app), so the captions of the row stand on one line.
const sourceButton = { minHeight: 27 }

/** One plasmid: its digests ranked by how well the bands resolve. */
function SuggestedForOne({
  plasmid,
  opts,
  onOpenInManual,
  onSummary,
  onRestoreDefaults,
  onActiveEnzymesChange,
}: {
  plasmid: PlasmidInput
  opts: DigestOptions
  onOpenInManual: (enzymes: string[]) => void
  /** UI prototype F8: offered when no digest meets the settings. */
  onRestoreDefaults: () => void
  /** The count of cutting enzymes and combinations, shown at the end of the settings row (it was a row of its own above the gel). */
  onSummary: (text: string) => void
  onActiveEnzymesChange: (enzymes: string[]) => void
}) {
  const planned = useOptimalDigestPlan(plasmid.sequence, plasmid.circular, opts)
  const text = planned ? `${formatNumber(planned.cutters.length)} cutting enzymes · ${formatNumber(planned.combos.length)} combinations` : ''
  useEffect(() => onSummary(text), [text, onSummary])
  return <OptimalDigestBody planned={planned} onOpenInManual={onOpenInManual} opts={opts} onRestoreDefaults={onRestoreDefaults} onActiveEnzymesChange={onActiveEnzymesChange} />
}

/** Two or more plasmids: the digests that give each of them a distinct band pattern. */
function SuggestedForSeveral({
  plasmids,
  opts,
  setOpts,
  onOpenInManual,
  onActiveEnzymesChange,
}: {
  plasmids: PlasmidInput[]
  opts: DigestOptions
  setOpts: (o: DigestOptions) => void
  onOpenInManual: (enzymes: string[]) => void
  onActiveEnzymesChange: (enzymes: string[]) => void
}) {
  // The comparison reads each plasmid's cut sites from the shared cache; until the background scan
  // has filled it (a plasmid added from the folder was never open), the result area shows a spinner.
  const cutsReady = useUniverseCutsitesReadyFor(plasmids)
  // The cut positions are read here (shared cut-site cache); the comparison over the enzyme
  // combinations is the job: at once when small, in a worker when large (`useDigestJob.ts`), with the
  // same spinner until it has an answer.
  const job = useMemo<DigestJob | null>(
    () =>
      cutsReady
        ? { kind: 'compare', plasmids: plasmids.map(plasmidShapeOf), positions: plasmids.map((p) => cutPositionsByEnzyme(p.sequence, p.circular, fastDigestEnzymeDefs())), opts }
        : null,
    [cutsReady, plasmids, opts],
  )
  const result = useDigestJob<CompareResult>(job)
  if (!result) return <CutsitesPending />
  return <ComparatorResults result={result} opts={opts} setOpts={setOpts} hideOptions onOpenInManual={onOpenInManual} onActiveEnzymesChange={onActiveEnzymesChange} />
}
