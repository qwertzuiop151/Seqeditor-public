// How the reads are read AGAINST THE REFERENCE — the one place that decides it.
//
// There is no consensus sequence in this panel (issue #104, 2026-08-18): the alignment is started
// FROM a sequence window, so the construct IS the reference and every read is measured against it.
// Two questions follow from that, and both are answered here so the panel and the headless
// instrument (dev/align-verify/reference-disagreement-count.mjs) cannot answer them differently:
// how deep is the sequencing at a column, and where do the reads contradict the construct.
import { readExtent } from './alignment-utils'
import { isNoCall } from '../noCall'

/**
 * Aligned columns a read genuinely reaches: its first base to its last. Outside them a read is
 * ABSENT, not silent; a row with no bases covers nothing ([0, -1]). The span used to start only
 * after 5 bases in a row, so a deletion within 4 bases of a read end was never counted here
 * (review 2026-11-03).
 */
export function readSpans(readSeqs: string[]): Array<[number, number]> {
  return readSeqs.map(readExtent)
}

/**
 * The columns between the two pieces of a read cut at the origin (issue #106). A read does NOT
 * cover its own seam: those bases were never sequenced, they merely lie between the two ends of the
 * axis. Without this the seam of a single split read would be counted as thousands of positions
 * where "every covering read disagrees with the construct", and the coverage bar would report depth
 * across the whole plasmid.
 */
export type Seam = [number, number] | null
const covers = (col: number, span: [number, number], seam: Seam) =>
  col >= span[0] && col <= span[1] && !(seam && col >= seam[0] && col < seam[1])

/**
 * How many READS have a base in each column. The reference is not a read and must not be passed in:
 * counting it made every column look one deep, so 2426 columns of pDC070 that no read reaches were
 * painted as the red "only one read here" warning, and the 62 columns really read once were painted
 * as two (measured 2026-08-18).
 */
export function coverageByColumn(readSeqs: string[], columns: number, seams: Seam[] = []): number[] {
  const out = new Array<number>(columns).fill(0)
  readSeqs.forEach((seq, i) => {
    const seam = seams[i] ?? null
    for (let col = 0; col < columns; col++) {
      if (seam && col >= seam[0] && col < seam[1]) continue
      if (seq[col] !== '-') out[col]++
    }
  })
  return out
}

/**
 * Positions where EVERY read covering the position differs from the construct.
 *
 * Counting positions where ANY read differs measures the sequencing error rate instead of the
 * clone: on the eight KFI reads against pDC070 that rule gives 411 and this one gives 11
 * (dev/align-verify/reference-disagreement-count.mjs, 2026-08-18, with the options the app passes).
 * A column the reference has no base in (an insertion carried by the reads) counts too — the reads
 * carrying bases the construct does not have is exactly the kind of difference this number is read
 * for, and skipping those columns made the tooltip say more than the code checked.
 */
export function countUnanimousDifferences(reference: string, readSeqs: string[], seams: Seam[] = []): number {
  const spans = readSpans(readSeqs)
  let count = 0
  for (let col = 0; col < reference.length; col++) {
    const rc = reference[col]
    let covering = 0, differing = 0
    for (let i = 0; i < readSeqs.length; i++) {
      if (!covers(col, spans[i], seams[i] ?? null)) continue
      if (isNoCall(readSeqs[i][col])) continue // an N says nothing about this position (isNoCall)
      covering++
      if (readSeqs[i][col] !== rc) differing++
    }
    if (covering > 0 && differing === covering) count++
  }
  return count
}
