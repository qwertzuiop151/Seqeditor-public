// Primer pairs SUGGESTED for a region: the Suggested part of the PCR window (PcrWorkbenchView). Until 2026-11-19 this file was the whole
// "Find PCR primers" window; the header (3' match, topology), the oligo tables and the two settings of the search (which oligos count as
// binding, the largest product) are the frame's now.
//
// The pairs whose product contains the selected region, smallest product first, five at first; the chosen pair is shown in the Sequence View
// and as a full PCR check (PcrResultPanel: gel, products, binding sites). Nothing here calls a pair good or bad: size, number of products,
// and the PCR of the pair. `Open in Manual` takes the chosen pair into a reaction that can be changed by hand.
import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import { findRegionPrimerPairs, flanksOf, primerLabel, simulatePair, type RegionOligo, type RegionPair } from './primersForRegion'
import { noPairAdvice, pairSearchOptions } from './pcrWorkbench'
import { buildPairMap } from './regionMapData'
import type { AnnotationVisibility } from '../../map/useMapData'
import PcrResultPanel from './PcrResultPanel'
import type { MatchMode } from '../../io/oligoMatch'
import PairSequenceView from './PairSequenceView'
import { toolBody, toolTable, toolTh, toolTd } from '../toolWindowStyles'
import { formatBp, formatNumber } from '../../util/formatNumber'
import type { OligoTablesApi } from '../../io/useOligoTables'
import SuggestedWithoutOligos from './SuggestedWithoutOligos'
import { stepButton } from '../../ui/nextStep'

/** How many pairs are shown at first, and how many each "Show more" adds. */
const FIRST_SHOWN = 5
const MORE_SHOWN = 10

export default function RegionPairsPanel({
  sequence,
  region,
  editorName,
  features,
  primers,
  visibility,
  circular,
  k,
  maxMismatches = 0,
  tableOligos,
  mode,
  maxProduct,
  onOpenInManual,
  tables,
  onDesign,
}: {
  sequence: string
  /** The selected region, 0-based inclusive; start > end spans the origin. */
  region: { start: number; end: number }
  /** The window the region was selected in, and its annotations and the ones its map hides, as they were when the module started: the live map reads them. */
  editorName: string
  features: unknown
  primers: unknown
  visibility?: AnnotationVisibility
  /** The topology the window is set to, never the one of the file (issues #66/#74). */
  circular: boolean
  k: number
  /** The most mismatches a binding site may have to be listed besides the exact ones in the PCR check of a pair; left out = 0, the exact sites only. The window's frame always hands it its setting. */
  maxMismatches?: number
  tableOligos: RegionOligo[]
  mode: MatchMode
  maxProduct: number
  /** Take the chosen pair into a reaction that can be changed by hand. */
  onOpenInManual: (pair: RegionPair) => void
  /** The oligo lists the pairs are searched in: while none gives oligos the body is the way to add one. */
  tables: OligoTablesApi
  /** Switch the window to the Design view: new primers for the region, which need no list. */
  onDesign: () => void
}) {
  const [shown, setShown] = useState(FIRST_SHOWN)
  // the pair the Sequence View shows: a row is chosen by clicking it, the smallest product at first
  const [sel, setSel] = useState(0)
  // A changed search (which oligos bind, the largest product, the topology, the 3' match) gives another list: pair 3 is not the same pair any more.
  useEffect(() => {
    setShown(FIRST_SHOWN)
    setSel(0)
  }, [mode, maxProduct, circular, k])
  // The header's 3' match drives the list too (pairSearchOptions), so a listed pair is one its own PCR check finds.
  const found = useMemo(
    () => findRegionPrimerPairs(sequence, circular, tableOligos, region, pairSearchOptions(k, mode, maxProduct)),
    [sequence, circular, tableOligos, region, mode, maxProduct, k],
  )
  // Only the pairs on screen are simulated; "Show more" simulates the next ones.
  const simulated = useMemo(
    () => found.pairs.slice(0, shown).map((p) => simulatePair(sequence, circular, p, k, maxMismatches)),
    [found.pairs, shown, sequence, circular, k, maxMismatches],
  )
  const selected = simulated[Math.min(sel, simulated.length - 1)]
  const mapData = useMemo(
    () => (selected ? buildPairMap({ sequence, features, primers, visibility, region, pair: selected.pair }) : null),
    [selected, sequence, circular, features, primers, visibility, region],
  )

  const total = found.pairs.length
  return (
    <div style={columns}>
      <div style={right} data-fit-scroll>
        {tableOligos.length === 0 ? (
          <SuggestedWithoutOligos tables={tables} onDesign={onDesign} />
        ) : (
          <>
            {/* The oligos with ambiguous bases are not searched, and that is said, but as a few words beside the heading with the names in the
                tooltip: a row of their own above the result was too much (20.11.2026: no whole row for it). */}
            {total === 0 ? (
              // The way on, not only the finding: the settings that widen the search, and the blue button to the view that needs no oligo of the lists (the one next step).
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 8 }}>
                <div style={{ fontSize: 13 }}>
                  No pair of oligos gives a product of up to {formatBp(maxProduct)} that contains the region.
                  {found.degenerate.length > 0 && <DegenerateNote names={found.degenerate} />}
                </div>
                <div style={{ fontSize: 13 }}>{noPairAdvice(mode)}</div>
                <button type="button" className={stepButton(true, false)} onClick={onDesign}>
                  Design primers for this region
                </button>
              </div>
            ) : (
              <>
                <div>
                  <div style={sub}>
                    Primer pairs ({Math.min(shown, total)} of {formatNumber(total)})
                    {found.degenerate.length > 0 && <DegenerateNote names={found.degenerate} />}
                  </div>
                  <table style={toolTable}>
                    <thead>
                      <tr>
                        <th style={toolTh}>Forward</th>
                        <th style={toolTh}>Reverse</th>
                        <th style={toolTh}>Product (bp)</th>
                        <th style={toolTh}>Beyond region (bp)</th>
                        <th style={toolTh}>Products</th>
                      </tr>
                    </thead>
                    <tbody>
                      {simulated.map((s, i) => (
                        <tr key={i} onClick={() => setSel(i)} style={i === Math.min(sel, simulated.length - 1) ? chosenRow : { cursor: 'pointer' }}>
                          <td style={toolTd} title={`${s.pair.fwd.sequence}\nanneals at ${formatNumber(s.pair.fwdHit.start + 1)}-${formatNumber(s.pair.fwdHit.end + 1)}`}>
                            {primerLabel(s.pair.fwd)}
                          </td>
                          <td style={toolTd} title={`${s.pair.rev.sequence}\nanneals at ${formatNumber(s.pair.revHit.start + 1)}-${formatNumber(s.pair.revHit.end + 1)}`}>
                            {primerLabel(s.pair.rev)}
                          </td>
                          <td style={{ ...toolTd, fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}>{formatNumber(s.pair.length)}</td>
                          <td style={{ ...toolTd, fontVariantNumeric: 'tabular-nums' }}>
                            {(() => {
                              const { before, after } = flanksOf(s.pair.fwdHit, s.pair.revHit, region, sequence.length)
                              return `${formatNumber(before)} / ${formatNumber(after)}`
                            })()}
                          </td>
                          <td style={{ ...toolTd, fontVariantNumeric: 'tabular-nums' }}>{s.products.length}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {total > shown && (
                    <button type="button" className="bp3-button bp3-small" style={{ marginTop: 6 }} onClick={() => setShown((n) => n + MORE_SHOWN)}>
                      Show more
                    </button>
                  )}
                </div>
                {/* The Sequence View of the chosen pair (PairSequenceView: as tall as its rows need, or as made by hand with the grip, remembered). */}
                <PairSequenceView viewName={`${editorName}-pcrseq`} mapData={mapData} />
                {/* The PCR check of the chosen pair: the same result the Manual view shows (gel, products, binding sites). */}
                {selected && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                    <div style={{ ...sub, display: 'flex', alignItems: 'center', gap: 10, marginBottom: 0 }}>
                      PCR check: {primerLabel(selected.pair.fwd)} + {primerLabel(selected.pair.rev)}
                      {/* the one action that takes the chosen pair on: the blue of the next step (UI prototype R61) */}
                      <button
                        type="button"
                        className={stepButton(true)}
                        title="Shows this pair under Manual, where primers can be added or removed"
                        onClick={() => onOpenInManual(selected.pair)}
                      >
                        Open in Manual
                      </button>
                    </div>
                    <PcrResultPanel result={selected.result} />
                  </div>
                )}
              </>
            )}
          </>
        )}
      </div>
    </div>
  )
}

const columns: CSSProperties = { display: 'flex', flex: 1, minHeight: 0, alignItems: 'stretch' }
const right: CSSProperties = { ...toolBody, flex: 1, minWidth: 0, gap: 14 }
const sub: CSSProperties = { fontSize: 12, fontWeight: 600, opacity: 0.7, marginBottom: 6 }
const chosenRow: CSSProperties = { cursor: 'pointer', background: 'rgba(74,144,217,0.18)' }

/** "· 9 oligos with ambiguous bases not searched", the names in the tooltip. */
function DegenerateNote({ names }: { names: string[] }) {
  return (
    <span style={{ fontWeight: 400, marginLeft: 8 }} title={`Not searched (ambiguous bases): ${names.join(', ')}`}>
      · {formatNumber(names.length)} oligo{names.length === 1 ? '' : 's'} with ambiguous bases not searched
    </span>
  )
}
