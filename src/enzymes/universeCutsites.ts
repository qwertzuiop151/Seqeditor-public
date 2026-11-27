// Every window that needs the cut sites of MANY enzymes reads them from here (issue #150).
//
// The enzyme panel's cut counts, the manual digest's checklist, the optimal digest's plan and the
// "Enzymes cutting here" list each scanned the whole enzyme universe over the whole construct on
// the main thread, every time they opened: ~1.2 s each on a 364 kb genome, a frozen window each
// time. Now there is ONE scan per construct, run in a worker as soon as the construct opens
// (`warmUniverseCutsites`), stored in the shared cut-site cache. Readers ask synchronously whether
// it is there (`universeCutsitesIfReady`); a window that opens before the scan finished shows its
// frame at once and fills in when `CUTSITES_READY_EVENT` fires (`useUniverseCutsitesReady`). After
// an edit the cache is brought up to date by the local pass, so a keystroke costs a window around
// the edit, not a construct.
import { useEffect, useRef, useState } from 'react'
import { getCutsitesFromSequence } from '@teselagen/sequence-utils'
import { getAllEnzymeDefs } from './enzymeData'
import { getCustomEnzymes } from './enzymeStorage'
import { cutsitesIfCheap, holdCutsites, seedCutsites, sharedCutsites } from '../seqview/cutsiteCacheBridge'
import type { CutsitesByName, EnzymeDef } from '../seqview/cutsiteTypes'
import type { CutsiteWorkerReply, CutsiteWorkerRequest } from './cutsiteWorker'

export const CUTSITES_READY_EVENT = 'seqeditor:cutsites-ready'

const full = (seq: string, circ: boolean, enz: EnzymeDef[]) =>
  getCutsitesFromSequence(seq, circ, enz as never) as unknown as CutsitesByName

/** The universe as the cut algorithm takes it: OVE's enzymes plus the lab kit plus the user's own. */
export function universeDefs(): EnzymeDef[] {
  return getAllEnzymeDefs(getCustomEnzymes()) as unknown as EnzymeDef[]
}

let worker: Worker | null = null
/** Set by the first worker failure. `new Worker` does not throw for a module that cannot load, so trying again built a new worker on
 *  every render, each failing in turn, and the windows waited for ever (whole-app review packet 3, enzymes-data-and-logic-08). A failure
 *  on one input would fail again on every retry as well. From then on the readers scan synchronously. */
let workerFailed = false
let nextId = 1
/** `dropped`: the construct's window closed while the scan ran (`forgetUniverseScanOf`); its reply is not stored. */
const pending = new Map<number, { sequence: string; circular: boolean; enzymes: EnzymeDef[]; dropped?: boolean }>()
/** One request per (sequence, circularity) in flight; a second warm-up for it is a no-op. */
const inFlight = new Set<string>()
const flightKey = (sequence: string, circular: boolean) => (circular ? 'c' : 'l') + sequence.length + ':' + sequence

function getWorker(): Worker | null {
  if (worker) return worker
  if (workerFailed) return null
  try {
    worker = new Worker(new URL('./cutsiteWorker.ts', import.meta.url), { type: 'module' })
  } catch {
    return null
  }
  worker.onmessage = (e: MessageEvent<CutsiteWorkerReply>) => {
    const req = pending.get(e.data.id)
    pending.delete(e.data.id)
    if (!req) return
    inFlight.delete(flightKey(req.sequence, req.circular))
    if ('result' in e.data && !req.dropped) seedCutsites(req.sequence, req.circular, req.enzymes, e.data.result)
    window.dispatchEvent(new Event(CUTSITES_READY_EVENT))
  }
  worker.onerror = () => {
    // A worker that cannot run leaves the readers on their synchronous fallback (`workerUnavailable`);
    // nothing is lost but the speed.
    for (const req of pending.values()) inFlight.delete(flightKey(req.sequence, req.circular))
    pending.clear()
    worker = null
    workerFailed = true
    window.dispatchEvent(new Event(CUTSITES_READY_EVENT))
  }
  return worker
}

/** No background scan can be had: the readers compute synchronously instead of waiting. */
export function workerUnavailable(): boolean {
  return !getWorker()
}

/**
 * The construct's window closed (issue #151): a scan still running for it is not stored when it lands. Otherwise the late reply put the
 * universe entry back into the cache that `forgetCutsitesOf` had just cleared, taking one of its places and the memory with it (whole-app
 * review packet 3, enzymes-data-and-logic-05). A window that asks for the construct again before the reply (`warmUniverseCutsites`, e.g. a
 * Digest window on the plasmid) takes the running scan back.
 */
export function forgetUniverseScanOf(sequence: string | undefined) {
  if (!sequence) return
  for (const req of pending.values()) if (req.sequence === sequence) req.dropped = true
}

/** Universe cut sites for this construct if they can be had without a full scan, else null. */
export function universeCutsitesIfReady(sequence: string, circular: boolean): CutsitesByName | null {
  if (!sequence) return {}
  return cutsitesIfCheap(sequence, circular, universeDefs(), full)
}

/** Start the background scan of the whole universe for this construct, unless it is cached or
 *  already running. Returns whether the result is available right now. */
export function warmUniverseCutsites(sequence: string | undefined, circular: boolean): boolean {
  if (!sequence) return true
  if (universeCutsitesIfReady(sequence, circular)) return true
  const key = flightKey(sequence, circular)
  if (inFlight.has(key)) {
    for (const req of pending.values()) if (req.dropped && req.sequence === sequence && req.circular === circular) req.dropped = false
    return false
  }
  const w = getWorker()
  if (!w) return false
  const enzymes = universeDefs()
  const id = nextId++
  pending.set(id, { sequence, circular, enzymes })
  inFlight.add(key)
  w.postMessage({ id, sequence, circular, enzymes } satisfies CutsiteWorkerRequest)
  return false
}

/**
 * Cut sites for any enzyme list. Served from the cached universe when it is there (and brought up
 * to date by the local pass), otherwise computed directly. The synchronous path for callers that
 * cannot wait; windows gate on `useUniverseCutsitesReady` first, so for them this is a lookup.
 */
export function cutsitesForEnzymes(sequence: string, circular: boolean, enzymes: EnzymeDef[]): CutsitesByName {
  return sharedCutsites(sequence, circular, enzymes, full) ?? {}
}

/**
 * Whether the universe cut sites for these constructs are available without a full scan. Starts
 * the background scan for each one that is not and re-renders when it lands. A window uses this to
 * show its frame immediately instead of freezing while the scan runs.
 */
export function useUniverseCutsitesReadyFor(items: readonly { sequence?: string; circular: boolean }[]): boolean {
  const [, bump] = useState(0)
  useEffect(() => {
    const on = () => bump((n) => n + 1)
    window.addEventListener(CUTSITES_READY_EVENT, on)
    return () => window.removeEventListener(CUTSITES_READY_EVENT, on)
  }, [])
  // The window HOLDS the constructs it waits for (cutsiteCacheBridge `holdCutsites`), for as long as it is mounted with this set. Being
  // ready means that all of them are in the cache in one and the same render; without the hold the cache's 12 places decided that, and a
  // Digest window with 13 plasmids stayed on its spinner while the worker scanned in circles (whole-app review 22.11.2026). A changed set
  // is taken BEFORE the previous one is let go, so a construct that is in both stays held throughout.
  const holding = useRef<{ items: { sequence: string; circular: boolean }[]; release: () => void } | null>(null)
  useEffect(() => {
    const now = items.filter((it) => !!it.sequence).map((it) => ({ sequence: it.sequence as string, circular: it.circular }))
    const before = holding.current
    if (before && before.items.length === now.length && now.every((it, i) => it.sequence === before.items[i].sequence && it.circular === before.items[i].circular)) return
    holding.current = { items: now, release: holdCutsites(now) }
    before?.release()
  })
  useEffect(
    () => () => {
      holding.current?.release()
      holding.current = null
    },
    [],
  )
  let ready = true
  for (const it of items) if (!warmUniverseCutsites(it.sequence, it.circular)) ready = false
  // No worker at all (an unusual host, or one that failed): fall back to the synchronous scan rather than wait forever.
  return ready || workerUnavailable()
}

export function useUniverseCutsitesReady(sequence: string | undefined, circular: boolean): boolean {
  return useUniverseCutsitesReadyFor([{ sequence, circular }])
}
