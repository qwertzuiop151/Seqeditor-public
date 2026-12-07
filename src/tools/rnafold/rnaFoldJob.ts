// One RNA folding job: the message the window sends to the worker, the replies it gets back, and the function that runs a job and reports
// through a callback (separate from the worker shell rnaFoldWorker.ts so that tests and the timing probe can call it).
import { analyzeRnaFolding, type RnaFoldingAnalysis, type RnaFoldingOptions } from './rnaFoldAnalysis'
import { foldLengthVerdict } from './foldLimits'

export interface RnaFoldJob {
  sequence: string
  options: RnaFoldingOptions
}

export type RnaFoldWorkerReply =
  | { progress: number }
  | { result: RnaFoldingAnalysis }
  | { error: string }

/** Runs one job and reports through `post`. A job above the length limit is refused before any calculation starts. */
export function runRnaFoldJob(job: RnaFoldJob, post: (reply: RnaFoldWorkerReply, transfer?: ArrayBuffer[]) => void): void {
  try {
    const verdict = foldLengthVerdict(job.sequence.length)
    if (!verdict.allowed) {
      post({ error: verdict.reason as string })
      return
    }
    let last = 0
    const result = analyzeRnaFolding(job.sequence, job.options, (fraction) => {
      const now = Date.now()
      if (now - last < 200) return
      last = now
      post({ progress: fraction })
    })
    post({ result }, transferablesOf(result))
  } catch (err) {
    post({ error: (err as Error)?.message || String(err) })
  }
}

function transferablesOf(r: RnaFoldingAnalysis): ArrayBuffer[] {
  const arrays: ArrayBufferView[] = [
    r.pairs.i, r.pairs.j, r.pairs.p, r.unpaired, r.entropy, r.mountainEnsemble,
    r.mfe.partner, r.mfe.stateProbability, r.mfe.mountain,
    r.centroid.partner, r.centroid.stateProbability, r.centroid.mountain,
    r.mea.partner, r.mea.stateProbability, r.mea.mountain,
  ]
  return arrays.map((a) => a.buffer as ArrayBuffer)
}
