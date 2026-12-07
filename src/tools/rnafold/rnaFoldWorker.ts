// The RNA folding calculation off the main thread. One job per worker: the window ends the worker to cancel (Worker.terminate() stops even a
// calculation in the middle of a matrix fill at once and frees the main thread) and starts a new worker for the next job (rnaFoldClient.ts).
import { runRnaFoldJob, type RnaFoldJob, type RnaFoldWorkerReply } from './rnaFoldJob'

self.onmessage = (e: MessageEvent<RnaFoldJob>) =>
  runRnaFoldJob(e.data, (reply: RnaFoldWorkerReply, transfer?: ArrayBuffer[]) => self.postMessage(reply, { transfer }))
