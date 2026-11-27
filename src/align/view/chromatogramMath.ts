// The arithmetic of the aligned chromatogram, apart from the drawing so that it can be checked
// without a browser (dev/align-verify, src/align/view/reviewDisplayFixes.test.ts).
import type { TraceData } from './types'
import { BASES, COMPLEMENT, type Base } from './base-colors'

/**
 * The four colour curves as drawn: each displayed base's colour follows the trace channel that
 * produced it, i.e. the complement for a reversed read.
 */
export function displayedChannels(trace: Pick<TraceData, 'A' | 'T' | 'G' | 'C'>, isReversed: boolean): Record<Base, number[]> {
  const out = {} as Record<Base, number[]>
  for (const base of BASES) out[base] = trace[isReversed ? COMPLEMENT[base] : base]
  return out
}

/**
 * Screen x per trace sample at the read's two ends, from up to `span` control points of the SAME run
 * next to each end (control points sorted by sample: the first is read base 0, the last the read's
 * last base). The pre-trim end continues the trace before base 0 and the post-trim end after the
 * last base, at the read's local pitch and direction.
 */
export function localEndSlopes(cp: Array<{ s: number; x: number; run: number }>, span = 10): { before: number; after: number } {
  const n = cp.length
  if (n < 2) return { before: 0, after: 0 }
  const slopeOf = (a: { s: number; x: number }, b: { s: number; x: number }) => (b.x - a.x) / ((b.s - a.s) || 1)
  let j = 0
  while (j + 1 < n && j + 1 <= span && cp[j + 1].run === cp[0].run) j++
  let k = n - 1
  while (k - 1 >= 0 && n - 1 - (k - 1) <= span && cp[k - 1].run === cp[n - 1].run) k--
  return {
    before: j > 0 ? slopeOf(cp[0], cp[j]) : slopeOf(cp[0], cp[1]),
    after: k < n - 1 ? slopeOf(cp[k], cp[n - 1]) : slopeOf(cp[n - 2], cp[n - 1]),
  }
}
