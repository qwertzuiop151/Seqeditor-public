// The ranked digests of ONE plasmid: the gel of the shortlist and its table.
//
// The result part of the former Optimal digest window, shown by the Digest window for one plasmid
// (issue #206, 2026-11-19). The window around it supplies the header, the topology and the settings;
// this part owns only which row the gel shows.
import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import { useUniverseCutsitesReady } from '../../enzymes/universeCutsites'
import CutsitesPending from '../../enzymes/CutsitesPending'
import { cutPositionsByEnzyme, digestSettingsConflicts, isDefaultDigestOptions, type DigestCombo, type DigestOptions, type DigestResult } from './digestModel'
import type { DigestJob } from './digestJob'
import { useDigestJob } from './useDigestJob'
import { fastDigestEnzymeDefs } from './fastDigestSet'
import VirtualGel, { wrapLabel, type GelLane } from './VirtualGel'
import { bandsLargestFirst } from './gelModel'
import { MethylationBadges } from '../../enzymes/MethylationBadge'
import { enzymeNameWithKitNumber } from '../../enzymes/enzymeDisplayName'
import { keyActivate } from '../../util/keyActivate'
import { CHROME_BG } from '../../ui/chromeColors'
import { TOOL_BODY_PADDING, toolBody, toolStickyBar, toolTable, toolTh, toolTd } from '../toolWindowStyles'

/** The plan for one construct, or null while its cut sites are still being read in the background
 *  (issue #150: the window is up with its settings and a spinner instead of freezing on a genome),
 *  and while a large search over the enzyme combinations is still running (`useDigestJob.ts`). */
export function useOptimalDigestPlan(sequence: string, circular: boolean, opts: DigestOptions): DigestResult | null {
  const cutsReady = useUniverseCutsitesReady(sequence, circular)
  // The cut positions come from the shared cut-site cache and are read here; the search over the
  // combinations is the job, which runs at once when small and in a worker when large.
  const positions = useMemo(() => (cutsReady ? cutPositionsByEnzyme(sequence, circular, fastDigestEnzymeDefs()) : null), [cutsReady, sequence, circular])
  const seqLen = sequence.length
  const job = useMemo<DigestJob | null>(() => (positions ? { kind: 'plan', positions, seqLen, circular, opts } : null), [positions, seqLen, circular, opts])
  const combos = useDigestJob<DigestCombo[]>(job)
  return useMemo(
    () => (positions && combos ? { seqLen, combos, cutters: Object.keys(positions).filter((e) => positions[e].length > 0) } : null),
    [positions, combos, seqLen],
  )
}

export default function OptimalDigestBody({
  planned,
  onOpenInManual,
  opts,
  onRestoreDefaults,
  onActiveEnzymesChange,
}: {
  planned: DigestResult | null
  /** Offered on a row shown alone: take its enzymes into a digest that can be changed by hand. */
  onOpenInManual?: (enzymes: string[]) => void
  /** The settings the plan was made with, to name the one that excludes every digest (UI prototype F8). */
  opts?: DigestOptions
  /** Put the settings back to the defaults; offered when no digest meets the settings and they differ from the defaults. */
  onRestoreDefaults?: () => void
  /** Reports the enzymes of the clicked row (or empty when all combinations are shown) so the vector map updates. */
  onActiveEnzymesChange?: (enzymes: string[]) => void
}) {
  // Which combination the gel shows: null = all of them (the default — the whole shortlist side by
  // side is what makes it a shortlist), a number = that one alone. Issue #98: with ten lanes the
  // ladder sits at the far left, so reading combination 9 against it means measuring across the
  // whole gel. Clicking a row puts that lane next to the ladder; clicking it again returns to all.
  const [sel, setSel] = useState<number | null>(null)
  // A fresh plan re-ranks the list, so combination 7 is no longer the same digest. Drop back to all.
  useEffect(() => setSel(null), [planned])

  const activeEnzymes =
    planned && sel !== null && sel < planned.combos.length ? planned.combos[sel].enzymes : EMPTY_ENZYMES
  useEffect(() => {
    onActiveEnzymesChange?.(activeEnzymes)
  }, [activeEnzymes, onActiveEnzymesChange])

  if (!planned) return <CutsitesPending />
  const result = planned
  if (result.combos.length === 0) {
    // F8 / R61: the zero result names what excludes every digest and offers the way back, as the next step (blue).
    const conflicts = opts ? digestSettingsConflicts(opts) : []
    const canRestore = !!onRestoreDefaults && !!opts && !isDefaultDigestOptions(opts)
    return (
      <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'flex-start' }}>
        <div style={{ fontSize: 13 }}>No digest meets these settings.</div>
        {conflicts.map((c) => (
          <div key={c} style={{ fontSize: 13, color: '#e4a15c' }}>{c}</div>
        ))}
        {canRestore && (
          <button type="button" className="bp3-button bp3-intent-primary bp3-icon-reset" onClick={onRestoreDefaults}>
            Restore defaults
          </button>
        )}
      </div>
    )
  }
  const selIdx = sel !== null && sel < result.combos.length ? sel : null

  // The lane label carries the KIT NUMBER, because that label is what you read while picking the
  // tube off the shelf (2026-07-28). VirtualGel wraps a long label onto several lines.
  const laneOf = (c: (typeof result.combos)[number]): GelLane => ({
    label: c.enzymes.map(enzymeNameWithKitNumber).join(' + '),
    fragments: c.fragments,
  })
  const lanes: GelLane[] = selIdx === null ? result.combos.map(laneOf) : [laneOf(result.combos[selIdx])]
  // Reserve the label height of the tallest lane in this shortlist so clicking between 1-line and
  // 2-line enzyme combinations never shifts the table vertically.
  const stableLabelLines = Math.max(1, ...result.combos.map((c) => wrapLabel(laneOf(c).label).length))

  return (
    <div style={body} data-fit-scroll>
      <div style={gelHead}>
        <span style={{ fontSize: 13, fontWeight: 600 }}>
          {selIdx === null
            ? `Gel: all ${result.combos.length} combinations`
            : `Gel #${selIdx + 1}: ${result.combos[selIdx].enzymes.map(enzymeNameWithKitNumber).join(' + ')}`}
        </span>
        {selIdx !== null && (
          <button type="button" className="bp3-button bp3-minimal bp3-small" onClick={() => setSel(null)}>
            Show all
          </button>
        )}
        {selIdx !== null && onOpenInManual && (
          <button
            type="button"
            className="bp3-button bp3-small"
            title="Shows this digest under Manual, where enzymes can be added or removed"
            onClick={() => onOpenInManual(result.combos[selIdx].enzymes)}
          >
            Open in Manual
          </button>
        )}
        {/* The one instruction this view has, where the eye is — it stood under the table, off
            screen (UX review 09.10., S3-11). */}
        <span style={{ fontSize: 12, opacity: 0.6, marginLeft: 'auto' }}>Click a row to show that digest alone.</span>
      </div>
      <div style={gelScroll}>
        <VirtualGel lanes={lanes} seqLen={result.seqLen} dataTour="digest-gel" minLabelLines={stableLabelLines} />
      </div>
      <table style={table} data-tour="digest-digests">
        <thead>
          <tr>
            <th style={markerCol}></th>
            <th style={rankCol}>#</th>
            <th style={th}>Enzymes</th>
            <th style={bandsCol}>Bands</th>
            <th style={th}>Fragment sizes (bp)</th>
          </tr>
        </thead>
        <tbody>
          {result.combos.map((c, i) => (
            <tr
              key={c.enzymes.join('+')}
              onClick={() => setSel(i === selIdx ? null : i)}
              tabIndex={0}
              aria-selected={i === selIdx}
              onKeyDown={keyActivate(() => setSel(i === selIdx ? null : i))}
              title={i === selIdx ? 'Show all combinations' : 'Show this combination alone'}
              style={{ cursor: 'pointer', background: i === selIdx ? 'rgba(74,144,217,0.28)' : 'transparent' }}
            >
              <td style={{ ...markerCell, color: '#4a90d9', fontWeight: 700 }}>{i === selIdx ? '▶' : ''}</td>
              <td style={rankCell}>{i + 1}</td>
              <td style={{ ...td, fontWeight: 600 }}>
                {c.enzymes.map(enzymeNameWithKitNumber).join(' + ')}
                {/* A recommended combination can contain an enzyme that will not cut
                    plasmid from a standard dam+ strain — say so where the recommendation is. */}
                <MethylationBadges enzymes={c.enzymes} />
              </td>
              <td style={bandsCell}>{c.n}</td>
              <td style={{ ...td, fontVariantNumeric: 'tabular-nums' }}>{bandsLargestFirst(c.fragments).join(', ')}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

const EMPTY_ENZYMES: string[] = []
// Shared tool-window chrome (../toolWindowStyles) — this view uses it unchanged.
const body: CSSProperties = { ...toolBody, overflowX: 'hidden', scrollbarGutter: 'stable' }
const gelScroll: CSSProperties = { overflowX: 'auto', maxWidth: '100%', flex: 'none' }
const table = toolTable
const th = toolTh
const td = toolTd
const markerCol: CSSProperties = { ...th, width: 26, minWidth: 26, padding: '6px 4px', textAlign: 'center' }
const markerCell: CSSProperties = { ...td, width: 26, minWidth: 26, padding: '5px 4px', textAlign: 'center' }
const rankCol: CSSProperties = { ...th, width: 34, minWidth: 34 }
const rankCell: CSSProperties = { ...td, width: 34, minWidth: 34, fontVariantNumeric: 'tabular-nums' }
const bandsCol: CSSProperties = { ...th, width: 64, minWidth: 64 }
const bandsCell: CSSProperties = { ...td, width: 64, minWidth: 64, fontVariantNumeric: 'tabular-nums' }
// Fixed minHeight matches the action buttons so clicking a row never pushes the gel or table down.
const gelHead: CSSProperties = { display: 'flex', alignItems: 'center', gap: 10, minHeight: 28, marginBottom: -4, ...toolStickyBar(CHROME_BG, TOOL_BODY_PADDING) }
