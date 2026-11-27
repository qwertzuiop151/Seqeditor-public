// The aligner, off the main thread.
//
// This is the app's FIRST web worker, and it exists because the usual answer here is not available.
// Every other expensive computation in SeqEditor is guarded by REFUSING it past a size
// (MAX_OPTIMIZE_BASES = 3000, after a whole plasmid froze the codon optimizer for 34 s). An
// alignment cannot be refused — it IS the feature. Measured cost of the real case: 0.18 s per
// alignment at 4476 bp x 1230 bp, and each read is aligned twice (both orientations), so eight
// reads are ~2.9 s of solid main-thread work; a 20 kb reference is ~13.8 s.
//
// Progress is posted per read rather than at the end, because a bar that only appears when the work
// is done is not a progress bar.
import { alignReads, type AlignInput, type AlignResult } from './alignReads'

export interface AlignWorkerRequest {
  reference: string
  reads: AlignInput[]
  minSupport?: number
  circularReference?: boolean
}

export type AlignWorkerMessage =
  | { type: 'progress'; done: number; total: number }
  | { type: 'result'; result: AlignResult }
  | { type: 'error'; message: string }

self.onmessage = (e: MessageEvent<AlignWorkerRequest>) => {
  const post = (m: AlignWorkerMessage) => self.postMessage(m)
  try {
    const result = alignReads(e.data.reference, e.data.reads, {
      minSupport: e.data.minSupport,
      circularReference: e.data.circularReference,
      onProgress: (done, total) => post({ type: 'progress', done, total }),
    })
    post({ type: 'result', result })
  } catch (err) {
    post({ type: 'error', message: err instanceof Error ? err.message : String(err) })
  }
}
