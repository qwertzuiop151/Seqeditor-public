// What the Overview strip marks: every column where a read differs from the construct, by kind.
// Pure, so the rule can be tested without mounting the strip.
import { readExtent } from './alignment-utils'
import { isNoCall } from '../noCall'

export type OverviewMarkKind = 'substitution' | 'deletion' | 'insertion'
export interface OverviewMarkDetail { name: string; ref: string; alt: string; kind: OverviewMarkKind }
export interface OverviewMember {
  name: string
  alignedSeq: string
  /** Columns between the two pieces of a read cut at the origin: never read, so never a deletion. */
  seam?: [number, number] | null
  /** Structural stretches of the read, as column ranges (inclusive). */
  bands?: Array<{ from: number; to: number; kind: string; refFrom: number; refTo: number; strand: 1 | -1 }>
}

export function overviewMarks(reference: string, members: OverviewMember[]) {
  const mis: number[] = []
  const gps: number[] = []
  const ins: number[] = []
  const details = new Map<number, OverviewMarkDetail[]>()
  const add = (i: number, d: OverviewMarkDetail) => {
    const arr = details.get(i) ?? []
    arr.push(d)
    details.set(i, arr)
  }
  for (const q of members) {
    // A read spans its first base to its last; outside it the read is absent, not silent.
    const [first, last] = readExtent(q.alignedSeq)
    const seam = q.seam ?? null
    for (let i = first; i <= last; i++) {
      if (seam && i >= seam[0] && i < seam[1]) continue
      const qc = q.alignedSeq[i], rc = reference[i]
      if (qc === '-' && rc === '-') continue
      if (qc === '-') {
        gps.push(i)
        add(i, { name: q.name, ref: rc, alt: '-', kind: 'deletion' })
      } else if (rc === '-') {
        ins.push(i)
        add(i, { name: q.name, ref: '-', alt: qc, kind: 'insertion' })
      } else if (qc !== rc && !isNoCall(qc) && !isNoCall(rc)) {
        // an N is no evidence of a substitution, as in the aligner's statistics (isNoCall)
        mis.push(i)
        add(i, { name: q.name, ref: rc, alt: qc, kind: 'substitution' })
      }
    }
  }
  return { mismatches: [...new Set(mis)], gaps: [...new Set(gps)], insertions: [...new Set(ins)], variantDetails: details }
}
