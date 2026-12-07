// The window's side of an RNA folding job: starts a worker, reports progress, and cancels by ending the worker, which stops the calculation
// at once and frees the main thread; the next job gets a new worker. There is no fall-back to folding on the main thread: a calculation of
// several seconds there would freeze the program, so a worker that cannot be created is reported as the error of the job.
import type { RnaFoldingAnalysis } from './rnaFoldAnalysis'
import type { RnaFoldJob, RnaFoldWorkerReply } from './rnaFoldJob'

export interface RnaFoldRun {
  /** Resolves with the analysis; rejects with the reason (including 'cancelled' after cancel()). */
  result: Promise<RnaFoldingAnalysis>
  /** Ends the worker now. Safe to call more than once and after the end. */
  cancel(): void
}

export const RNA_FOLD_CANCELLED = 'cancelled'

export function startRnaFold(job: RnaFoldJob, onProgress: (fraction: number) => void): RnaFoldRun {
  let worker: Worker | null = null
  let settle: { resolve: (r: RnaFoldingAnalysis) => void; reject: (e: Error) => void } | null = null
  const result = new Promise<RnaFoldingAnalysis>((resolve, reject) => {
    settle = { resolve, reject }
  })
  const end = () => {
    worker?.terminate()
    worker = null
  }
  try {
    worker = new Worker(new URL('./rnaFoldWorker.ts', import.meta.url), { type: 'module' })
  } catch (e) {
    queueMicrotask(() => settle?.reject(new Error(`The calculation could not be started: ${(e as Error)?.message || String(e)}`)))
    return { result, cancel: () => undefined }
  }
  worker.onmessage = (e: MessageEvent<RnaFoldWorkerReply>) => {
    const d = e.data
    if ('progress' in d) onProgress(d.progress)
    else if ('result' in d) {
      end()
      settle?.resolve(d.result)
    } else {
      end()
      settle?.reject(new Error(d.error))
    }
  }
  worker.onerror = (e) => {
    end()
    settle?.reject(new Error(`The calculation stopped unexpectedly: ${e.message || 'no message'}`))
  }
  worker.onmessageerror = () => {
    end()
    settle?.reject(new Error('The calculation sent a result the window could not read.'))
  }
  worker.postMessage(job)
  return {
    result,
    cancel: () => {
      if (!worker) return
      end()
      settle?.reject(new Error(RNA_FOLD_CANCELLED))
    },
  }
}
