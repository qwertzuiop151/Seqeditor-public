// issue #47 — "Enzymes cutting here…" on a sequence selection.
//
// ROUND 3 (2026-07-25), after the review of round 2. Two complaints, both addressed here:
//
//   1. A live-rendered Sequence Map excerpt was wanted inside the dialog. ROUND 4
//      (2026-07-26) embeds the REAL OVE Sequence View, holding the SELECTED STRETCH ONLY
//      (SelectionSequenceView, a project rule). Rounds 2 and 3 drew look-alikes — first a grey axis
//      bar, then hand-rendered base letters with our own tick placement (SelectionBaseMap, now
//      DELETED); round 4's own first attempt fed the whole plasmid and merely scrolled to the
//      selection, which was rejected the same day (only the selected region belongs there). With the
//      real renderer there is no base cap and no second rendering to keep in sync, the cut ticks are
//      OVE's own, and the excerpt inherits the SOURCE window's display settings rather than OVE's
//      defaults (which had shown CDS translations nobody asked for).
//
//   2. There was no way to choose which enzymes are shown; two enzymes were chosen and
//      they cut five times somewhere in the whole construct. Filtering now
//      runs on four axes (cuts in the construct / cuts in the selection / ends / recognition site),
//      plus a name search. It opens on UNIQUE CUTTERS ONLY (by decision) and
//      the filter state is deliberately NOT persisted: every invocation starts at the default.
//
// The cut counts are TEXT on every row ("BamHI · 1× in construct · 2× here"), not just a colour, and
// whatever the filters removed is always counted out loud — no silent truncation.
//
// The picked enzymes are ADDED to the window's cut-site filter (by decision): nothing that was
// already displayed disappears behind the user's back.
import { useEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import Overlay from '../workspace/Overlay'
import ResizeGrip from '../ui/ResizeGrip'
import { clampBoxSize, readBoxSize, writeBoxSize, type BoxSize } from '../ui/resizableBox'
import { useEditorName } from '../editor/editorNameContext'
import { getSeqData } from '../ove/selectors'
import store from '../ove/store'
import { computeEnzymesInRange } from './enzymesInRange'
import { useUniverseCutsitesReady } from './universeCutsites'
import CutsitesPending from './CutsitesPending'
import { groupIsoschizomers } from './isoschizomers'
import { addEnzymesToFilter } from './enzymeFilterController'
import { applyEnzymeFilters, defaultFilterState, describeCuts, type EnzymeFilterState, type FilterableGroup } from './enzymeFilterAxes'
import { labStockNumber } from './labStockCatalog'
import { MethylationBadge } from './MethylationBadge'
import EnzymeFilterBar from './EnzymeFilterBar'
import SelectionSequenceView from './SelectionSequenceView'
import { dialogBody, firstCutOffset, listedRows, notShownLine, previewStretch } from './enzymesInSelectionRows'
import { rangeLength } from '../util/rangeGeometry'
import { cutsiteColor } from '../map/shapes'
import { formatNumber } from '../util/formatNumber'

/** Beyond this many distinct enzymes the list is unreadable; the rest is reported, not hidden silently. */
const MAX_LABELLED = 120

// THE WINDOW IS RESIZABLE, AND ITS SIZE IS REMEMBERED (2026-09-09: the box was a fixed
// size, which fails when the selected sequence is longer). A fixed height is wrong here
// for a structural reason rather than a cosmetic one: the embedded Sequence View is the real OVE
// editor showing the SELECTED STRETCH, so the number of rows it has to display is set by the
// selection, which the dialog cannot know in advance and the user can.
const SIZE_KEY = 'seqeditor.enzymesHere.size.v1'
const MIN_W = 520
const MIN_H = 420

/** The viewport, minus the margin `.app-overlay--top` reserves (6vh top and bottom, 16px sides). */
function viewportLimits() {
  const vw = typeof window === 'undefined' ? 1280 : window.innerWidth
  const vh = typeof window === 'undefined' ? 900 : window.innerHeight
  return { minW: MIN_W, minH: MIN_H, maxW: Math.round(vw - 32), maxH: Math.round(vh * 0.88) }
}

function initialSize(): BoxSize {
  const lim = viewportLimits()
  // No remembered size: the width this dialog has always had, and a height that leaves the
  // sequence view more room than the old fixed 300 px did.
  const wish = readBoxSize(SIZE_KEY) ?? { w: Math.min(1180, lim.maxW), h: Math.min(820, lim.maxH) }
  return clampBoxSize(wish, lim)
}

type EnzymeEntry = FilterableGroup

export default function EnzymesInSelectionDialog({
  range,
  docTitle,
  onClose,
}: {
  range: { start: number; end: number } | null
  /** The construct the selection belongs to; named in the title (module review 2026-10-11). */
  docTitle?: string
  onClose: () => void
}) {
  if (!range) return null
  return (
    <Overlay onDismiss={onClose} variant="top">
      <Body range={range} docTitle={docTitle} onClose={onClose} />
    </Overlay>
  )
}

function Body({ range, docTitle, onClose }: { range: { start: number; end: number }; docTitle?: string; onClose: () => void }) {
  const editorName = useEditorName()
  const [active, setActive] = useState<Set<string>>(new Set())
  // Groups the user opened to choose a specific member instead of the representative.
  const [filters, setFilters] = useState<EnzymeFilterState>(defaultFilterState)
  const [size, setSize] = useState<BoxSize>(initialSize)
  const sizeAtPress = useRef<BoxSize>(size)
  const liveSize = useRef<BoxSize>(size)

  // OVE re-measures on a WINDOW resize event, not on a container resize — so growing this dialog
  // does not reflow the editor embedded in it on its own (the same reason DocWindow fires this).
  // OVE debounces its handler, so one event per committed size is fine.
  useEffect(() => {
    window.dispatchEvent(new Event('resize'))
  }, [size.w, size.h])

  // The two parts of the box that must follow its height, rather than the viewport: the sequence
  // view (the reason to make it bigger at all) and the enzyme list.
  const listMaxHeight = Math.max(90, Math.round(size.h * 0.2))

  const seq = getSeqData(editorName) as { sequence?: string; circular?: boolean } | undefined
  const sequence = seq?.sequence ?? ''
  const circular = !!seq?.circular
  const seqLen = sequence.length
  const { start, end } = range
  const spanLen = rangeLength(start, end, seqLen)

  // From the shared cut-site cache, which a background worker fills per construct (issue #150);
  // until it has, the dialog is up with a spinner where the list goes.
  const cutsReady = useUniverseCutsitesReady(sequence, circular)
  const cuts = useMemo(
    () => (cutsReady ? computeEnzymesInRange(sequence, circular, start, end) : []),
    [cutsReady, sequence, circular, start, end],
  )

  // ONE ROW PER ENZYME, isoschizomer or not (module review 2026-10-11: nothing tells the user
  // that the rows are grouped, nor that the grouping can be expanded; so every
  // enzyme is listed). The list used to merge interchangeable enzymes into one row with a
  // "+n" that expanded them (2026-07-25); the grouping still supplies each enzyme's geometry and
  // in-selection positions, it just no longer decides the rows. Unique cutters first.
  const allGroups: EnzymeEntry[] = useMemo(() => {
    const toOffset = (p: number) => (((p - start) % seqLen) + seqLen) % seqLen
    const out: EnzymeEntry[] = []
    for (const g of groupIsoschizomers(cuts)) {
      const positions = g.positions.map(toOffset).sort((a, b) => a - b)
      for (const m of g.members) out.push({ ...g, name: m, positions, members: [m] })
    }
    return out.sort((a, b) => a.totalCuts - b.totalCuts || a.positions[0] - b.positions[0] || a.name.localeCompare(b.name))
  }, [cuts, start, seqLen])

  // The four filter axes. An ACTIVE enzyme is never filtered away underneath the user: hiding a row
  // just picked (and is about to add to the map) would silently drop it from "Add active".
  const { kept, hiddenByFilter } = useMemo(() => {
    const res = applyEnzymeFilters(allGroups, filters)
    const keptNames = new Set(res.kept.map((g) => g.name))
    const rescued = allGroups.filter((g) => active.has(g.name) && !keptNames.has(g.name))
    return {
      kept: [...res.kept, ...rescued].sort(
        (a, b) => a.totalCuts - b.totalCuts || a.positions[0] - b.positions[0] || a.name.localeCompare(b.name),
      ) as EnzymeEntry[],
      hiddenByFilter: res.hidden - rescued.length,
    }
  }, [allGroups, filters, active])

  // The limit applies to the rows that are not ticked: a ticked enzyme is always listed, so it is drawn in the view and added by the button
  // whatever its rank (enzymesInSelectionRows.ts; a ticked frequent cutter used to fall behind the limit and "Add 1 to map" added nothing).
  const shown = useMemo(() => listedRows(kept, (name) => active.has(name), MAX_LABELLED), [kept, active])
  const overCap = kept.length - shown.length

  // The enzymes whose cut sites the EMBEDDED Sequence View should draw: exactly the ticked ones.
  // OVE computes and places the ticks itself from this set, which is the whole point of embedding the
  // real component — nothing here converts a cut position into a pixel any more.
  const activeNames = useMemo(() => shown.filter((e) => active.has(e.name)).map((e) => e.name), [shown, active])

  // The list is computed on the WHOLE construct, so a cut whose recognition site reaches over an edge of the selection is counted here,
  // while a view of the selected bases alone cannot find that site. The preview therefore GROWS, just enough to hold the whole site of every
  // ticked cut, and shrinks again when it is unticked (29.11.2026: "dynamische Erweiterung, wenn die an den Raendern ueberlappen"); the
  // selection is marked inside it. The selection itself (title, list, Add) is unchanged.
  const activeKey = activeNames.join('|')
  const stretch = useMemo(() => {
    const ticked = new Set(activeNames.map((n) => n.toLowerCase()))
    return previewStretch(cuts, (name) => ticked.has(name.toLowerCase()), { start, end }, seqLen, circular)
  }, [cuts, activeKey, start, end, seqLen, circular]) // eslint-disable-line react-hooks/exhaustive-deps
  // What still cannot be drawn even in the grown stretch (only when it has reached the length of a circular construct); normally nothing.
  const notShown = useMemo(() => notShownLine(cuts, activeNames, stretch, seqLen), [cuts, activeKey, stretch, seqLen]) // eslint-disable-line react-hooks/exhaustive-deps


  // Ticking an enzyme centres the preview on its first cut in the selection (2026-10-11).
  const [focusBp, setFocusBp] = useState<{ bp: number; tick: number } | undefined>(undefined)
  const toggle = (name: string) => {
    const adding = !active.has(name)
    setActive((prev) => {
      const next = new Set(prev)
      if (next.has(name)) next.delete(name)
      else next.add(name)
      return next
    })
    if (!adding) return
    // the smallest offset, not the smallest absolute position: across the origin the two differ
    const bp = firstCutOffset(allGroups, name)
    if (bp != null) setFocusBp((f) => ({ bp, tick: (f?.tick ?? 0) + 1 }))
  }

  const apply = () => {
    if (active.size === 0) return
    // Keep the on-map order (unique cutters first) rather than click order.
    const names = shown.filter((e) => active.has(e.name)).map((e) => e.name)
    if (names.length === 0) return
    addEnzymesToFilter(names, store, editorName)
    window.toastr?.success(
      `${names.length} enzyme${names.length === 1 ? '' : 's'} added to the map.`,
      'Enzymes',
    )
    onClose()
  }

  const spanLabel = `${start + 1}-${end + 1}${end < start ? ' (across the origin)' : ''}`
  const body = dialogBody(cutsReady, allGroups.length)

  return (
    <div
      className="confirm-dialog confirm-dialog--wide bp3-dark"
      role="dialog"
      aria-label="Enzymes cutting in the selection"
      // The size is state, not CSS: the class caps the width, and a user-set width has to be able
      // to exceed that cap. `maxWidth: none` is what lets it.
      style={{ width: size.w, height: size.h, maxWidth: 'none', display: 'flex', flexDirection: 'column', position: 'relative' }}
    >
      <h3 className="confirm-dialog__title">
        Enzymes cutting in {docTitle ?? 'the selection'}{' '}
        <span style={{ fontWeight: 400, opacity: 0.6, fontSize: 13 }}>({spanLabel}, {formatNumber(spanLen)} bp)</span>
      </h3>

      <div
        className="confirm-dialog__message"
        // minHeight 0 so this flex child may actually shrink; without it a tall body pushes the
        // buttons off the bottom edge of a box the user has made smaller.
        style={{ display: 'flex', flexDirection: 'column', gap: 8, flex: 1, minHeight: 0, overflowY: 'auto' }}
      >
        {/* Spinner, sentence or list is ONE decision (enzymesInSelectionRows.ts). The sentence used to be chosen first, on an empty list,
            and the list is empty while the background scan runs: over a genome the dialog stated "No cut sites" until the result arrived. */}
        {body === 'pending' ? (
          <CutsitesPending />
        ) : body === 'none' ? (
          <span style={{ opacity: 0.7 }}>No cut sites in the selection.</span>
        ) : (
          <>
            <EnzymeFilterBar value={filters} onChange={setFilters} />


            {/* THE REAL OVE Sequence View, scrolled to the selection and showing the
                cut sites of whatever is ticked. Not a drawing of one: same renderer, same colours,
                same coordinates as the window the user came from. */}
            <SelectionSequenceView
              sourceEditorName={editorName}
              selection={range}
              stretch={stretch}
              enzymeNames={activeNames}
              height="fill"
              // the focus is counted from the selection's start; the view counts from the start of the grown stretch
              focusBp={focusBp && { bp: focusBp.bp + stretch.lead, tick: focusBp.tick }}
            />

            {notShown && <div style={{ fontSize: 12, ...muted }}>{notShown}</div>}

            {/* The enzymes as a LIST, with the cut counts spelled out — a colour alone is not
                actionable, and the count is the thing you pick on. */}
            {shown.length === 0 ? (
              <div style={{ ...muted, fontSize: 12, padding: '6px 2px' }}>
                No enzyme matches the filters ({allGroups.length} in total).
              </div>
            ) : (
              <div style={{ ...listStyle, maxHeight: listMaxHeight }}>
                {shown.map((e) => {
                  const on = active.has(e.name)
                  return (
                    // UI prototype F11 (28.11.2026): each enzyme is a toggle BUTTON in the one button look (#54), not a tag; the
                    // state is said by shape (a tick, the pressed form), not by colour alone.
                    <button
                      key={e.name}
                      type="button"
                      onClick={() => toggle(e.name)}
                      aria-pressed={on}
                      title={on ? `${e.name}: selected; click to deselect` : `${e.name}: click to select`}
                      className={on ? 'bp3-button bp3-small bp3-active bp3-icon-tick' : 'bp3-button bp3-small'}
                      style={chipStyle}
                    >
                      <span style={{ color: on ? cutsiteColor(e.totalCuts) : '#e8ecf2', fontWeight: on ? 700 : 500 }}>
                        {e.name}
                      </span>
                      {/* issue #70: the number on the tube. Only shown for enzymes the lab actually
                          stocks, so its presence also says "you have this one". */}
                      {labStockNumber(e.name) !== undefined && (
                        <span
                          style={{ ...muted, fontSize: 11 }}
                          title={`FastDigest tube #${labStockNumber(e.name)}`}
                        >
                          #{labStockNumber(e.name)}
                        </span>
                      )}
                      <span style={{ ...muted, fontSize: 11 }}>· {describeCuts(e)}</span>
                      {/* An enzyme can be perfectly placed and still not cut YOUR prep. */}
                      <MethylationBadge enzyme={e.name} />
                    </button>
                  )
                })}
              </div>
            )}

            <div style={{ display: 'flex', alignItems: 'center', gap: 12, fontSize: 12, flexWrap: 'wrap', ...muted }}>
              {/* ONE count (module review 2026-10-11, why are there three base sets here?): the line
                  read "3 of 50 shown (165 sites in the selection) … 47 hidden by filters", three
                  quantities, one of them counting every cut of every isoschizomer separately.
                  Enzymes shown of enzymes cutting here; "reset filters" when the filters hide any. */}
              <span>
                <strong style={{ color: '#e8ecf2' }}>{shown.length}</strong> of {allGroups.length} enzymes shown
                {hiddenByFilter > 0 && (
                  <button type="button" style={{ ...linkStyle, marginLeft: 6 }} onClick={() => setFilters(defaultFilterState())}>
                    reset filters
                  </button>
                )}
              </span>
              <span>
                <strong style={{ color: '#e8ecf2' }}>{active.size}</strong> selected
              </span>
              {active.size > 0 && (
                <button type="button" style={linkStyle} onClick={() => setActive(new Set())}>
                  clear
                </button>
              )}
              {overCap > 0 && (
                <span style={{ marginLeft: 'auto', color: '#e4a15c' }}>
                  {overCap} further enzyme{overCap === 1 ? '' : 's'} not listed; narrow the filters or the selection.
                </span>
              )}
            </div>
          </>
        )}
      </div>

      <div className="confirm-dialog__actions">
        {/* UI prototype F11 / R61: why "Add to map" is grey is said beside it, not only in a tooltip; and the button turns blue only
            once it is the next step (#61), that is, once an enzyme is selected. */}
        {active.size === 0 && <span style={{ ...muted, fontSize: 12, marginRight: 'auto' }}>Select at least one enzyme from the list.</span>}
        <button type="button" className="bp3-button" onClick={onClose}>
          Cancel
        </button>
        <button
          type="button"
          className={active.size > 0 ? 'bp3-button bp3-intent-primary' : 'bp3-button'}
          disabled={active.size === 0}
          title={active.size === 0 ? 'Select an enzyme' : undefined}
          onClick={apply}
        >
          {active.size > 0 ? `Add ${active.size} to map` : 'Add to map'}
        </button>
      </div>

      <ResizeGrip
        title="Resize this window"
        onStart={() => {
          sizeAtPress.current = size
        }}
        onResize={(dx, dy) => {
          const from = sizeAtPress.current
          const next = clampBoxSize({ w: from.w + dx, h: from.h + dy }, viewportLimits())
          // Also into a ref: `onEnd` is captured when the gesture STARTS, so a closure over the
          // rendered `size` would remember the size the drag began at and store that one.
          liveSize.current = next
          setSize(next)
        }}
        onEnd={() => writeBoxSize(SIZE_KEY, liveSize.current)}
      />
    </div>
  )
}

const muted: CSSProperties = { color: 'rgba(255,255,255,0.55)' }
const linkStyle: CSSProperties = { background: 'none', border: 'none', padding: 0, color: '#7fb2e5', cursor: 'pointer', font: 'inherit', textDecoration: 'underline dotted' }
const listStyle: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  gap: 5,
  maxHeight: '18vh',
  overflowY: 'auto',
  padding: '2px 1px',
}
// Only the layout inside the button; the look is the one button look (Blueprint's dark button, #54).
const chipStyle: CSSProperties = {
  gap: 5,
  fontSize: 12,
  whiteSpace: 'nowrap',
}
