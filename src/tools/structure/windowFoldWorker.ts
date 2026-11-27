// issue #217 — the window folding of the Local structure window, off the main thread: a genome takes tens of seconds. One job per
// worker; the window ends the worker when the sequence or a setting changes, which is how a running fold is stopped.
import { windowMfe, type FoldMolecule } from './windowFold'

export interface WindowFoldJob {
  sequence: string
  window: number
  molecule: FoldMolecule
  circular: boolean
}

export type WindowFoldWorkerReply =
  | { progress: number }
  | { window: number; energies: Float64Array }
  | { error: string }

self.onmessage = (e: MessageEvent<WindowFoldJob>) => {
  try {
    const { sequence, window, molecule, circular } = e.data
    let last = 0
    const r = windowMfe(sequence, window, {
      molecule,
      circular,
      onProgress: (done, total) => {
        const now = Date.now()
        if (now - last < 200) return
        last = now
        self.postMessage({ progress: done / total } satisfies WindowFoldWorkerReply)
      },
    })
    self.postMessage({ window: r.window, energies: r.energies } satisfies WindowFoldWorkerReply, { transfer: [r.energies.buffer] })
  } catch (err) {
    self.postMessage({ error: (err as Error)?.message || String(err) } satisfies WindowFoldWorkerReply)
  }
}
