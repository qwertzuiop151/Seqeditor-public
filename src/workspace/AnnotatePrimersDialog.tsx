// issue #36 — "Annotate Primers" dialog. Add one or more oligo tables (.xlsx / .csv), ACCUMULATING —
// like QuickOpen's multi-folder: each "Add table…" APPENDS a removable chip; the match runs against
// ALL of them merged (de-duplicated by name+sequence). The chosen set is REMEMBERED across sessions
// (localStorage, src/io/oligoTableStore). Match every oligo against the FOCUSED construct (forward +
// reverse-complement, circular-aware), preview the hits, then write them on as primers in one
// undoable step. Fully client-side: the .xlsx is unzipped and parsed in the browser (fflate),
// nothing leaves the machine.
import { useEffect, useMemo, useState } from 'react'
import Overlay from './Overlay'
import OligoListsButton from './OligoListsButton'
import OligoListsStart, { OligoListsNotice } from './OligoListsStart'
import { useEditorName } from '../editor/editorNameContext'
import { getSeqData, getSlice } from '../ove/selectors'
import { hitsWithinSelection, matchOligos, type MatchMode, type OligoMatchResult } from '../io/oligoMatch'
import { filterHitsByName } from '../io/oligoNameSearch'
import { formatBp, formatNumber } from '../util/formatNumber'
import { scopeOf, selectionScopeLabel, wholeSequenceLabel } from '../io/annotatePrimersScope'
import { annotatePrimersFromHits } from '../io/annotatePrimers'
import { annotateButtonState } from '../io/annotatePrimersDedupe'
import { useOligoTables } from '../io/useOligoTables'
import { isOligoSourceActive } from '../io/oligoTableStore'
import { collectAnnotations, findIncompletePrimers } from '../io/incompletePrimers'
import { removeAnnotationsFromBuckets } from '../editor/annotationEdits'
import { useConfirm } from './confirmService'
import { stepButton } from '../ui/nextStep'
import { segmentButtonClass } from '../ui/segmentButton'
import TourScope from '../tour/TourScope'

export default function AnnotatePrimersDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const editorName = useEditorName()
  const confirm = useConfirm()
  // Bumped after a removal so `getSeqData` (read fresh each render) recomputes the counts.
  // The table set itself comes from the SHARED primer database hook below — the local copy this
  // dialog used to keep (its own file input + localStorage load/save) is gone with it, so the PCR
  // tool and this dialog cannot drift apart on which oligos are loaded.
  const [tick, setTick] = useState(0)
  const [mode, setMode] = useState<MatchMode>('full')
  // issue #138: filter the hit list by oligo name (module review 2026-10-10 — a filter over the
  // rows below, not a second match of the table).
  const [nameQuery, setNameQuery] = useState('')

  // Shared primer database (accumulating oligo tables, remembered across sessions).
  const oligos = useOligoTables(open)
  const { tables, reading, merged } = oligos

  void tick // read so the removal re-render re-runs getSeqData below
  const seq = open ? getSeqData(editorName) : null
  const construct = (seq?.sequence as string | undefined) ?? ''
  const circular = !!(seq as { circular?: boolean } | null)?.circular
  // issue #92: EVERY annotation, both buckets, unfiltered by type. Reading only `.primers` skipped
  // every PCR_primer — the type this app writes and the one every saved-and-reopened primer has —
  // which from the outside looked like "it only works on primers Annotate primers added". Filtering
  // by type at all is wrong here: a primer arrives as primer_bind, PCR_primer or misc_feature
  // depending on the program that wrote the file, and the name+length decide, not the type word.
  const livePrimers = useMemo(
    () => (seq ? collectAnnotations(seq as Parameters<typeof collectAnnotations>[0]) : []),
    [seq],
  )

  // issue #89: a selection SCOPES the annotation — only oligos sitting inside it are written on.
  // With nothing selected the whole construct is matched, as before. The dialog is modal, so the
  // selection cannot change underneath it; reading it per render is enough.
  const sel = open ? (getSlice(editorName).selectionLayer ?? null) : null
  const selection = sel && sel.start >= 0 && sel.end >= 0 ? sel : null
  // 17.11.2026: with a selection the dialog offers both ranges as a choice (io/annotatePrimersScope.ts).
  // It opens on the selection every time, so a choice made for one construct is not carried to the next.
  const [wholeSequence, setWholeSequence] = useState(false)
  useEffect(() => {
    if (open) setWholeSequence(false)
  }, [open])
  const scope = scopeOf(selection, wholeSequence)

  // Match the merged oligos against the construct, then narrow to the selection. Matching runs on
  // the WHOLE construct even when scoped, so that a hit crossing the selection boundary is seen and
  // dropped — matching a slice instead would invent hits at the cut ends.
  const result: OligoMatchResult | null = useMemo(() => {
    if (!merged.oligos.length || !construct) return null
    const full = matchOligos(construct, circular, merged.oligos, { mode })
    if (!scope) return full
    const hits = hitsWithinSelection(full.hits, scope, construct.length)
    return { ...full, hits, matchedOligos: new Set(hits.map((h) => h.name)).size }
  }, [merged, construct, circular, mode, scope?.start, scope?.end])

  // issue #54: primers on the construct that are now only a FRAGMENT of a known oligo (e.g. a feature
  // swap truncated them) — offer to remove them, using the same accumulated oligo tables.
  const incomplete = useMemo(() => {
    if (!construct || !merged.oligos.length || !livePrimers.length) return []
    return findIncompletePrimers(construct, circular, livePrimers, merged.oligos)
  }, [construct, circular, livePrimers, merged])

  if (!open) return null

  // The rows left after the name filter — the list on screen and exactly what Annotate writes.
  const hits = filterHitsByName(result?.hits ?? [], nameQuery)
  const matchedOligos = new Set(hits.map((h) => h.name)).size

  // issue #197: rows narrowed by the name filter are oligos the user PICKED. A picked oligo is
  // written whenever its name is not at its position, also where the site carries another name.
  const chosenByName = nameQuery.trim() !== ''

  const doAnnotate = () => {
    if (!hits.length) return
    const n = annotatePrimersFromHits(hits, editorName, { chosenByName })
    if (n >= 0) onClose()
  }

  // issue #54: remove the incomplete (truncated) primers — destructive, so confirm first.
  const doRemoveIncomplete = () => {
    if (incomplete.length === 0) return
    const names = incomplete.slice(0, 12).map((p) => `${p.name} (${p.currentLen}/${p.oligoLen} bp)`).join(', ')
    void confirm({
      title: `Remove ${incomplete.length} truncated primer annotation${incomplete.length === 1 ? '' : 's'}?`,
      message: `Truncated compared with the oligo table sequence: ${names}${incomplete.length > 12 ? ', …' : ''}. Ctrl+Z reverts the removal.`,
      confirmLabel: 'Remove',
      danger: true,
    }).then((ok) => {
      if (!ok) return
      // One dispatch across both buckets, so ONE Ctrl+Z puts the whole cleanup back (issue #92).
      const removed = removeAnnotationsFromBuckets(editorName, {
        primers: incomplete.filter((p) => p.bucket === 'primers').map((p) => p.id),
        features: incomplete.filter((p) => p.bucket === 'features').map((p) => p.id),
      })
      window.toastr?.success(`${removed} truncated primer annotation${removed === 1 ? '' : 's'} removed.`, 'Primers')
      setTick((t) => t + 1)
    })
  }

  // What Annotate would actually WRITE — the same decision annotatePrimersFromHits makes. The button
  // counted every hit, so a second run offered "Annotate 87 primers" for 87 primers already on the
  // map and only the toast afterwards said nothing was added (UX review 09.10.2026).
  // Count, label and the reason of every disabled state come from ONE pure function (issue #197:
  // the button was grey in five cases and said why in one).
  const button = annotateButtonState({
    hits,
    onMap: livePrimers,
    chosenByName,
    reading,
    unreadable: tables.filter((t) => isOligoSourceActive(t) && t.readError).map((t) => `${t.name}: ${t.readError}`),
    tableCount: tables.length,
    activeTableCount: tables.filter(isOligoSourceActive).length,
    oligoCount: merged.oligos.length,
    allHitCount: result?.hits.length ?? 0,
    inSelection: !!scope,
  })
  return (
    <TourScope toolId="annotate-primers">
    <Overlay onDismiss={onClose} variant="top">
      <div className="confirm-dialog bp3-dark" role="dialog" aria-label="Annotate primers" style={{ width: 560, maxWidth: '92vw' }}>
        <h3 className="confirm-dialog__title">Annotate primers</h3>
        {/* issue #89: say WHICH bases are being matched, the way the codon window does. Without this
            line a scoped run and a whole-construct run look identical and differ only in the hit
            count, which reads as "the table lost primers". */}
        {!!construct && !selection && (
          <div style={{ margin: '-6px 0 8px', fontSize: 12, opacity: 0.65 }}>
            {`Whole sequence · ${formatBp(construct.length)}`}
          </div>
        )}
        {/* With a selection the range is a CHOICE, not a line to overlook: a selection made by accident
            (one base) used to leave an empty list and a grey button (17.11.2026). Same control
            as the method choice of Custom cloning. */}
        {!!construct && !!selection && (
          <div className="bp3-button-group bp3-small" role="radiogroup" aria-label="Range" data-tour="annotate-range" style={{ margin: '-2px 0 10px' }}>
            <button type="button" role="radio" aria-checked={!wholeSequence} className={segmentButtonClass(!wholeSequence)} onClick={() => setWholeSequence(false)}>
              {selectionScopeLabel(selection, construct.length)}
            </button>
            <button type="button" role="radio" aria-checked={wholeSequence} className={segmentButtonClass(wholeSequence)} onClick={() => setWholeSequence(true)}>
              {wholeSequenceLabel(construct.length)}
            </button>
          </div>
        )}

        {!construct ? (
          <div className="confirm-dialog__message">No construct open.</div>
        ) : (
          <div className="confirm-dialog__message" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {/* The oligo lists behind one button, the same in every window that uses them (20.11.2026); its menu is the shared OligoTablePicker. While no list is loaded the
                button would be the only door and looks like a status: the dialog shows the way in directly, the blue Add oligo table… being the next required step. */}
            <div data-tour="annotate-tables">
              {tables.length === 0 ? (
                <OligoListsStart api={oligos} what="Searches the oligo tables for oligos that bind the sequence and annotates them as primers." />
              ) : (
                <div>
                  <OligoListsButton api={oligos} />
                </div>
              )}
            </div>
            {/* A list whose file cannot be read: said in the dialog, with the reason, not only in the tooltip of the grey button and the error log. */}
            <OligoListsNotice api={oligos} />

            {/* Match mode. The anchored option is a SUPERSET of full length: matching starts at the
                whole oligo and only falls back to shorter 3′ suffixes, so it annotates the complete
                hits too. Saying just "3′-anchored" read as "partial hits only" and made the
                relationship to "Remove incomplete" (which strips exactly those partial hits again)
                impossible to see (2026-07-25). */}
            {/* The two modes in the user's words (UX review 09.10.: "3′-anchored" and "5′ overhang"
                were jargon that explained itself only in a tooltip). The second is a superset of the
                first — everything the first finds, plus the oligos with a tail. */}
            {/* The match mode is a setting of the search: it appears with the first list, so the empty dialog shows one thing to do. */}
            {tables.length > 0 && (
              <div data-tour="annotate-match" style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '4px 14px', fontSize: 13 }}>
                <span style={{ opacity: 0.75 }}>Match:</span>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
                  <input type="radio" name="oligo-mode" checked={mode === 'full'} onChange={() => setMode('full')} />
                  Full length only
                </label>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, cursor: 'pointer' }} title="Oligos with a non-binding 5′ tail are annotated over their matching 3′ region.">
                  <input type="radio" name="oligo-mode" checked={mode === 'anchored3'} onChange={() => setMode('anchored3')} />
                  Full length + 3′-anchored (allow 5′ overhang)
                </label>
              </div>
            )}
            
            {/* issue #138: filter the hit list below by oligo name. No message about oligos that
                are not in the list (module review 2026-10-10). */}
            {tables.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <input
                  type="search"
                  className="bp3-input"
                  value={nameQuery}
                  onChange={(e) => setNameQuery(e.currentTarget.value)}
                  placeholder="Filter by oligo name"
                  aria-label="Oligo name"
                  style={{ width: '100%' }}
                />
              </div>
            )}

            {/* Summary + preview */}
            {/* Until the lists have been read from their files there is no count to state: "0 of 0
                oligos matched" was shown for that moment, which on a network share can be seconds
                and reads as a table that lost its oligos (issue #197). */}
            {tables.length > 0 && reading && merged.oligos.length === 0 && (
              <div style={{ fontSize: 13, opacity: 0.75 }}>Reading the oligo tables from their files.</div>
            )}
            {tables.length > 0 && !(reading && merged.oligos.length === 0) && (
              <div style={{ fontSize: 13 }}>
                <strong>{matchedOligos}</strong> of {result?.totalOligos ?? 0} oligos matched
                {' '}(<strong>{hits.length}</strong> site{hits.length === 1 ? '' : 's'})
                {/* Exact matching cannot place an ambiguous base, so these oligos are not matched.
                    Wording chosen in the module review 2026-10-10; the per-name amber box and the
                    count of table rows without a sequence were removed with it. */}
                {!!result?.degenerateOligos.length && (
                  <span style={{ opacity: 0.6 }}> · {result.degenerateOligos.length} primer{result.degenerateOligos.length === 1 ? '' : 's'} containing N skipped</span>
                )}
              </div>
            )}
            {hits.length > 0 && (
              <div data-tour="annotate-hits" style={{ maxHeight: 260, overflowY: 'auto', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 4 }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                  <thead>
                    <tr style={{ position: 'sticky', top: 0, background: '#232a33' }}>
                      <th style={thStyle}>Oligo</th>
                      <th style={thStyle}>Strand</th>
                      <th style={thStyle}>Position (bp)</th>
                      <th style={thStyle}>Bases matched</th>
                    </tr>
                  </thead>
                  <tbody>
                    {/* In map order: the reader of this list has the map in mind, not the table
                        (UX review 09.10., S3-08 — it was in table order). */}
                    {[...hits].sort((a, b) => a.start - b.start).map((h, i) => (
                      <tr key={`${h.name}-${h.start}-${h.strand}-${i}`} style={{ borderTop: '1px solid rgba(255,255,255,0.06)' }}>
                        <td style={tdStyle}>{h.name}</td>
                        <td style={tdStyle}>{h.forward ? '+ (fwd)' : '− (rev)'}</td>
                        <td style={tdStyle}>{formatNumber(h.start + 1)}-{formatNumber(h.end + 1)}{h.end < h.start ? ' (across the origin)' : ''}</td>
                        <td style={tdStyle}>{h.matchLen < h.oligoLen ? `${h.matchLen} of ${h.oligoLen}` : h.matchLen}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* issue #54: primers on the map that are now only a fragment of a known oligo. A separate
            task from annotating, so it is offered only when there is something to clean up, with
            its own sentence — a permanent red button beside the main action read as a second
            main action nobody could explain (UX review 09.10., S3-03). Scoped ANNOTATION (issue
            #89) must not silently scope this too: it looks at the WHOLE construct, and says so. */}
        {!!construct && incomplete.length > 0 && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 12, marginTop: 4 }}>
            <span style={{ opacity: 0.75 }}>
              Truncated primer annotation{incomplete.length === 1 ? '' : 's'}: {incomplete.length} (compared with oligo table sequence{scope ? '; whole construct' : ''})
            </span>
            <button type="button" className="bp3-button bp3-small" style={{ whiteSpace: 'nowrap', flexShrink: 0 }} onClick={doRemoveIncomplete}>
              Remove
            </button>
          </div>
        )}
        <div className="confirm-dialog__actions">
          {/* The blue of the next required step (UI prototype R61): Annotate is blue when it can act, the ordinary look while a list is missing, being read, or nothing binds. */}
          <button
            type="button"
            className={stepButton(button.reason === undefined, false)}
            data-tour="annotate-run"
            disabled={button.reason !== undefined}
            onClick={doAnnotate}
            title={button.reason}
          >
            {button.label}
          </button>
          <button type="button" className="bp3-button" onClick={onClose}>
            Cancel
          </button>
        </div>
      </div>
    </Overlay>
    </TourScope>
  )
}

const thStyle: React.CSSProperties = { textAlign: 'left', padding: '4px 8px', fontWeight: 600, opacity: 0.8 }
const tdStyle: React.CSSProperties = { padding: '3px 8px', whiteSpace: 'nowrap' }
