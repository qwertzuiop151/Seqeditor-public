// issue #217 — the window energies of one job, computed in a worker (windowFoldWorker.ts). Null while it runs, with the share done in
// `progress`. A new job (new sequence, window or molecule) ends the running worker. A worker that cannot be created or dies is
// recorded (io/errorLog) and the fold runs on the main thread instead: slow is better than no answer.
import { useEffect, useState } from 'react'
import { recordHandledError } from '../../io/errorLog'
import { windowMfe } from './windowFold'
import type { WindowFoldJob, WindowFoldWorkerReply } from './windowFoldWorker'

export interface WindowFoldState {
  /** The job the result belongs to. */
  job: WindowFoldJob
  window: number
  energies: Float64Array
}

export function useWindowFold(job: WindowFoldJob | null): { result: WindowFoldState | null; progress: number } {
  const [result, setResult] = useState<WindowFoldState | null>(null)
  const [progress, setProgress] = useState(0)
  useEffect(() => {
    if (!job) return
    setProgress(0)
    let ended = false
    let worker: Worker | null = null
    const finish = (window: number, energies: Float64Array) => {
      if (ended) return
      ended = true
      worker?.terminate()
      setResult({ job, window, energies })
    }
    const onMainThread = (why: string) => {
      if (ended) return
      recordHandledError(`local structure worker ${why}; folding on the main thread`)
      const r = windowMfe(job.sequence, job.window, { molecule: job.molecule, circular: job.circular })
      finish(r.window, r.energies)
    }
    try {
      worker = new Worker(new URL('./windowFoldWorker.ts', import.meta.url), { type: 'module' })
    } catch (e) {
      const timer = setTimeout(() => onMainThread(`could not be created: ${(e as Error)?.message || String(e)}`), 0)
      return () => {
        ended = true
        clearTimeout(timer)
      }
    }
    worker.onmessage = (e: MessageEvent<WindowFoldWorkerReply>) => {
      const d = e.data
      if ('progress' in d) setProgress(d.progress)
      else if ('energies' in d) finish(d.window, d.energies)
      else onMainThread(`refused the fold: ${d.error}`)
    }
    worker.onerror = (e) => onMainThread(`died: ${e.message || 'no message'}`)
    worker.onmessageerror = () => onMainThread('sent a message this window could not read')
    worker.postMessage(job)
    return () => {
      ended = true
      worker?.terminate()
    }
  }, [job])
  return { result: result && result.job === job ? result : null, progress }
}
