// Which button of the Align reads window is the ONE next required step, and therefore blue (decided 28.11.2026: only the
// next required step is blue, and the blue moves with the state). UI prototype F6/N5/R61.
//   no reads listed                     -> 'add'    (Add reads…)
//   reads chosen, not yet aligned       -> 'align'  (Align N reads)
//   result shown but no longer current  -> 'align'  (the selection of reads changed)
//   result shown and current            -> 'export' (Export FASTA, in the alignment panel's header)
//   reading files, aligning, none chosen -> null    (nothing to press; Stop is not a step of the path)
export type AlignStep = 'add' | 'align' | 'export' | null

export function alignNextStep(s: { readCount: number; chosenCount: number; phase: 'idle' | 'aligning' | 'done' | 'failed'; stale: boolean; busy: boolean }): AlignStep {
  if (s.busy || s.phase === 'aligning') return null
  if (s.readCount === 0) return 'add'
  if (s.chosenCount === 0) return null
  if (s.phase === 'done' && !s.stale) return 'export'
  return 'align'
}

/** Why "Align" cannot be pressed, said on the button (a grey button has nowhere else to say it). */
export function alignUnavailableReason(s: { readCount: number; chosenCount: number; busy: boolean }): string | null {
  if (s.busy) return 'Reading files'
  if (s.readCount === 0) return 'Add at least one read'
  if (s.chosenCount === 0) return 'Select at least one read'
  return null
}
