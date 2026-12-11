// The result of comparing several plasmids: the digests that TELL THEM APART, the simulated gel of the
// chosen one (one lane per plasmid), the ranked table and the discrimination matrix. Shown by the
// Digest window for two or more plasmids (DigestWorkbenchView). Until 2026-11-19 this file also held
// the "Compare digests" window around it; that module went into Digest (issue #206).
import { useEffect, useState, type CSSProperties } from 'react'
import { hiddenBandCount, type compareDigests, type CompareCombo, type DiscReason } from './comparator'
import type { DigestOptions } from './digestModel'
import DigestOptionsControls from './DigestOptionsControls'
import VirtualGel, { type GelLane } from './VirtualGel'
import { bandsLargestFirst } from './gelModel'
import { CHROME_BG } from '../../ui/chromeColors'
import { TOOL_BODY_PADDING, toolHeader, toolBody, toolStickyBar, toolTable, toolTh, toolTd, toolNote } from '../toolWindowStyles'
import { MethylationBadges } from '../../enzymes/MethylationBadge'
import { enzymeNameWithKitNumber } from '../../enzymes/enzymeDisplayName'
import { formatBp, formatNumber } from '../../util/formatNumber'
import { keyActivate } from '../../util/keyActivate'

const REASON_BG: Record<DiscReason, string> = {
  absent: '#3a2a2a',
  count: '#2a3a2a',
  size: '#2a2a3a',
  same: 'transparent',
}
const REASON_LABEL: Record<DiscReason, string> = {
  absent: 'absent in some',
  count: 'different cut count',
  size: 'different sizes',
  same: 'same',
}

/** `hideOptions`: the window around it has the settings row already. `onOpenInManual`: offered on the
 *  shown combination, to take it into a digest that can be changed by hand. */
export function ComparatorResults({
  result,
  opts,
  setOpts,
  hideOptions,
  onOpenInManual,
  onActiveEnzymesChange,
}: {
  result: ReturnType<typeof compareDigests>
  opts: DigestOptions
  setOpts: (o: DigestOptions) => void
  hideOptions?: boolean
  onOpenInManual?: (enzymes: string[]) => void
  /** Reports the enzymes of the currently shown combination so the vector map updates. */
  onActiveEnzymesChange?: (enzymes: string[]) => void
}) {
  const { plasmids, matrix, discriminating, combos, rejected, indistinguishable, relaxed } = result
  // Which combination's gel is shown. Default = the top (first) combo; click a table row to view
  // any other. Reset to the top whenever a fresh comparison/settings change re-ranks the list.
  const [sel, setSel] = useState(0)
  useEffect(() => setSel(0), [result])
  // the discrimination matrix is folded when the window opens (issue #227); the choice lasts while the window lives
  const [matrixOpen, setMatrixOpen] = useState(false)
  const selIdx = Math.min(sel, Math.max(0, combos.length - 1))
  const chosen = combos[selIdx]
  const chosenEnzymes = chosen ? chosen.enzymes : EMPTY_ENZYMES
  useEffect(() => {
    onActiveEnzymesChange?.(chosenEnzymes)
  }, [chosenEnzymes, onActiveEnzymesChange])
  const maxLen = Math.max(1, ...matrix.flatMap((r) => r.perPlasmid.map((p) => p.fragments.reduce((a, b) => a + b, 0))))
  const lanes: GelLane[] = chosen ? chosen.fragSets.map((frags, i) => ({ label: plasmids[i], fragments: frags })) : []
  const anyCompromise = combos.some((c) => hiddenBandCount(c) > 0)

  return (
    <>
      <div style={{ ...header, borderTop: '1px solid rgba(255,255,255,0.08)' }}>
        <span style={{ opacity: 0.6, fontSize: 12 }}>
          {plasmids.length} plasmids · {discriminating.length} discriminating enzymes · {combos.length} combinations
          {rejected > 0 ? ` · ${rejected} rejected (co-migrating or out-of-range bands)` : ''}
          {indistinguishable > 0 ? ` · ${indistinguishable} without distinct patterns` : ''}
          {relaxed ? ' · band settings relaxed' : ''}
        </span>
      </div>

      {!hideOptions && <DigestOptionsControls value={opts} onChange={setOpts} />}

      <div style={body} data-fit-scroll>
        {combos.length === 0 ? (
          <div style={{ opacity: 0.6 }}>No combination distinguishes these plasmids.</div>
        ) : (
          <>
            {relaxed && (
              <div style={toolNote}>
                No combination meets the band settings; the list is ranked by discrimination alone.
                Co-migrating and unresolved bands are listed under each gel.
              </div>
            )}
            {/* The heading of the gel with "Open in Manual" stays in view while the table of combinations scrolls under it (30.11.2026, a project rule). It stands in the body, not in the section of the
                gel: a sticky element stops where its section ends, and the table is the next one. The surface behind it is opaque (the heading itself is dimmed); the negative margin takes back the gap of
                the body, so that the heading stands as close to its gel as it did. */}
            <div style={{ ...toolStickyBar(CHROME_BG, TOOL_BODY_PADDING), minHeight: 28, marginBottom: -18 }}>
              <h4 style={{ ...h4, display: 'flex', alignItems: 'center', gap: 10 }}>
                Gel {chosen ? `#${selIdx + 1}: ${chosen.enzymes.map(enzymeNameWithKitNumber).join(' + ')}` : ''}
                {chosen && onOpenInManual && (
                  <button
                    type="button"
                    className="bp3-button bp3-small"
                    title="Shows this digest under Manual, where enzymes can be added or removed"
                    onClick={() => onOpenInManual(chosen.enzymes)}
                  >
                    Open in Manual
                  </button>
                )}
              </h4>
            </div>
            <section style={{ overflowX: 'auto', maxWidth: '100%' }}>
              <VirtualGel lanes={lanes} seqLen={maxLen} />
              {chosen && <LaneCaveats combo={chosen} plasmids={plasmids} />}
            </section>

            <section style={{ overflowX: 'auto', maxWidth: '100%' }}>
              {/* The one instruction the table needs sits on its heading. The paragraph below the table
                  (selection rule, sort order, excluded count) was removed in the module review
                  2026-10-11: it repeated the header line, the settings and the columns. */}
              <h4 style={{ ...h4, display: 'flex', alignItems: 'baseline', gap: 10 }}>
                Discriminating combinations
                <span style={{ fontSize: 12, fontWeight: 400, opacity: 0.6, marginLeft: 'auto' }}>Click a row to show its gel.</span>
              </h4>
              <table style={table}>
                <thead>
                  <tr>
                    <th style={{ ...th, width: 26, minWidth: 26, padding: '6px 4px', textAlign: 'center' }}></th>
                    <th style={th}>#</th>
                    <th style={th}>Enzymes</th>
                    {/* The list is ORDERED by band size (issue #85) but SELECTED by discriminability,
                        so the selection criterion has to stay readable on the row. */}
                    <th style={th} title="Bands resolved differently between the two most similar plasmids">
                      Visible differences
                    </th>
                    <th style={th}>Largest band</th>
                    {/* Only when there is something to report — an all-zero column would read as a
                        cost that had to be weighed when there was none. A combination that passed
                        the band rules can still land here: `minDiff` is a size ratio, co-migration
                        is a lane distance, and by default nothing caps the largest fragment. */}
                    {anyCompromise && (
                      <th style={th} title="Co-migrating bands and fragments under 100 bp or over 10 kb">
                        Unresolved bands
                      </th>
                    )}
                    {plasmids.map((p) => (
                      <th key={p} style={th}>Bands in {p} (bp)</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {combos.map((c, i) => (
                    <tr
                      key={c.enzymes.join('+')}
                      onClick={() => setSel(i)}
                      tabIndex={0}
                      aria-selected={i === selIdx}
                      onKeyDown={keyActivate(() => setSel(i))}
                      title="Show this combination's gel"
                      style={{ cursor: 'pointer', background: i === selIdx ? 'rgba(74,144,217,0.28)' : 'transparent' }}
                    >
                      <td style={{ ...td, width: 26, minWidth: 26, padding: '5px 4px', textAlign: 'center', color: '#4a90d9', fontWeight: 700 }}>{i === selIdx ? '▶' : ''}</td>
                      <td style={td}>{i + 1}</td>
                      <td style={{ ...td, fontWeight: 600 }}>
                        {c.enzymes.map(enzymeNameWithKitNumber).join(' + ')}
                        <MethylationBadges enzymes={c.enzymes} />
                      </td>
                      <td style={{ ...td, fontVariantNumeric: 'tabular-nums' }}>{formatNumber(c.diff.worstCount)}</td>
                      <td style={{ ...td, fontVariantNumeric: 'tabular-nums' }}>{formatBp(c.quality.largestFragment)}</td>
                      {anyCompromise && (
                        <td style={{ ...td, fontVariantNumeric: 'tabular-nums', color: hiddenBandCount(c) > 0 ? '#f0c987' : undefined }}>
                          {hiddenBandCount(c) > 0 ? formatNumber(hiddenBandCount(c)) : '-'}
                        </td>
                      )}
                      {c.fragSets.map((frags, pi) => (
                        <td key={pi} style={{ ...td, fontVariantNumeric: 'tabular-nums' }}>{bandsLargestFirst(frags).join(', ')}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>

            <section>
              {/* The matrix lists every cutting enzyme with every band of every plasmid in one cell (134 numbers in a cell for an enzyme with many sites), so it stands folded until the user unfolds it
                  (issue #227, 03.12.2026). The fold is the one of the oligo table in Custom cloning (chevron, title, `aria-expanded`); a folded matrix renders no rows. */}
              <button
                type="button"
                className="bp3-button bp3-minimal bp3-small"
                aria-expanded={matrixOpen}
                aria-label={matrixOpen ? 'Fold the discrimination matrix' : 'Unfold the discrimination matrix'}
                onClick={() => setMatrixOpen((o) => !o)}
                style={{ marginBottom: matrixOpen ? 6 : 0 }}
              >
                <span className={`bp3-icon bp3-icon-chevron-${matrixOpen ? 'down' : 'right'}`} />
                <span style={h4Text}>Discrimination matrix (all cutting enzymes)</span>
              </button>
              {matrixOpen && (
                <table style={table}>
                  <thead>
                    <tr>
                      <th style={th}>Enzyme</th>
                      <th style={th}>Reason</th>
                      {plasmids.map((p) => (
                        <th key={p} style={th}>{p}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {matrix
                      .filter((r) => r.perPlasmid.some((p) => p.cuts > 0))
                      .map((r) => (
                        <tr key={r.enzyme} style={{ background: REASON_BG[r.reason] }}>
                          <td style={{ ...td, fontWeight: r.reason !== 'same' ? 700 : 400 }}>{r.enzyme}</td>
                          <td style={td}>{r.reason === 'same' ? '' : REASON_LABEL[r.reason]}</td>
                          {r.perPlasmid.map((p, pi) => (
                            <td key={pi} style={{ ...td, fontVariantNumeric: 'tabular-nums' }}>
                              {p.cuts === 0 ? '-' : `${p.cuts}× (${bandsLargestFirst(p.fragments).join(', ')})`}
                            </td>
                          ))}
                        </tr>
                      ))}
                  </tbody>
                </table>
              )}
            </section>
          </>
        )}
      </div>
    </>
  )
}

/** What the SHOWN gel leaves out, per lane — the same statement the manual digest makes, because it
 *  is the same fact about the same gel. Renders nothing when the gel shows everything. */
function LaneCaveats({ combo, plasmids }: { combo: CompareCombo; plasmids: string[] }) {
  const rows = combo.compromise
    .map((l, i) => ({ plasmid: plasmids[i], ...l }))
    .filter((l) => l.comigrating.length > 0 || l.invisible.length > 0)
  if (rows.length === 0) return null
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 8 }}>
      {rows.map((l) => (
        <div key={l.plasmid} style={toolNote}>
          <strong>{l.plasmid}</strong>
          {l.comigrating.length > 0 && (
            <>
              {'; '}
              {l.comigrating.map(bandsLargestFirst).sort((x, y) => y[0] - x[0]).map((g) => g.map((f) => formatBp(f)).join(' / ')).join('; ')} co-migrate.
            </>
          )}
          {l.invisible.length > 0 && (
            <>
              {' '}
              {bandsLargestFirst(l.invisible).map((f) => formatBp(f)).join(', ')} outside the resolvable range (100 bp-10 kb).
            </>
          )}
        </div>
      ))}
    </div>
  )
}

const EMPTY_ENZYMES: string[] = []
// Shared tool-window chrome (../toolWindowStyles); the overrides below are this view's own.
const header = toolHeader
// Wider gap: this window stacks several distinct blocks rather than one list.
const body: CSSProperties = { ...toolBody, gap: 18, scrollbarGutter: 'stable' }
const h4: CSSProperties = { margin: '0 0 6px', fontSize: 13, fontWeight: 600, opacity: 0.85 }
// the title of a section that can be folded: the look of `h4`, inside a button
const h4Text: CSSProperties = { fontSize: 13, fontWeight: 600, opacity: 0.85 }
const table = toolTable
// The comparison table must not wrap — enzyme combinations stay on one line.
const th: CSSProperties = { ...toolTh, whiteSpace: 'nowrap' }
const td: CSSProperties = { ...toolTd, whiteSpace: 'nowrap' }
