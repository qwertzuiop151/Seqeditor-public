// Which bases the Annotate primers dialog works on: the selection of the window, or the whole sequence.
//
// A selection scopes the annotation (issue #89). Until 2.16.76 the dialog said so in one dim line under
// its title and offered no way out, so a selection made by accident (one base) left an empty list and a
// grey button with the reason in a tooltip (17.11.2026: annotating was not possible, and only later
// did it turn out that one nucleotide had been selected by accident). With a
// selection the dialog now shows the two ranges as a choice; the selection stays the one it opens on.
import { rangeLength } from '../util/rangeGeometry'
import { formatBp, formatNumber } from '../util/formatNumber'

export type ScopeRange = { start: number; end: number }

/** The range the matcher is narrowed to: the selection, unless there is none or the whole sequence was chosen. */
export function scopeOf(selection: ScopeRange | null, wholeSequence: boolean): ScopeRange | null {
  return selection && !wholeSequence ? selection : null
}

/** "Selection 1,234-1,260 (27 bp)"; a selection across the origin of a circular sequence says so. */
export function selectionScopeLabel(selection: ScopeRange, seqLen: number): string {
  const size = formatBp(rangeLength(selection.start, selection.end, seqLen))
  const across = selection.start > selection.end ? ', across the origin' : ''
  return `Selection ${formatNumber(selection.start + 1)}-${formatNumber(selection.end + 1)} (${size}${across})`
}

/** "Whole sequence (8,729 bp)". */
export function wholeSequenceLabel(seqLen: number): string {
  return `Whole sequence (${formatBp(seqLen)})`
}
