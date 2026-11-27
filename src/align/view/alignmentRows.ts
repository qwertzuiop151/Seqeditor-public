// The aligner's result as the rows the ported panel reads. ONE mapping for the alignment window and
// the fixtures page (`/?spike=alignviews`): the page had its own copy, which already lacked the origin
// seam (2026-11-03), the kind of drift two copies always end in.
import type { AlignResult } from '../alignReads'
import type { AlignmentRow } from './types'

export function readRowsOf(result: AlignResult): AlignmentRow[] {
  return result.reads.map((q) => ({
    id: q.id,
    name: q.name,
    fileType: 'ab1',
    features: [],
    alignedSeq: q.alignedSeq,
    baseIndices: q.baseIndices,
    score: q.score,
    identity: q.identity,
    gaps: q.gaps,
    mismatches: q.mismatches,
    isReversed: q.isReversed,
    // The origin seam (#106) was once dropped right here, and an origin-cut read was drawn with the
    // untouched rest of the plasmid as one deletion (newcomer audit 2026-10-10). The per-read
    // agreement SENTENCE is deliberately NOT passed: rejected on sight (#110).
    originSplitAfterBase: q.originSplitAfterBase,
    segments: q.segments,
    alternatives: q.alternatives,
  }))
}
