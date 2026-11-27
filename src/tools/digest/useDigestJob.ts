// Runs one search of the Digest window and gives its result, or null while a large search is still running.
//
// A SMALL search runs at once on the main thread while rendering, exactly as every search did before
// 22.11.2026: no delay, no state. A LARGE one (digestJob.digestJobIsLarge, in practice more than three
// enzymes per digest) runs in a worker of its own, so the window and every other window stay usable
// while it computes; the caller shows its "still reading" state for null. Changing a setting ends the
// running worker and starts the next search: that is the only way a search is stopped.
//
// A worker that cannot be created, dies or sends something unreadable is recorded (io/errorLog) and
// the search runs on the main thread instead: slow is better than no answer.
import { useEffect, useMemo, useState } from 'react'
import { recordHandledError } from '../../io/errorLog'
import { digestJobIsLarge, runDigestJobNow, type DigestJob, type DigestJobResult } from './digestJob'
import type { DigestWorkerReply } from './digestWorker'

/** Start `job` in a worker; `onDone` is called once unless the returned function was called first. */
export function runDigestJobInWorker(job: DigestJob, onDone: (result: DigestJobResult) => void): () => void {
  let ended = false
  let worker: Worker | null = null
  const finish = (result: DigestJobResult) => {
    if (ended) return
    ended = true
    worker?.terminate()
    onDone(result)
  }
  const onMainThread = (why: string) => {
    if (ended) return
    recordHandledError(`digest worker ${why}; running the search on the main thread`)
    finish(runDigestJobNow(job))
  }
  try {
    worker = new Worker(new URL('./digestWorker.ts', import.meta.url), { type: 'module' })
  } catch (e) {
    // Deferred, so that the caller has its cancel function before the result arrives.
    const timer = setTimeout(() => onMainThread(`could not be created: ${(e as Error)?.message || String(e)}`), 0)
    return () => {
      ended = true
      clearTimeout(timer)
    }
  }
  worker.onmessage = (e: MessageEvent<DigestWorkerReply>) => {
    if ('result' in e.data) finish(e.data.result)
    else onMainThread(`refused the search: ${e.data.error}`)
  }
  worker.onerror = (e) => onMainThread(`died: ${e.message || 'no message'}`)
  worker.onmessageerror = () => onMainThread('sent a message this window could not read')
  worker.postMessage(job)
  return () => {
    ended = true
    worker?.terminate()
  }
}

/**
 * The result of `job` (null for no job, and while a large one is running). `job` must keep its
 * identity while its inputs are the same (build it with useMemo): a new object is a new search.
 */
export function useDigestJob<R extends DigestJobResult>(job: DigestJob | null): R | null {
  const large = useMemo(() => (job ? digestJobIsLarge(job) : false), [job])
  const small = useMemo(() => (job && !large ? (runDigestJobNow(job) as R) : null), [job, large])
  const [done, setDone] = useState<{ job: DigestJob; result: R } | null>(null)
  useEffect(() => {
    if (!job || !large) return
    return runDigestJobInWorker(job, (result) => setDone({ job, result: result as R }))
  }, [job, large])
  if (!job) return null
  if (!large) return small
  return done && done.job === job ? done.result : null
}
