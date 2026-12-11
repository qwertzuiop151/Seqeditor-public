// BL-12 — the ONE bottom status strip. Consolidates everything the app shows at
// the bottom now that OVE's native status bar is hidden (index.css): the total
// sequence length, the caret / selection POSITION, and — when a range is
// selected — its length + A+T/G+C composition (primer-design GC content).
//
// Reads selectionLayer + caretPosition + sequence from OVE's slice and reuses the
// origin-wrap slicing from rangeGeometry.selectedBases.
import type { ReactNode } from 'react'
import { selectedBases, selectionExtent } from '../util/rangeGeometry'
import { countAtGc } from './atgcContent'
import { primerTm } from './primerTm'
import { useEditorName } from '../editor/editorNameContext'
import { useOveSelector } from '../ove/useOveSelector'
import type { RootState } from '../ove/selectors'

/** Shortest selection that gets a melting temperature in the status bar. */
export const TM_MIN_BASES = 10

/** What the status bar says with nothing selected (UI prototype D3): the way to a selection, and where its actions are. */
export const NO_SELECTION_HINT = 'No selection: select a region or click a feature; right-click for actions'

export default function SelectionStatusBar() {
  const editorName = useEditorName()
  const sequence = useOveSelector((r: RootState) => r.VectorEditor?.[editorName]?.sequenceData?.sequence ?? '')
  const selStart = useOveSelector((r: RootState) => r.VectorEditor?.[editorName]?.selectionLayer?.start ?? -1)
  const selEnd = useOveSelector((r: RootState) => r.VectorEditor?.[editorName]?.selectionLayer?.end ?? -1)
  const caret = useOveSelector((r: RootState) => r.VectorEditor?.[editorName]?.caretPosition ?? -1)
  if (!sequence) return null

  const total = sequence.length
  const sel = { start: selStart, end: selEnd }
  const bases = selectedBases(sequence, sel)
  const hasSelection = bases.length > 0
  const extent = selectionExtent(sel.start, sel.end, total)

  // Left cluster: selection composition (if a range) or caret position (if a click).
  let left: ReactNode
  if (hasSelection) {
    const { at, gc, gcPercent } = countAtGc(bases)
    // issue #62: for a primer-length selection also show the nearest-neighbor melting temperature (Tm).
    // Skipped for very long selections where an oligo Tm is not meaningful.
    // From 10 nt (09.10.2026): below that a selection is a motif, not something that anneals —
    // a 6 bp EcoRI site read "Tm -17.4°C" on every site search. 10 is also the floor the PCR check's
    // 3' match uses, for the same reason (module catalog, "Melting temperature").
    const tm = bases.length >= TM_MIN_BASES && bases.length <= 60 ? primerTm(bases) : null
    // Length + 1-based inclusive range together, e.g. "39 bp (300-338)".
    left = (
      <>
        <span className="sv-status__pos">
          {extent!.length} bp ({extent!.bounds})
        </span>
        <span className="sv-status__sep">·</span>
        <span className="sv-status__at">A+T {at}</span>
        <span className="sv-status__gc">G+C {gc}</span>
        {gcPercent != null && <span className="sv-status__pct">GC {gcPercent.toFixed(1)}%</span>}
        {tm != null && (
          <span className="sv-status__tm" title="Tm, nearest-neighbor (SantaLucia 1998); 50 mM Na⁺, 0.25 µM oligo">
            Tm {tm.toFixed(1)}°C
          </span>
        )}
      </>
    )
  } else if (caret >= 0) {
    // OVE caret is a 0-based gap: caretPosition N sits between 1-based bases N and N+1.
    left = <span className="sv-status__pos">Caret between {caret} and {caret + 1}</span>
  } else {
    // UI prototype D3 (28.11.2026): the actions on a selection (Enzymes cutting here, BLAST, primers, reverse complement, edit) live
    // only in the right-click menu, and nothing said so. The empty state names the two ways in.
    left = <span className="sv-status__muted">{NO_SELECTION_HINT}</span>
  }

  // issue #211: no Circular / Linear switch here. A construct opens circular (io/openTopology.ts, issues #199/#200)
  // and is made linear in Properties, whose own command asks first and truncates what crosses the origin.
  return (
    <div className="sv-status">
      {left}
      <span className="sv-status__total">{total} bp</span>
    </div>
  )
}
