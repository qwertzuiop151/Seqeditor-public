// "My own digest" — pick the enzymes yourself and see the gel (2026-07-28).
//
// The enzyme checklist is the ENZYME MANAGER's own list (`.enzyme-panel__list` / `__listrow` from
// EnzymePanel.css, plus <EnzymeKitHint>), so the names, the kit spelling and the tube numbers are the
// ones shown everywhere else — no second enzyme UI to keep in step.
//
// It starts EMPTY (issue #105). It used to seed itself from the enzymes ticked on the map, on the
// argument that such a selection IS a chosen enzyme set — but re-imposing it kept overwriting the
// user's own ticks, and the whole idea was ruled out: "just always start a manual digest with zero
// enzymes, no automatic preselection anymore! (is useless anyway)".
//
// issue #100 — it digests SEVERAL plasmids with ONE enzyme choice: cutting four constructs with the
// same enzyme meant four windows and four times the picking, and the four lanes could not be read
// against one ladder. The enzyme list therefore reports its cut counts over the whole selected set
// (the deciding quantity is no longer one number, so it is not shown as one — a project rule), and
// the gel gets one lane per plasmid.
import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react'
import { useEnzymeDefs } from '../../enzymes/useEnzymeUniverse'
import EnzymeKitHint from '../../enzymes/EnzymeKitHint'
import { enzymeNameWithKitNumber } from '../../enzymes/enzymeDisplayName'
import { MethylationBadges } from '../../enzymes/MethylationBadge'
import '../../enzymes/EnzymePanel.css'
import VirtualGel, { type GelLane } from './VirtualGel'
import { bandsLargestFirst } from './gelModel'
import { cutPositionsByEnzyme } from './digestModel'
import { useUniverseCutsitesReadyFor } from '../../enzymes/universeCutsites'
import CutsitesPending from '../../enzymes/CutsitesPending'
import { manualDigest, type ManualDigestResult } from './manualDigest'
import type { PlasmidInput } from './comparator'
import { formatBp, formatNumber } from '../../util/formatNumber'
import { toolTable, toolTh, toolTd, toolNote } from '../toolWindowStyles'
import { CHROME_BORDER, CHROME_INPUT_BG, CHROME_MUTED, CHROME_TEXT } from '../../ui/chromeColors'
import {
  cutsInFeatureCount,
  featureFilterSummary,
  matchesFeatureCutFilter,
  type FeatureCutFilter,
} from './featureCutFilter'

export default function ManualDigestPanel({
  plasmids,
  chosen: chosenFromHost,
  onChosenChange,
  featureFilter,
  onClearFeatureFilter,
}: {
  /** The plasmids to digest, each already carrying the topology the window is set to. */
  plasmids: PlasmidInput[]
  /** The ticked enzymes, when the window around the panel keeps them (the Digest window, issue
   *  #206: a suggested digest is opened here with its enzymes ticked, and the ticks outlast a
   *  change of view). Left out, the panel keeps them itself, as the Manual digest window does. */
  chosen?: string[]
  onChosenChange?: (next: string[]) => void
  /** Issue #258: when set (by clicking a feature on the plasmid map), restrict non-ticked enzymes to those cutting once in that feature. */
  featureFilter?: FeatureCutFilter | null
  onClearFeatureFilter?: () => void
}) {
  const [ownChosen, setOwnChosen] = useState<string[]>([])
  const chosen = chosenFromHost ?? ownChosen
  const setChosen = (next: string[]) => (onChosenChange ? onChosenChange(next) : setOwnChosen(next))
  const [query, setQuery] = useState('')
  const [onlyCutters, setOnlyCutters] = useState(true)

  // Subscribed, never read once: a custom enzyme created or redefined while the window is open is
  // listed and digested with at once (whole-app review packet 3; catalogue "The ENZYME SET a view draws from").
  const universe = useEnzymeDefs()

  // How often each enzyme cuts each selected plasmid — the numbers that decide whether an enzyme is
  // worth ticking at all. Computed once over the whole universe rather than per keystroke.
  // From the shared cut-site cache, filled by a background worker per construct (issue #150);
  // until it is, the list shows a spinner instead of the window freezing on a genome.
  const cutsReady = useUniverseCutsitesReadyFor(plasmids)
  const { cutCounts, cutPositions } = useMemo(() => {
    const counts: Record<string, number[]> = {}
    const positions: Record<string, number[][]> = {}
    if (!cutsReady) return { cutCounts: counts, cutPositions: positions }
    plasmids.forEach((p, i) => {
      if (!p.sequence) return
      const byName = cutPositionsByEnzyme(p.sequence, p.circular, universe)
      for (const [name, pos] of Object.entries(byName)) {
        const key = name.toLowerCase()
        if (!counts[key]) {
          counts[key] = plasmids.map(() => 0)
          positions[key] = plasmids.map(() => [])
        }
        counts[key][i] = pos.length
        positions[key][i] = pos
      }
    })
    return { cutCounts: counts, cutPositions: positions }
  }, [cutsReady, plasmids, universe])

  // A digest that arrives with its enzymes already ticked (the Digest window's "Open in Manual"): the
  // list is alphabetical, so the ticked row can be far below what is shown. The first one is brought
  // into view ONCE, when the list first shows its rows, and never afterwards: a tick by hand must not
  // move the list under the pointer (the enzyme-panel hazard in the module catalogue).
  const listRef = useRef<HTMLDivElement>(null)
  const broughtIntoView = useRef(false)
  useEffect(() => {
    if (broughtIntoView.current || !cutsReady) return
    broughtIntoView.current = true
    const list = listRef.current
    const row = list?.querySelector('input:checked')?.closest('label')
    if (!list || !row) return
    list.scrollTop += row.getBoundingClientRect().top - list.getBoundingClientRect().top - list.clientHeight / 3
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cutsReady])

  const cutsOf = (name: string) => cutCounts[name.toLowerCase()] ?? []
  const totalCuts = (name: string) => cutsOf(name).reduce((a, b) => a + b, 0)
  const activeFilter = featureFilter && featureFilter.plasmidIndex >= 0 && featureFilter.plasmidIndex < plasmids.length ? featureFilter : null
  const positionsForFilter = (name: string) => (activeFilter ? (cutPositions[name.toLowerCase()]?.[activeFilter.plasmidIndex] ?? []) : [])

  // NO PRE-SELECTION (issue #105: "just always start a manual digest with zero enzymes, no
  // automatic preselection anymore! (is useless anyway)"). Seeding from the map's cut-site filter was
  // meant to run once, but its effect depended on `cutCounts`, which is rebuilt whenever the plasmid
  // set or the topology changes — so every such change RE-IMPOSED the map's enzymes over whatever had
  // been ticked here. The window now starts empty and only the user writes to `chosen`.

  const q = query.trim().toLowerCase()
  const visible = useMemo(() => {
    return universe
      .filter((e) => {
        const isTicked = chosen.includes(e.name)
        // Issue #258: when a feature on the plasmid map is clicked, show enzymes cutting strictly once inside that feature (keep already-ticked enzymes visible).
        if (activeFilter && !isTicked) {
          if (!matchesFeatureCutFilter(positionsForFilter(e.name), activeFilter)) return false
        }
        // "Cuts" now means "cuts SOMETHING in the selection": an enzyme that cuts three of four
        // plasmids is exactly the one worth seeing, and hiding it would hide the difference.
        if (onlyCutters && totalCuts(e.name) === 0 && !isTicked) return false
        // A TICKED enzyme stays in the list whatever is typed: typing "XbaI" after ticking EcoRI made
        // EcoRI vanish while it was still being digested with (newcomer audit 2026-10-10).
        if (!q || isTicked) return true
        return e.name.toLowerCase().includes(q) || (e.site || '').toLowerCase().includes(q)
      })
      // Alphabetical, NOT ticked-first: re-sorting on a tick moves rows under the pointer and the
      // next click lands on a neighbour (the enzyme-panel hazard in the module catalogue).
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [universe, cutCounts, cutPositions, activeFilter, onlyCutters, q, chosen])

  const results = useMemo(
    () => plasmids.map((p) => manualDigest(p.sequence, p.circular, universe, chosen)),
    [plasmids, universe, chosen],
  )

  const toggle = (name: string) => {
    setChosen(chosen.includes(name) ? chosen.filter((n) => n !== name) : [...chosen, name])
    // Issue #180: a candidate picked from a search leaves the field empty again.
    if (query) setQuery('')
  }
  // Issue #179: Enter ticks the top candidate. Ticked enzymes stay listed whatever is typed, so the
  // candidate is the first row that matches the query and is not ticked yet.
  const onSearchKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter' || !q) return
    e.preventDefault()
    const top = visible.find((en) => !chosen.includes(en.name))
    if (top) toggle(top.name)
  }

  const multi = plasmids.length > 1
  const maxLen = Math.max(1, ...results.map((r) => r.seqLen))
  const lanes: GelLane[] = results.map((r, i) => ({ label: plasmids[i].title, fragments: r.fragments }))
  // An enzyme nobody's plasmid is cut by is worth saying once, not once per lane.
  // Not before the cut sites are in: an enzyme is not "a non-cutter" while it is still being counted.
  const deadEverywhere = cutsReady ? chosen.filter((n) => totalCuts(n) === 0) : []

  return (
    <div style={{ display: 'flex', gap: 16, alignItems: 'flex-start', flexWrap: 'wrap' }}>
      <div style={picker}>
        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          {/* A search field that LOOKS like one: framed, sunken, with the search glyph. The bare
              bp3-input sat flush with the panel and was not recognised as a field at all (module
              review 2026-10-11: a first user scrolled the whole list instead). Focused on open, so
              typing a name works without finding the field first. */}
          <div className="bp3-input-group" style={{ flex: 1, minWidth: 0 }}>
            <span className="bp3-icon bp3-icon-search" style={{ color: CHROME_MUTED }} />
            <input
              className="bp3-input"
              style={searchInput}
              placeholder="Enzyme name or site…"
              value={query}
              autoFocus
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={onSearchKeyDown}
            />
          </div>
          {chosen.length > 0 && (
            <button type="button" className="bp3-button bp3-minimal bp3-small" onClick={() => setChosen([])}>
              Clear
            </button>
          )}
        </div>
        <label style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11.5, opacity: 0.8 }}>
          <input type="checkbox" checked={onlyCutters} onChange={(e) => setOnlyCutters(e.target.checked)} />
          {multi ? 'only enzymes that cut at least one of them' : 'only enzymes that cut this construct'}
        </label>
        {activeFilter && (
          <div style={featureFilterBanner} data-digest-feature-filter>
            <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={featureFilterSummary(activeFilter, multi)}>
              {featureFilterSummary(activeFilter, multi)}
            </span>
            {onClearFeatureFilter && (
              <button
                type="button"
                className="bp3-button bp3-small bp3-icon-cross"
                aria-label="Clear feature filter"
                title="Remove feature filter and show all enzymes"
                onClick={onClearFeatureFilter}
                style={{ flex: 'none' }}
              />
            )}
          </div>
        )}
        <div ref={listRef} className="enzyme-panel__list" style={{ flex: 1, minHeight: 200, maxHeight: '60vh', overflowY: 'auto' }} role="listbox">
          {!cutsReady && <CutsitesPending />}
          {cutsReady && visible.length === 0 && (
            <div className="enzyme-panel__empty">
              {activeFilter && !q
                ? `No enzyme cuts once in "${activeFilter.featureName}".`
                : activeFilter
                  ? `No enzyme matching "${query}" cuts once in "${activeFilter.featureName}".`
                  : `No enzyme matches “${query}”.`}
            </div>
          )}
          {cutsReady && visible.map((e) => {
            const per = cutsOf(e.name)
            const cutsHere = per.reduce((a, b) => a + b, 0)
            const hits = per.filter((c) => c > 0).length
            const inFeature = activeFilter ? cutsInFeatureCount(positionsForFilter(e.name), activeFilter) : null
            const cutTooltip = multi
              ? plasmids.map((p, i) => `${p.title}: ${per[i] ?? 0}×`).join(' · ')
              : activeFilter
                ? `${inFeature}× in ${activeFilter.featureName} · ${cutsHere}× total`
                : undefined
            return (
              <label key={e.name} className="enzyme-panel__listrow">
                <input type="checkbox" checked={chosen.includes(e.name)} onChange={() => toggle(e.name)} />
                {e.name}
                <EnzymeKitHint name={e.name} />
                {/* With several plasmids one number cannot say it: an enzyme that cuts three of four
                    is a different proposition from one that cuts all four. Both are on the row. */}
                <span
                  className="enzyme-panel__cutcount"
                  title={cutTooltip}
                >
                  {' '}
                  ({cutsHere}×{multi ? ` in ${hits}/${plasmids.length}` : ''})
                </span>
              </label>
            )
          })}
        </div>
      </div>

      <div style={{ flex: '1 1 320px', minWidth: 240, display: 'flex', flexDirection: 'column', gap: 10 }}>
        {chosen.length === 0 ? (
          <div style={{ opacity: 0.6, fontSize: 12.5 }}>
            Select enzymes to digest with.
          </div>
        ) : (
          <>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
              <strong style={{ fontSize: 13 }}>{chosen.map(enzymeNameWithKitNumber).join(' + ')}</strong>
              <MethylationBadges enzymes={chosen} />
              <span style={{ opacity: 0.6, fontSize: 12 }}>
                {multi
                  ? `${plasmids.length} plasmids · ${plasmids[0].circular ? 'circular' : 'linear'}`
                  : `${results[0].fragments.length} fragment${results[0].fragments.length === 1 ? '' : 's'} · ${formatBp(results[0].seqLen)} ${plasmids[0].circular ? 'circular' : 'linear'}`}
              </span>
            </div>

            <div style={{ overflowX: 'auto', maxWidth: '100%' }}>
              <VirtualGel lanes={lanes} seqLen={maxLen} />
            </div>

            {deadEverywhere.length > 0 && (
              <div style={note}>
                <strong>{deadEverywhere.map(enzymeNameWithKitNumber).join(', ')}</strong>{' '}
                {deadEverywhere.length === 1 ? 'does' : 'do'} not cut {multi ? 'any of these constructs' : 'this construct'}.
              </div>
            )}

            {results.map((r, i) => (
              <LaneNotes
                key={plasmids[i].title}
                title={plasmids[i].title}
                result={r}
                named={multi}
                deadEverywhere={deadEverywhere}
              />
            ))}

            {/* The band pattern of the whole digest comes first and carries the weight; the cuts of
                each single enzyme are the detail below it (module review 2026-10-11). */}
            {multi ? (
              <table style={toolTable}>
                <thead>
                  <tr>
                    <th style={toolTh}>Plasmid</th>
                    <th style={toolTh}>Length</th>
                    <th style={toolTh}>Bands (bp)</th>
                  </tr>
                </thead>
                <tbody>
                  {results.map((r, i) => (
                    <tr key={plasmids[i].title}>
                      <td style={{ ...toolTd, fontWeight: 600 }}>{plasmids[i].title}</td>
                      <td style={{ ...toolTd, fontVariantNumeric: 'tabular-nums' }}>{formatBp(r.seqLen)}</td>
                      <td style={{ ...toolTd, fontVariantNumeric: 'tabular-nums' }}>
                        {r.fragments.length ? bandsLargestFirst(r.fragments).join(', ') : '-'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <div style={{ fontSize: 14 }}>
                Fragments: <strong style={{ fontVariantNumeric: 'tabular-nums' }}>{bandsLargestFirst(results[0].fragments).join(', ')}</strong>
              </div>
            )}
            <table style={toolTable}>
              <thead>
                <tr>
                  <th style={toolTh}>Enzyme</th>
                  {multi ? (
                    plasmids.map((p) => (
                      <th key={p.title} style={toolTh}>{p.title}</th>
                    ))
                  ) : (
                    <>
                      <th style={toolTh}>Cuts</th>
                      <th style={toolTh}>Positions (bp)</th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody>
                {chosen.map((name) => (
                  <tr key={name}>
                    <td style={{ ...toolTd, fontWeight: 600 }}>{enzymeNameWithKitNumber(name)}</td>
                    {multi ? (
                      results.map((r, i) => {
                        const pos = r.cuts.find((c) => c.enzyme === name)?.positions ?? []
                        return (
                          <td key={plasmids[i].title} style={{ ...toolTd, fontVariantNumeric: 'tabular-nums' }} title={pos.join(', ')}>
                            {pos.length === 0 ? '-' : `${pos.length}× (${pos.join(', ')})`}
                          </td>
                        )
                      })
                    ) : (
                      <>
                        <td style={toolTd}>{results[0].cuts.find((c) => c.enzyme === name)?.positions.length ?? 0}</td>
                        <td style={{ ...toolTd, fontVariantNumeric: 'tabular-nums' }}>
                          {results[0].cuts.find((c) => c.enzyme === name)?.positions.join(', ') || '-'}
                        </td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>

          </>
        )}
      </div>
    </div>
  )
}

/** What one lane will NOT show. With several plasmids the statement has to name the lane it is
 *  about, or four notes about four constructs read as four warnings about one. */
function LaneNotes({
  title,
  result,
  named,
  deadEverywhere,
}: {
  title: string
  result: ManualDigestResult
  named: boolean
  deadEverywhere: string[]
}) {
  // Enzymes already reported as cutting nothing anywhere are not repeated per lane.
  const nonCutters = result.nonCutters.filter((n) => !deadEverywhere.includes(n))
  if (nonCutters.length === 0 && result.comigrating.length === 0 && result.invisible.length === 0) return null
  const lane = named ? <strong>{title}</strong> : null
  return (
    <div style={note}>
      {lane}
      {nonCutters.length > 0 && (
        <>
          {named ? '; ' : ''}
          <strong>{nonCutters.map(enzymeNameWithKitNumber).join(', ')}</strong>{' '}
          {nonCutters.length === 1 ? 'does' : 'do'} not cut {named ? 'it' : 'this construct'}.
        </>
      )}
      {result.comigrating.length > 0 && (
        <>
          {named && nonCutters.length === 0 ? '; ' : ' '}
          {result.comigrating.map(bandsLargestFirst).sort((x, y) => y[0] - x[0]).map((g) => g.map((f) => formatNumber(f)).join(' / ')).join('; ')} co-migrate.
        </>
      )}
      {result.invisible.length > 0 && (
        <>
          {' '}
          {bandsLargestFirst(result.invisible).map((f) => formatBp(f)).join(', ')} outside the resolvable range (100 bp-10 kb).
        </>
      )}
    </div>
  )
}

const picker: CSSProperties = { flex: '0 0 250px', display: 'flex', flexDirection: 'column', gap: 6 }
const searchInput: CSSProperties = {
  width: '100%',
  background: CHROME_INPUT_BG,
  color: CHROME_TEXT,
  border: '1px solid rgba(255,255,255,0.22)',
  borderRadius: 4,
  boxShadow: 'none',
}
const note = toolNote
const featureFilterBanner: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 6,
  padding: '4px 6px 4px 8px',
  borderRadius: 4,
  border: `1px solid ${CHROME_BORDER}`,
  background: 'rgba(72, 148, 224, 0.14)',
  color: CHROME_TEXT,
  fontSize: 11.5,
}
