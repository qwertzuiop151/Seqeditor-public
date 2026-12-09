// Discoverable "Enzymes" panel (BL-06; reworked 2026-07-12 per author request).
//
// The centrepiece is a SEARCHABLE checklist of every restriction enzyme in the
// universe (OVE's ~267 canonical enzymes + any custom/institute enzymes). The
// author ticks enzymes individually; a "Clear all" button empties the shown set
// in one click. Above the list, compact quick-toggles for the special cut-count
// groups (single/double/triple + Type IIS) remain as handy presets. The former
// "Golden Gate" one-click section is removed (author: "golden gate out").
//
// Every mutation delegates to the tested pure modules + the OVE filter
// controller — this component owns only presentation and local UI state.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import './EnzymePanel.css'
import store from '../ove/store'
import { useEditorName } from '../editor/editorNameContext'
import Overlay from '../workspace/Overlay'
import { getSeqData } from '../ove/selectors'
import { useOveSelector } from '../ove/useOveSelector'
import type { FilterEntry } from './enzymeTypes'
import { SPECIAL_FILTERS, type SpecialFilterKey } from './specialFilters'
import { getAllEnzymes, getAllEnzymeDefs, buildEnzyme, type EnzymeListItem } from './enzymeData'
import EnzymeKitHint from './EnzymeKitHint'
import { enzymeFilterValue } from './enzymeDisplayName'
import { cutCountsFor } from './enzymeCounts'
import { useUniverseCutsitesReady } from './universeCutsites'
import CutsitesPending from './CutsitesPending'
import { getCustomEnzymes, mergeCustomEnzymes } from './enzymeStorage'
import NewEnzymeDialog, { type NewEnzymeSpec } from './NewEnzymeDialog'
import TourScope from '../tour/TourScope'
import {
  readFilter,
  applyFilter,
  toggleSpecialGroup,
  addEnzymesToFilter,
  removeFilterEntry,
  refreshEnzymeUniverse,
} from './enzymeFilterController'

const SPECIAL_ORDER: SpecialFilterKey[] = ['single', 'double', 'triple', 'type2s']
const SPECIAL_VALUES = new Set<string>(SPECIAL_ORDER.map((k) => SPECIAL_FILTERS[k].value))

// Filters are equal when they list the same enzyme values in the same order — so
// useOveSelector re-renders the panel only when the displayed set actually changes.
const sameFilter = (a: FilterEntry[], b: FilterEntry[]): boolean =>
  a.length === b.length && a.every((e, i) => e.value === b[i].value)

// `title` = the construct the selection applies to: the panel acts on the ACTIVE window, and its
// three maps (module review 2026-10-11: "on which map?").
export default function EnzymePanel({ open, onClose, title }: { open: boolean; onClose: () => void; title?: string }) {
  // Multi-window: the shared Enzyme panel acts on the FOCUSED document (the shared top
  // bar wraps this in the focused doc's EditorNameContext); defaults to EDITOR_NAME.
  const editorName = useEditorName()
  // The displayed cut-site filter, live from the slice via the dock's subscription primitive.
  // Equal-by-value list so a re-render only happens when the filter actually changes.
  const filter = useOveSelector(() => readFilter(store, editorName), sameFilter)
  const [universe, setUniverse] = useState<EnzymeListItem[]>([])
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState<string | null>(null)
  // The panel stays mounted while closed and is not remounted for another construct, so a message
  // belongs to the opening and the window it was written in (whole-app review packet 3).
  useEffect(() => setStatus(null), [open, editorName])
  // FB-24: the custom-enzyme builder is now its own popup, opened by a "New enzyme" button.
  const [newEnzymeOpen, setNewEnzymeOpen] = useState(false)

  // The enzyme UNIVERSE comes from localStorage (custom enzymes), not the store — rebuild it
  // when the panel opens (and after adding a custom enzyme, which re-opens the flow).
  const rebuildUniverse = useCallback(() => setUniverse(getAllEnzymes(getCustomEnzymes())), [])
  useEffect(() => {
    if (open) rebuildUniverse()
  }, [open, rebuildUniverse])

  // Which specific enzymes are currently displayed (special groups excluded).
  const selectedValues = useMemo(
    () => new Set(filter.filter((e) => !SPECIAL_VALUES.has(e.value)).map((e) => e.value)),
    [filter],
  )

  // Is this row's enzyme currently displayed? Through the SHARED canonicalisation, never through the
  // row's own name — see enzymeFilterValue (issue #82). A row and its kit-sheet isoschizomer are one
  // selection, so both read as ticked; the row already says which tube that is.
  const isSelected = useCallback(
    (item: EnzymeListItem) => selectedValues.has(enzymeFilterValue(item.name)),
    [selectedValues],
  )

  // FB-35 wants the ticked enzymes at the top of the list. Re-sorting on every tick, though, pulls
  // the row out from under the pointer at the instant it is clicked: promoting one enzyme to the top
  // slides every row above it down by one, so a second click lands on the enzyme that was ABOVE the
  // one being aimed at (issue #82: "randomly AvrBI ... get activated"). So the order is a SNAPSHOT —
  // refreshed when the list changes for some other reason (panel opened, search edited, universe
  // rebuilt) and never while the user is clicking through it.
  const selectedRef = useRef(selectedValues)
  selectedRef.current = selectedValues
  const [orderSeed, setOrderSeed] = useState<ReadonlySet<string>>(new Set())
  useEffect(() => {
    setOrderSeed(new Set(selectedRef.current))
  }, [open, query, universe])

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase()
    const pool = q ? universe.filter((e) => e.name.toLowerCase().includes(q)) : universe.slice()
    return pool.sort((a, b) => {
      const rank = (item: EnzymeListItem) => (orderSeed.has(enzymeFilterValue(item.name)) ? 0 : 1)
      const d = rank(a) - rank(b)
      return d !== 0 ? d : a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
    })
  }, [universe, query, orderSeed])

  // FB-6c: how many times each enzyme cuts the loaded sequence ("BsaI (2)"). Computed
  // with OVE's own algorithm so it matches the cut sites on the map. Recomputed when the
  // sequence or the enzyme universe changes.
  //
  // ONLY WHILE THE PANEL IS OPEN (issue #148). The panel stays mounted when closed (its hooks run
  // before `if (!open) return null`), and the Workspace re-renders on every edit, so this scanned
  // all 353 enzymes over the whole construct on EVERY keystroke for a panel nobody was looking at:
  // ~130 ms per key on the 155 943 bp tobacco plastid genome, with no enzyme ticked at all.
  const seqData = getSeqData(editorName) as { sequence?: string; circular?: boolean } | undefined
  // AND ONLY ONCE THE SHARED SCAN IS THERE (issue #150): the counts come from the cut-site cache the
  // background worker fills when a construct opens. Before it lands the panel opens anyway, without
  // counts (a spinner in the list); after an edit the last counts stay on screen until the new ones
  // are in, instead of the panel freezing for a full scan.
  const cutsReady = useUniverseCutsitesReady(open ? seqData?.sequence : undefined, !!seqData?.circular)
  const cutCounts = useMemo(
    () => (open ? (cutsReady ? cutCountsFor(getAllEnzymeDefs(getCustomEnzymes()), seqData?.sequence, !!seqData?.circular) : null) : {}),
    [open, cutsReady, seqData?.sequence, seqData?.circular, universe],
  )
  // Kept per window: another construct's counts must never stand in for this one's.
  const lastCounts = useRef<{ editor: string; counts: Record<string, number> } | null>(null)
  if (cutCounts && open) lastCounts.current = { editor: editorName, counts: cutCounts }
  const shownCounts = cutCounts ?? (lastCounts.current?.editor === editorName ? lastCounts.current.counts : null)
  const counting = shownCounts == null

  // "Only enzymes that cut this construct" (module review 2026-10-11), the same switch and wording
  // as the manual digest, on by default there and here. A ticked enzyme stays listed even when it
  // does not cut, or it could not be unticked.
  const [onlyCutters, setOnlyCutters] = useState(true)
  const listed = useMemo(
    () => (onlyCutters && shownCounts ? visible.filter((e) => shownCounts[e.value] || isSelected(e)) : visible),
    [onlyCutters, visible, shownCounts, isSelected],
  )

  const hasSpecial = (key: SpecialFilterKey) =>
    filter.some((e) => e.value === SPECIAL_FILTERS[key].value)

  const onToggleSpecial = (key: SpecialFilterKey) => {
    toggleSpecialGroup(key, store, editorName)
  }

  const onToggleEnzyme = (item: EnzymeListItem) => {
    // Remove the entry ticking actually WROTE, not the one this row is named after — otherwise a
    // canonicalised row could be un-ticked without anything leaving the map.
    if (isSelected(item)) removeFilterEntry(enzymeFilterValue(item.name), store, editorName)
    else addEnzymesToFilter([item.name], store, editorName)
    // Issue #180: a candidate picked from a search leaves the field empty again.
    if (query) setQuery('')
  }

  // Clear all — empties the entire displayed set (specific enzymes AND special
  // groups), so no cut sites are shown until the author ticks some.
  const onClearAll = () => {
    applyFilter([], store, editorName)
    setStatus('All enzymes deselected.')
  }

  // FB-24: persist a custom enzyme built in the New-enzyme popup. Snip offsets come from
  // the dialog's interactive cut editor (already resolved to site-start offsets). Saves to
  // OVE-native customEnzymes (auto-loaded on reload), refreshes the universe, and shows the
  // new enzyme's cut sites immediately.
  const onAddCustom = (spec: NewEnzymeSpec) => {
    const enzyme = buildEnzyme({
      name: spec.name,
      site: spec.site,
      topSnipOffset: spec.topSnipOffset,
      bottomSnipOffset: spec.bottomSnipOffset,
      isType2S: spec.isType2S,
    })
    mergeCustomEnzymes({ [spec.name.toLowerCase()]: enzyme })
    refreshEnzymeUniverse(store, editorName)
    rebuildUniverse()
    addEnzymesToFilter([spec.name], store, editorName)
    setStatus(`Enzyme "${spec.name}" added.`)
    setNewEnzymeOpen(false)
  }

  if (!open) return null
  return (
    <TourScope toolId="enzymes">
    <Overlay onDismiss={onClose} variant="top">
      <div className="enzyme-panel bp3-dark" role="dialog" aria-label="Enzyme setup">
        <div className="enzyme-panel__header">
          <h3>Restriction enzymes{title ? `: ${title}` : ''}</h3>
          <button
            type="button"
            className="bp3-button bp3-minimal bp3-icon-cross"
            aria-label="Close"
            onClick={onClose}
          />
        </div>

        <div className="enzyme-panel__body">
          <section>
            {/* Quick presets for the cut-count groups — one tick shows every
                enzyme that cuts N times (or all Type IIS). */}
            <div className="enzyme-panel__groups" data-tour="enzymes-groups">
              {SPECIAL_ORDER.map((key) => (
                <label key={key} className="enzyme-panel__group-chip">
                  <input
                    type="checkbox"
                    checked={hasSpecial(key)}
                    onChange={() => onToggleSpecial(key)}
                  />
                  {/* OVE's own label is "Type IIS Enzymes" and the entry must match OVE exactly
                      (bpsToRegex.test); only the DISPLAY follows the panel's lower case. */}
                  {SPECIAL_FILTERS[key].label.replace(/ Enzymes$/, ' enzymes')}
                </label>
              ))}
            </div>

            <div className="enzyme-panel__toolbar">
              <div className="bp3-input-group enzyme-panel__search" data-tour="enzymes-search">
                <span className="bp3-icon bp3-icon-search" />
                <input
                  className="bp3-input"
                  style={{ width: '100%' }}
                  placeholder="Search enzymes (e.g. EcoRI, BsaI)"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => {
                    // Issue #179: Enter ticks the top candidate (the first listed enzyme not yet ticked).
                    if (e.key !== 'Enter' || !query.trim()) return
                    e.preventDefault()
                    const top = listed.find((it) => !isSelected(it))
                    if (top) onToggleEnzyme(top)
                  }}
                  autoFocus
                />
              </div>
              {/* Groups count too: with "Single cutters" ticked the map shows cut sites while the
                  counter said "0 selected", read as "the tick did not take" (newcomer audit 2026-10-10). */}
              <span className="enzyme-panel__count">
                {[
                  ...SPECIAL_ORDER.filter((k) => hasSpecial(k)).map((k) => SPECIAL_FILTERS[k].label.replace(/ Enzymes$/, ' enzymes')),
                  ...(selectedValues.size > 0 || !SPECIAL_ORDER.some((k) => hasSpecial(k))
                    ? [`${selectedValues.size} enzyme${selectedValues.size === 1 ? '' : 's'}`]
                    : []),
                ].join(' + ')}{' '}
                selected
              </span>
              <button
                type="button"
                className="bp3-button bp3-minimal bp3-small"
                onClick={onClearAll}
                disabled={filter.length === 0}
              >
                Clear all
              </button>
            </div>
            <label className="enzyme-panel__only-cutters" data-tour="enzymes-cutters">
              <input type="checkbox" checked={onlyCutters} onChange={(e) => setOnlyCutters(e.target.checked)} />
              only enzymes that cut this construct
            </label>

            <div className="enzyme-panel__list" role="listbox" aria-label="All enzymes" data-tour="enzymes-list">
              {counting && <CutsitesPending />}
              {!counting && listed.length === 0 && query.trim() && (
                <div className="enzyme-panel__empty">No enzymes match “{query}”.</div>
              )}
              {!counting && listed.map((item) => (
                <label key={item.value} className="enzyme-panel__listrow">
                  <input
                    type="checkbox"
                    checked={isSelected(item)}
                    onChange={() => onToggleEnzyme(item)}
                  />
                  {item.name}
                  {/* issue #69, and the reason it is an ANNOTATION rather than a rename: the list
                      holds 58 enzymes whose kit equivalent is already in it under its own name
                      (AccEBI/BamHI, AfaI/RsaI, BbsI/BpiI …). Renaming them would collide — measured:
                      of 58 candidates, 0 could be renamed without another entry disappearing. So the
                      name the user can actually order is written BESIDE the REBASE one, and nothing
                      is lost from the list. The kit number is the same tube number issue #70 shows. */}
                  <EnzymeKitHint name={item.name} />
                  {shownCounts?.[item.value] ? <span className="enzyme-panel__cutcount"> {shownCounts[item.value]}×</span> : null}
                </label>
              ))}
            </div>
          </section>

          <section>
            <h4>Custom enzymes</h4>
            {/* UI prototype F14 (28.11.2026): the normal button look (#54). It was green, the most saturated thing in the dialog,
                for the action a first-time user needs least. */}
            <button type="button" className="bp3-button bp3-icon-add" data-tour="enzymes-custom" onClick={() => setNewEnzymeOpen(true)}>
              New enzyme
            </button>
          </section>

          {status && <div className="enzyme-panel__status">{status}</div>}
        </div>

        {newEnzymeOpen && <NewEnzymeDialog onClose={() => setNewEnzymeOpen(false)} onAdd={onAddCustom} />}

        <div className="enzyme-panel__footer">
          {/* No "Reset to default" beside "Clear all": the default IS the empty set, so the two
              buttons did the same thing under two names (UX review 09.10., S2-22). */}
          {/* R61 (UI prototype 28.11.2026): once enzymes are chosen, closing to see their cut sites is the next step, so Done is blue;
              before that the step is ticking enzymes and no button is blue. */}
          <button type="button" className={filter.length > 0 ? 'bp3-button bp3-intent-primary' : 'bp3-button'} onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </Overlay>
    </TourScope>
  )
}
