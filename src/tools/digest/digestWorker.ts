// A large search of the Digest window, off the main thread (digestJob.ts says what a search is and when it is large).
// One job per worker: the window ends the worker when the settings change, which is how a search that takes long is stopped.
import { runDigestJobNow, type DigestJob, type DigestJobResult } from './digestJob'

export type DigestWorkerReply = { result: DigestJobResult } | { error: string }

self.onmessage = (e: MessageEvent<DigestJob>) => {
  try {
    self.postMessage({ result: runDigestJobNow(e.data) } satisfies DigestWorkerReply)
  } catch (err) {
    self.postMessage({ error: (err as Error)?.message || String(err) } satisfies DigestWorkerReply)
  }
}
