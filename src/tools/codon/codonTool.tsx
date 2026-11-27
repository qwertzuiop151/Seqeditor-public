// The Codon-optimizer as a ToolDef. Runs on the focused sequence's SELECTION (a CDS) — or the whole
// sequence if nothing is selected AND it is short enough to plausibly BE a CDS (see
// MAX_OPTIMIZE_BASES: handing a whole plasmid to the optimizer froze the UI for 34 s and treated
// the plasmid as one reading frame). The result window is interactive (pick context/strategy) and lets
// the user review then apply (open as new / replace selection). Registered in ../registry.ts.
import type { ToolDef, ToolContext, ToolResult } from '../toolTypes'
import CodonView, { type CodonPayload } from './CodonView'
import { codingReadOfSelection } from './codingWindow'
import { getSeqData } from '../../ove/selectors'
import { formatNumber } from '../../util/formatNumber'
import { selectedBases } from '../../util/rangeGeometry'

/**
 * The most the optimizer will take in one go. Calibrated by measurement, not guessed —
 * `optimizeSequence` is ~O(n³) and runs synchronously, so the cap IS the worst-case freeze:
 *
 *   bp     typical CDS    tandem-repeat (worst case)
 *   2000      151 ms          1 715 ms
 *   2500      582 ms          2 187 ms
 *   3000    1 002 ms          2 713 ms
 *   4000    1 184 ms          3 511 ms
 *   9000        —            33 827 ms   ← what the unguarded whole-plasmid path used to do
 *
 * 3 000 keeps a normal CDS around a second and the pathological case under three, and it is the
 * same threshold the enzymes dialog uses to stop drawing bases — one number for "this is more than
 * a region". Raising it means accepting a longer freeze; the real fix is scoring only the window a
 * codon swap can affect (see §16.1 of the review), after which this can go up or away.
 */
export const MAX_OPTIMIZE_BASES = 3000

export const codonTool: ToolDef = {
  id: 'codon-optimize',
  label: 'Codon optimization',
  resultKind: 'codon',
  needs: { target: 'a selected coding region', gate: 'selection' },
  appliesTo: (docKind) => docKind === 'sequence',
  keywords: ['codon optimization', 'CAI', 'synonymous', 'expression', 'avoid sites', 'protein'],
  run: async (ctx: ToolContext): Promise<ToolResult | null> => {
    const sel = ctx.selection
    // `selectedBases` and NOT `slice(start, end + 1)` (fixed 2026-07-26): clicking a
    // feature that crosses base 1 of a circular plasmid — an `ori` typically does — yields a valid
    // selection with start > end, for which the plain slice returns ''. The tool then counted zero
    // bases and refused a region the user had plainly selected, but only when it was selected by
    // CLICKING rather than by dragging. The origin of a selection must never change the outcome.
    const cds = (sel ? selectedBases(ctx.sequence, sel) : ctx.sequence).toUpperCase()
    // Say what is actually checked: this is a "there are barely any bases here"
    // guard, not a test for a reading frame — claiming it wanted a CDS sent the last diagnosis of
    // the bug above in entirely the wrong direction.
    const bases = cds.replace(/[^ACGT]/g, '').length
    if (bases < 3) {
      window.toastr?.warning(
        sel
          ? `The selection contains ${formatNumber(bases)} unambiguous base(s); at least 3 are required.`
          : 'The construct contains fewer than 3 unambiguous bases.',
        'Codon optimization',
      )
      return null
    }
    // SIZE GUARD (2026-07-25 review §16.1). Two separate problems this closes:
    //
    //  1. COST. optimizeSequence is ~O(n³) — measured on the pure function: 1.2 kb 94 ms,
    //     2.4 kb 801 ms, 4.8 kb 5.7 s, 9 kb 33.8 s — and CodonView runs it SYNCHRONOUSLY in a
    //     useMemo, so a whole plasmid froze the window for half a minute, and every keystroke in
    //     the seed field re-ran it.
    //  2. MEANING. With nothing selected this fed the ENTIRE construct. A plasmid is not a CDS:
    //     the optimizer would translate it in frame 0 and report CAI/GC as if that meant something.
    //
    // So: a selection is REQUIRED above the size where "the whole thing is my CDS" stops being
    // plausible, and the length is capped. Both messages say what to do, and nothing is silently
    // truncated (the tool refuses rather than optimising a prefix).
    if (bases > MAX_OPTIMIZE_BASES) {
      // The advice differs by what the user actually did: with no selection the problem is usually
      // that a whole plasmid was handed over (not a CDS at all); with a selection it is genuinely
      // too long. Either way the tool REFUSES rather than optimising a prefix — a truncated answer
      // presented as a whole one would be worse than no answer.
      // A selection spanning the WHOLE construct (Ctrl+A) is the "whole plasmid" case, not a long CDS:
      // "Optimize the CDS in parts" sent the student off to split a plasmid into pieces (newcomer
      // audit 2026-10-10). It gets the advice that names the actual fix.
      const wholeConstruct = !sel || cds.length >= ctx.sequence.length
      window.toastr?.warning(
        !wholeConstruct
          ? `The selection (${formatNumber(bases)} bp) exceeds the maximum of ${formatNumber(MAX_OPTIMIZE_BASES)} bp.`
          : `${sel ? 'The whole construct is selected' : 'No region is selected'} (${formatNumber(bases)} bp). Select the coding region.`,
        !wholeConstruct ? 'Selection too long' : 'Select a region first',
      )
      return null
    }
    // THE READING FRAME COMES FROM THE CDS ANNOTATION the selection lies in (its strand, codon_start and exons), not from the selection (review finding cs2-02): a gene on the minus
    // strand, or a selection that begins one base inside the CDS, was read as plus strand, frame 0, and "Replace selection" then rewrote the real protein. Only the whole codons of
    // the CDS that the selection covers are optimized. Without a CDS annotation the selection is the reading frame, as before.
    const sd = getSeqData(ctx.editorName) as { features?: Record<string, unknown> } | undefined
    const read = sel ? codingReadOfSelection(ctx.sequence, sel, sd?.features) : null
    if (read && read.inputSequence.length < 3) {
      window.toastr?.warning(`The selection covers no whole codon of the CDS ${read.coding.frame.featureName}.`, 'Codon optimization')
      return null
    }
    const payload: CodonPayload = {
      inputSequence: read ? read.inputSequence : cds,
      docTitle: ctx.docTitle,
      editorName: ctx.editorName,
      selection: sel,
      seqLen: ctx.sequence.length,
      ...(read ? { coding: read.coding } : {}),
    }
    return { title: `Codon: ${ctx.docTitle}`, payload }
  },
  renderResult: (payload, api) => <CodonView payload={payload as CodonPayload} api={api} />,
}
