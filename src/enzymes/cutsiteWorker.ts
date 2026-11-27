// Cut sites of the whole enzyme universe, off the main thread (issue #150).
//
// On a 364 kb genome one scan of all 353 enzymes is ~1.2 s, and three windows (enzyme panel, manual
// digest, optimal digest) each ran it on the main thread when they opened. The scan now runs here,
// once per construct, right after the construct opens; the result is handed to the shared cut-site
// cache (`seqview/cutsiteCacheBridge.ts`), from which every window reads and which edits keep current
// through the local pass. Same function as everywhere else, so the result is the same.
import { getCutsitesFromSequence } from '@teselagen/sequence-utils'
import type { CutsitesByName, EnzymeDef } from '../seqview/cutsiteTypes'

export interface CutsiteWorkerRequest {
  id: number
  sequence: string
  circular: boolean
  enzymes: EnzymeDef[]
}

export type CutsiteWorkerReply = { id: number; result: CutsitesByName } | { id: number; error: string }

self.onmessage = (e: MessageEvent<CutsiteWorkerRequest>) => {
  const { id, sequence, circular, enzymes } = e.data
  try {
    const result = getCutsitesFromSequence(sequence, circular, enzymes as never) as unknown as CutsitesByName
    self.postMessage({ id, result } satisfies CutsiteWorkerReply)
  } catch (err) {
    self.postMessage({ id, error: (err as Error)?.message || String(err) } satisfies CutsiteWorkerReply)
  }
}
