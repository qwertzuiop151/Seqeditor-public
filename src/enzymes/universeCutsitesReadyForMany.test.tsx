// A window that waits for the cut sites of several constructs becomes ready after ONE scan per construct, for any number of them
// (whole-app review 22.11.2026, findings digest-01, digest-02, enzymes-data-and-logic-07).
//
// The real hook `useUniverseCutsitesReadyFor` is mounted with react-dom on a DOM stand-in (workspace/headlessDomForComponentTests.ts, which
// has to be imported first), over the real cut-site cache. The
// web worker is replaced by one that runs the same scan and delivers its replies when the test says so, one at a time and in the order
// asked; what is counted is the number of scans, not time. Before the fix 13 plasmids were still not ready after 200 scans, and neither
// were two plasmids that differ by one base near the origin.
import { mount, settled } from '../workspace/headlessDomForComponentTests'
import { beforeEach, describe, expect, it } from 'vitest'
import { getCutsitesFromSequence } from '@teselagen/sequence-utils'
import { installLocalStorageMock } from './localStorageMock'
import { resetCutsiteCache } from '../seqview/cutsiteCacheBridge'
import { useUniverseCutsitesReadyFor } from './universeCutsites'
import { basesFrom } from '../tools/cloning/cloningTestSequences'

type Request = { id: number; sequence: string; circular: boolean; enzymes: unknown[] }
const queue: { worker: { onmessage: ((e: { data: unknown }) => void) | null }; req: Request }[] = []
let scans = 0
class FakeWorker {
  onmessage: ((e: { data: unknown }) => void) | null = null
  onerror: (() => void) | null = null
  postMessage(req: Request) { queue.push({ worker: this, req }) }
  terminate() {}
}
;(globalThis as unknown as { Worker: unknown }).Worker = FakeWorker

/** Deliver the oldest reply, computed by the function the real worker calls. */
async function deliverOne() {
  const next = queue.shift()
  if (!next) return false
  scans++
  const result = getCutsitesFromSequence(next.req.sequence, next.req.circular, next.req.enzymes as never)
  await settled(() => next.worker.onmessage?.({ data: { id: next.req.id, result } }))
  return true
}

let seed = 5
const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff)
const randomSeq = (n: number) => basesFrom(n, rnd)

let ready = false
function Probe({ items }: { items: { sequence: string; circular: boolean }[] }) {
  ready = useUniverseCutsitesReadyFor(items)
  return <span>{ready ? 'ready' : 'pending'}</span>
}

/** Mount a window on these constructs and deliver replies until it is ready, at most `limit` scans. Returns the scans it took, or null. */
async function scansUntilReady(items: { sequence: string; circular: boolean }[], limit: number): Promise<number | null> {
  scans = 0
  ready = false
  const { unmount } = await mount(<Probe items={items} />)
  try {
    while (!ready && scans < limit && (await deliverOne())) { /* one reply, one re-render */ }
    return ready ? scans : null
  } finally {
    await unmount()
    queue.length = 0
  }
}

beforeEach(() => {
  installLocalStorageMock()
  resetCutsiteCache()
})

describe('readiness for several constructs', () => {
  const plasmids = (n: number) => Array.from({ length: n }, () => ({ sequence: randomSeq(1500), circular: true }))

  it('control: 12 plasmids are ready after 12 scans', async () => {
    expect(await scansUntilReady(plasmids(12), 60)).toBe(12)
  })

  it('13 plasmids are ready after 13 scans, 20 after 20', async () => {
    expect(await scansUntilReady(plasmids(13), 60)).toBe(13)
    resetCutsiteCache()
    expect(await scansUntilReady(plasmids(20), 60)).toBe(20)
  }, 60000)

  it('two plasmids that differ by one base near the origin are ready after 2 scans', async () => {
    const a = randomSeq(4400)
    for (const at of [50, 4350]) {
      resetCutsiteCache()
      const b = a.slice(0, at) + (a[at] === 'A' ? 'C' : 'A') + a.slice(at + 1)
      expect(await scansUntilReady([{ sequence: a, circular: true }, { sequence: b, circular: true }], 30)).toBe(2)
    }
  }, 60000)

  it('a closed window lets its constructs go: the cache is back at 12 places for the next one', async () => {
    const first = plasmids(15)
    expect(await scansUntilReady(first, 60)).toBe(15)
    // a second window on the same 15: 12 of them are still cached, 3 were let go and are scanned again
    expect(await scansUntilReady(first, 60)).toBe(3)
  }, 60000)
})
