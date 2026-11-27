// Runs an alignment in the worker, with the main thread free — and falls back to running it inline
// whenever the worker cannot deliver, so a broken worker degrades to a slow answer rather than no
// answer.
//
// THE WORKER DYING MUST NOT COST THE ANSWER (issue #114). The window used to report "alignment
// worker failed" and stop there. That string is this file's own fallback for a worker `error`
// event with an EMPTY message, and an empty message means the SCRIPT never ran — a load failure,
// not a fault in the aligner (a throw inside it is caught in the worker and reported with its own
// text). Two things follow, and both are done here rather than in the view:
//   1. The same computation runs fine on this thread — it is the identical function — so a dead
//      worker is a performance problem, not an outage. It is re-run inline.
//   2. The event carries almost nothing, so what there IS gets recorded (`recordHandledError`) and
//      travels with the next feedback report. The failure was reported from a machine 300 km away
//      and did not reproduce here on the same build with the same files; guessing at it a second
//      time is worth less than the machine's own account of it.
import type { AlignInput, AlignResult } from './alignReads'
import type { AlignWorkerMessage } from './alignWorker'
import { recordHandledError } from '../io/errorLog'

export interface RunAlignmentOptions {
  minSupport?: number
  /** False for a genuinely linear construct — otherwise every read overrunning the end is offered
   *  an origin re-cut that cannot apply. The document knows this; it used never to be asked. */
  circularReference?: boolean
  onProgress?: (done: number, total: number) => void
  /** Abort the run (the worker is terminated; the promise rejects with 'cancelled'). */
  signal?: AbortSignal
}

export function runAlignment(
  reference: string,
  reads: AlignInput[],
  opts: RunAlignmentOptions = {},
): Promise<AlignResult> {
  // The same work, on this thread. The UI blocks for a few seconds, which is worse than the worker
  // and far better than failing. It cannot be interrupted once started — `alignReads` is
  // synchronous — so an abort that arrived first is honoured before it begins.
  const inline = (): Promise<AlignResult> =>
    import('./alignReads').then(({ alignReads }) => {
      if (opts.signal?.aborted) throw new Error('cancelled')
      return alignReads(reference, reads, {
        minSupport: opts.minSupport,
        circularReference: opts.circularReference,
        onProgress: opts.onProgress,
      })
    })

  let worker: Worker
  try {
    worker = new Worker(new URL('./alignWorker.ts', import.meta.url), { type: 'module' })
  } catch (e) {
    // No worker at all (an unusual host, or a build that inlined it away).
    recordHandledError(`alignment worker could not be created: ${(e as Error)?.message || String(e)}`)
    return inline()
  }

  return new Promise<AlignResult>((resolve, reject) => {
    let started = false
    const done = (fn: () => void) => {
      worker.terminate()
      opts.signal?.removeEventListener('abort', onAbort)
      fn()
    }
    const onAbort = () => done(() => reject(new Error('cancelled')))
    opts.signal?.addEventListener('abort', onAbort)

    worker.onmessage = (e: MessageEvent<AlignWorkerMessage>) => {
      const m = e.data
      started = true
      if (m.type === 'progress') opts.onProgress?.(m.done, m.total)
      else if (m.type === 'result') done(() => resolve(m.result))
      // An `error` MESSAGE is the aligner itself refusing, with its own words — a real answer, and
      // re-running it inline would only produce the same refusal more slowly.
      else done(() => reject(new Error(m.message)))
    }
    // An `error` EVENT is the thread dying. `started` separates the two cases that look identical
    // from the outside and are not: a script that never ran, and one that ran and was killed.
    worker.onerror = (e) => {
      const where = e.filename ? `${e.filename}:${e.lineno}` : undefined
      recordHandledError(
        `alignment worker died ${started ? 'mid-run' : 'before it ran (script never loaded)'}: ` +
          `${e.message || 'no message'} · ${reads.length} reads, reference ${reference.length} bp` +
          `; re-running on the main thread`,
        { where },
      )
      done(() => {
        if (opts.signal?.aborted) reject(new Error('cancelled'))
        else inline().then(resolve, reject)
      })
    }
    // A message that cannot be deserialised is not a dead worker; say so rather than filing it
    // under the same sentence.
    worker.onmessageerror = () => {
      recordHandledError('alignment worker sent a message this window could not read; re-running on the main thread')
      done(() => {
        if (opts.signal?.aborted) reject(new Error('cancelled'))
        else inline().then(resolve, reject)
      })
    }

    worker.postMessage({ reference, reads, minSupport: opts.minSupport, circularReference: opts.circularReference })
  })
}
