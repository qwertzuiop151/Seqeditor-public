// The 'pcr' window, module "PCR" (2026-11-19: it makes sense to integrate both into one module): ONE window for
// what "PCR specificity check" and "Find PCR primers" each had a window for. The same shape as the Digest window.
//
// A PCR is template x primers -> products. The template, the oligo tables, the 3' match and the topology are the same for both
// questions, so they stand once: in the header and in the bar under it. What differs is where the primers come from, and that is the
// one choice of the window:
//   Suggested  -> pairs from the oligo tables whose product contains the region that was selected (Find PCR primers)
//   Manual     -> the primers are chosen by hand (PCR specificity check)
//   Design     -> new primers whose product is exactly the region, named and entered into the oligo list as in Custom cloning (issue #208)
// The first two are the parts the old windows showed (RegionPairsPanel in RegionPrimersView.tsx, PcrManualPanel in PcrView.tsx), the third
// is RegionDesignPanel (RegionDesignView.tsx); this file is the frame round them and draws no gel and no table itself.
//
// What the one window adds: a suggested pair opens under Manual as a reaction, where a primer can be added or removed
// (before, the pair had to be found again in the other module).
import { useState, type CSSProperties } from 'react'
import type { PcrPrimer } from './inSilicoPcr'
import type { RegionPair } from './primersForRegion'
import PcrManualPanel from './PcrView'
import RegionPairsPanel from './RegionPrimersView'
import RegionDesignPanel from './RegionDesignView'
import PcrMatchControl from './PcrMatchControl'
import PcrMismatchControl from './PcrMismatchControl'
import { asMapPrimers, initialPrimerSource, MATCH_DEFAULT, MISMATCH_DEFAULT, primersOfPair, PRODUCT_UP_TO_MIN, type PrimerSource, type ReactionPrimer } from './pcrWorkbench'
import NumberInput from '../../ui/NumberInput'
import type { AnnotationVisibility } from '../../map/useMapData'
import type { MatchMode } from '../../io/oligoMatch'
import { useOligoTables } from '../../io/useOligoTables'
import OligoListsButton from '../../workspace/OligoListsButton'
import { OligoListsNotice } from '../../workspace/OligoListsStart'
import NoRegionNote from './NoRegionNote'
import { readLiveRegion } from './liveRegion'
import { unreadableListsLine } from '../../io/oligoListsState'
import TopologyToggle from '../TopologyToggle'
import { segmentButtonClass } from '../../ui/segmentButton'
import type { ToolResultApi } from '../toolTypes'
import { toolRoot, toolHeader, toolMuted } from '../toolWindowStyles'
import { CHROME_INPUT_BG, CHROME_TEXT } from '../../ui/chromeColors'
import { formatBp, formatNumber } from '../../util/formatNumber'
import { rangeLength } from '../../util/rangeGeometry'

export interface PcrPayload {
  sequence: string
  circular: boolean
  docTitle: string
  /** Primers already in the reaction when the window opens (started from a primer's context menu, or a PCR of a cloning plan). */
  initialPrimers?: PcrPrimer[]
  /** The region that was selected when the module was started (0-based inclusive; start > end spans the origin), or none. */
  region?: { start: number; end: number } | null
  /** The window the region was selected in, and its annotations and the ones its map hides, as they were when the module started:
   *  the live Sequence View of a suggested pair reads them. Absent when the window was opened by another module. */
  editorName?: string
  features?: unknown
  primers?: unknown
  visibility?: AnnotationVisibility
}

const DEFAULT_MAX_PRODUCT = 10000

const regionLabel = (r: { start: number; end: number }, n: number): string => {
  const len = formatBp(rangeLength(r.start, r.end, n))
  return r.start > r.end ? `${formatNumber(r.start + 1)}-${formatNumber(r.end + 1)}, across the origin (${len})` : `${formatNumber(r.start + 1)}-${formatNumber(r.end + 1)} (${len})`
}

export default function PcrWorkbenchView({ payload, api }: { payload: PcrPayload; api: ToolResultApi }) {
  const oligos = useOligoTables(true) // a tool window is always "open"
  const tableOligos = oligos.merged.oligos
  // The 3' match and the topology of the window, for both views. Always start circular (issues #66/#74): the topology a file
  // states is not trusted, linear is an explicit choice. payload.circular is intentionally ignored.
  const [k, setK] = useState(MATCH_DEFAULT)
  // How many mismatches a binding site may have to be listed besides the exact ones (0 = the exact sites only), for the three views.
  const [maxMismatches, setMaxMismatches] = useState(MISMATCH_DEFAULT)
  const [circular, setCircular] = useState(true)
  // The region the window works on: the one PCR was started on, or the selection taken later with "Use selection" (liveRegion.ts)
  const [region, setRegion] = useState(payload.region ?? null)
  const [source, setSource] = useState<PrimerSource>(() => initialPrimerSource(!!region, (payload.initialPrimers?.length ?? 0) > 0))
  // The reaction of the Manual view, held here so it outlasts a change of view. The primers the window was started with came from a map: they carry that mark.
  const [selected, setSelected] = useState<ReactionPrimer[]>(() => asMapPrimers(payload.initialPrimers ?? []))
  // The two settings of the search for pairs.
  const [mode, setMode] = useState<MatchMode>('anchored3')
  const [maxProduct, setMaxProduct] = useState(DEFAULT_MAX_PRODUCT)

  const openInManual = (pair: RegionPair) => {
    // the pair comes from the tables with its whole sequence: none of its primers is a map primer, so nothing is completed from the tables
    setSelected(primersOfPair(pair))
    setSource('manual')
  }

  // Suggested and Design are always open to choose: without a region they say what to do and carry the button that takes the selection of the construct (it used to be greyed, the reason in a tooltip)
  const useSelection = async () => {
    if (!payload.editorName) return
    const live = await readLiveRegion(payload.editorName, payload.sequence, payload.docTitle)
    if ('region' in live) setRegion(live.region)
    else window.toastr?.warning(live.reason, 'PCR')
  }
  return (
    <div style={toolRoot}>
      {/* ONE header row (20.11.2026, variant B of the header proposals): what the window works on, where the primers come from, the region; the settings and
          the oligo lists (one button, its menu is the shared OligoTablePicker) at the right. It was five rows: header, choice and settings, a row of list chips. */}
      <div style={{ ...toolHeader, flexWrap: 'wrap', rowGap: 6 }}>
        <strong>PCR</strong>
        <span style={{ ...toolMuted, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}>
          {payload.docTitle} · {formatBp(payload.sequence.length)}
        </span>
        <div style={field}>
          <span style={fieldLabel}>Primers</span>
          <div className="bp3-button-group bp3-small" role="radiogroup" aria-label="Primers" data-tour="pcr-mode">
            <button
              type="button"
              role="radio"
              aria-checked={source === 'suggested'}
              className={segmentButtonClass(source === 'suggested')}
              style={sourceButton}
              title="Primer pairs from the oligo tables whose product contains the selected region"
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
              title="PCR with chosen primers"
              onClick={() => setSource('manual')}
            >
              Manual
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={source === 'design'}
              className={segmentButtonClass(source === 'design')}
              style={sourceButton}
              title="New primers whose product is exactly the selected region"
              onClick={() => setSource('design')}
            >
              Design
            </button>
          </div>
        </div>
        {(source === 'suggested' || source === 'design') && region && (
          <div style={field}>
            <span style={fieldLabel}>Region</span>
            <span style={{ fontSize: 13, fontVariantNumeric: 'tabular-nums' }}>{regionLabel(region, payload.sequence.length)}</span>
          </div>
        )}
        <span style={{ marginLeft: 'auto' }} />
        {source === 'suggested' && region && (
          <>
            <label style={field} title="Which oligos count as binding the construct">
              <span style={fieldLabel}>Match</span>
              <select value={mode} onChange={(e) => setMode(e.target.value as MatchMode)} style={control}>
                <option value="full">Full length only</option>
                <option value="anchored3">Full length + 3′-anchored (allow 5′ overhang)</option>
              </select>
            </label>
            <label style={field} title="Largest product listed">
              <span style={fieldLabel}>Product up to (bp)</span>
              {/* NumberInput keeps what is typed until it is a valid size: the field that clamped every keystroke turned 5000 into 100000 */}
              <NumberInput min={PRODUCT_UP_TO_MIN} step={500} value={maxProduct} onCommit={setMaxProduct} style={{ ...control, width: 96 }} />
            </label>
          </>
        )}
        {/* The oligo tables, once for all three views: the suggested pairs are found in them, the Manual search looks a primer up in them, Design reuses and numbers. */}
        <span data-tour="pcr-tables" style={{ display: 'inline-flex' }}>
          <OligoListsButton api={oligos} />
        </span>
        <span data-tour="pcr-match" style={{ display: 'inline-flex', alignItems: 'baseline', gap: 10 }}>
          <PcrMatchControl k={k} onChange={setK} />
          <PcrMismatchControl value={maxMismatches} onChange={setMaxMismatches} />
        </span>
        <TopologyToggle
          dataTour="pcr-topology"
          circular={circular}
          onChange={setCircular}
          circularHint="Circular template: products may span the origin"
          linearHint="Linear template: no products across the ends"
        />
      </div>
      {/* A list whose file could not be read is said here, for all three views, with the reason; the search goes on with the other lists. */}
      {unreadableListsLine(oligos) !== null && (
        <div style={{ padding: '8px 12px 0' }}>
          <OligoListsNotice api={oligos} />
        </div>
      )}

      {(source === 'design' || source === 'suggested') && !region ? (
        <NoRegionNote docTitle={payload.docTitle} canUse={!!payload.editorName} onUse={() => void useSelection()} />
      ) : source === 'design' && region ? (
        <RegionDesignPanel
          sequence={payload.sequence}
          region={region}
          docTitle={payload.docTitle}
          editorName={payload.editorName ?? 'pcr'}
          features={payload.features}
          primers={payload.primers}
          visibility={payload.visibility}
          circular={circular}
          k={k}
          maxMismatches={maxMismatches}
          tables={oligos}
          tableOligos={tableOligos}
          onOpenInManual={openInManual}
        />
      ) : source === 'suggested' && region ? (
        <RegionPairsPanel
          sequence={payload.sequence}
          region={region}
          editorName={payload.editorName ?? 'pcr'}
          features={payload.features}
          primers={payload.primers}
          visibility={payload.visibility}
          circular={circular}
          k={k}
          maxMismatches={maxMismatches}
          tableOligos={tableOligos}
          mode={mode}
          maxProduct={maxProduct}
          onOpenInManual={openInManual}
          tables={oligos}
          onDesign={() => setSource('design')}
        />
      ) : (
        <PcrManualPanel
          sequence={payload.sequence}
          circular={circular}
          k={k}
          maxMismatches={maxMismatches}
          tableOligos={tableOligos}
          selected={selected}
          setSelected={setSelected}
          api={api}
        />
      )}
    </div>
  )
}

// A label beside its control, so the header stays one row (it was a label above its control, in a row of its own).
const field: CSSProperties = { display: 'flex', alignItems: 'center', gap: 6 }
const fieldLabel: CSSProperties = { fontSize: 11, opacity: 0.6, whiteSpace: 'nowrap' }
const sourceButton: CSSProperties = { minHeight: 24 }
const control: CSSProperties = { background: CHROME_INPUT_BG, color: CHROME_TEXT, border: '1px solid rgba(255,255,255,0.14)', borderRadius: 4, padding: '3px 6px', font: '13px system-ui' }
