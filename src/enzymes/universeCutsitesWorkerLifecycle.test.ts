// Two ends of the background cut-site scan's life (whole-app review packet 3):
// - enzymes-data-and-logic-05: a scan that is still running when its construct's window closes must not put the construct's universe entry
//   (tens of MB for a genome) back into the cache that the close has just cleared.
// - enzymes-data-and-logic-08: once the worker has failed, readers take the synchronous scan instead of building a new worker on every
//   render and waiting for ever.
// Real universeCutsites + cutsiteCacheBridge; only the Worker is a stand-in whose replies and failures the test delivers.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getCutsitesFromSequence } from '@teselagen/sequence-utils'
import { installLocalStorageMock } from './localStorageMock'

installLocalStorageMock()
type Msg = { id: number; sequence: string; circular: boolean; enzymes: unknown[] }
let workers: FakeWorker[] = []
class FakeWorker {
  posted: Msg[] = []
  onmessage: ((e: { data: unknown }) => void) | null = null
  onerror: (() => void) | null = null
  constructor() {
    workers.push(this)
  }
  postMessage(m: Msg) {
    this.posted.push(m)
  }
  terminate() {}
}
const g = globalThis as unknown as { Worker: unknown; window: unknown }
g.Worker = FakeWorker
g.window = new EventTarget()

const reply = (w: FakeWorker, m: Msg) => w.onmessage?.({ data: { id: m.id, result: getCutsitesFromSequence(m.sequence, m.circular, m.enzymes as never) } })
const mkSeq = (k: number) => Array.from({ length: 800 }, (_, i) => 'ACGT'[(i * (k + 3) + (i >> 2) + k) % 4]).join('')

beforeEach(() => {
  vi.resetModules()
  workers = []
})
const load = async () => ({ bridge: await import('../seqview/cutsiteCacheBridge'), uc: await import('./universeCutsites') })

describe('a scan whose construct was closed before it finished', () => {
  it('does not refill the cache when its reply arrives', async () => {
    const { bridge, uc } = await load()
    const b = mkSeq(2)
    uc.warmUniverseCutsites(b, true)
    const msg = workers[0].posted.shift()!
    // what the Workspace does when the window closes
    bridge.forgetCutsitesOf(b)
    uc.forgetUniverseScanOf(b)
    reply(workers[0], msg)
    expect(uc.universeCutsitesIfReady(b, true)).toBeNull()
  })

  it('is still stored when a window asked for the construct again after the close', async () => {
    const { bridge, uc } = await load()
    const b = mkSeq(3)
    uc.warmUniverseCutsites(b, true)
    const msg = workers[0].posted.shift()!
    bridge.forgetCutsitesOf(b)
    uc.forgetUniverseScanOf(b)
    expect(uc.warmUniverseCutsites(b, true)).toBe(false) // a Digest window on the plasmid: the running scan serves it, no second one
    expect(workers[0].posted).toHaveLength(0)
    reply(workers[0], msg)
    expect(uc.universeCutsitesIfReady(b, true)).not.toBeNull()
  })
})

describe('a worker that fails', () => {
  it('leaves the readers on the synchronous scan instead of respawning', async () => {
    const { uc } = await load()
    const seq = mkSeq(4)
    expect(uc.warmUniverseCutsites(seq, false)).toBe(false)
    workers[0].onerror?.()
    for (let i = 0; i < 20; i++) uc.warmUniverseCutsites(seq, false)
    expect(workers).toHaveLength(1)
    expect(uc.workerUnavailable()).toBe(true)
    // the synchronous path still answers
    expect(Object.keys(uc.cutsitesForEnzymes(seq, false, uc.universeDefs())).length).toBeGreaterThan(0)
  })
})
