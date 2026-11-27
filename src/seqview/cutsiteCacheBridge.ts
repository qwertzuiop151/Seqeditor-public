// Hands the local cut-site pass to OVE, without OVE importing anything from us (issue #121).
//
// The OVE patch calls a global if one is installed and falls back to its own full computation
// otherwise, exactly as `enzymeNoteBridge` does — the patch must keep working in a checkout where
// this module was never loaded, and it must not drag our module graph into the vendored bundle.
//
// SEVERAL ENTRIES, because a window is not the only construct open. The hook is handed nothing
// that identifies the editor, so the cache identifies itself by CONTENT: an entry is usable when
// the new sequence differs from it by one small splice. Trying a handful of entries costs a few
// character comparisons each, which is nothing beside a full pass, and it means switching between
// two open constructs does not throw the cache away every time.
import { cutsitesAfterEdit, diffSplice, enzymeKeyOf } from './incrementalCutsites'
import type { CutsiteCache, FullCompute } from './incrementalCutsites'
import type { CutsitesByName, EnzymeDef } from './cutsiteTypes'

const MAX_ENTRIES = 12
/** An entry also keeps the definitions it was computed for, so a SUBSET of them can be served from
 *  it (issue #150: the enzyme panel, both digest windows and "Enzymes cutting here" each scanned
 *  the whole enzyme universe over the whole construct on their own, ~1.2 s each on a 364 kb
 *  genome). */
type Entry = CutsiteCache & { enzymes: EnzymeDef[]; byName?: Map<string, EnzymeDef> }
const entries: Entry[] = []

/**
 * Which route each call took. A cache that quietly declines every time is indistinguishable from
 * a cache that works, except in the timing — and the timing is exactly what is being judged, so
 * the decision has to be readable from outside rather than inferred from it.
 */
export const cutsiteCacheStats: {
  local: number
  full: number
  /** Wall-clock spent inside this hook, split by route. The share of a keystroke that IS the cut
   * sites cannot be read off a CPU profile of a minified bundle without source maps, and it is the
   * number that decides whether optimising them further is worth anything (issue #121). */
  localMs: number
  fullMs: number
  reasons: Record<string, number>
} = { local: 0, full: 0, localMs: 0, fullMs: 0, reasons: {} }

/**
 * The entry computed for exactly this sequence, else the most recent one that this sequence is a small edit away from.
 *
 * The exact entry comes FIRST, wherever it stands (whole-app review 22.11.2026). Taking the most recent match of either kind handed a
 * construct the entry of a similar one that had been used after it, although its own result was in the cache.
 */
function pickEntry(sequence: string, circular: boolean, enzymeKey: string): Entry | null {
  let near: Entry | null = null
  for (const e of entries) {
    if (e.circular !== circular || e.enzymeKey !== enzymeKey) continue
    if (e.sequence === sequence) return e
    if (near) continue
    const d = diffSplice(e.sequence, sequence)
    if (d && Math.max(d.removed, d.inserted) <= sequence.length / 4) near = e
  }
  return near
}

// CONSTRUCTS A WINDOW IS WORKING ON ARE HELD (whole-app review 22.11.2026). A window that shows several constructs at once (Digest with
// 13 plasmids) needs all their results present together; with 12 places for everything, each result that arrived pushed out one that
// was needed, which was scanned again, without end. A held construct (by content: sequence and topology) is neither pushed out by the
// size limit nor replaced by a construct derived from it, and does not count against the 12 places of the others. The window lets go
// when it closes or its set changes (`enzymes/universeCutsites.ts` `useUniverseCutsitesReadyFor`).
//
// Keyed by the SEQUENCE STRING ITSELF, one map per topology, and never by a string built from it: this is asked for every entry on every
// call of the hook OVE makes per keystroke, and a key built per question would hash a genome each time. The engine keeps the hash of a
// string it has hashed once.
const held = { circular: new Map<string, number>(), linear: new Map<string, number>() }
const heldMap = (circular: boolean) => (circular ? held.circular : held.linear)
const isHeld = (e: { sequence: string; circular: boolean }) => heldMap(e.circular).size > 0 && heldMap(e.circular).has(e.sequence)

/**
 * Drop the least recently used entries until at most MAX_ENTRIES are left that nobody holds, and at most MAX_ENTRIES per held construct
 * (a held construct collects one entry per enzyme set it was asked for; without a limit of its own that would grow while it is held).
 */
function trim() {
  if (entries.length <= MAX_ENTRIES) return // neither limit can be exceeded
  let free = 0
  const perHeld = { circular: new Map<string, number>(), linear: new Map<string, number>() }
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i]
    let over: boolean
    if (isHeld(e)) {
      const counts = e.circular ? perHeld.circular : perHeld.linear
      const n = (counts.get(e.sequence) ?? 0) + 1
      counts.set(e.sequence, n)
      over = n > MAX_ENTRIES
    } else over = ++free > MAX_ENTRIES
    if (over) entries.splice(i--, 1)
  }
}

/**
 * Keep the cut sites of these constructs until the returned function is called. Counted per construct, so two windows on the same
 * plasmid each hold it; calling the returned function twice is harmless.
 */
export function holdCutsites(items: readonly { sequence?: string; circular: boolean }[]): () => void {
  const mine: { sequence: string; circular: boolean }[] = []
  for (const it of items) {
    if (!it.sequence) continue
    mine.push({ sequence: it.sequence, circular: it.circular })
    const m = heldMap(it.circular)
    m.set(it.sequence, (m.get(it.sequence) ?? 0) + 1)
  }
  let released = false
  return () => {
    if (released) return
    released = true
    for (const it of mine) {
      const m = heldMap(it.circular)
      const n = (m.get(it.sequence) ?? 0) - 1
      if (n > 0) m.set(it.sequence, n)
      else m.delete(it.sequence)
    }
    trim()
  }
}

// Replaces the entry the new one was derived from, NOT every entry with the same enzyme set: two
// open constructs with the same enzymes are two entries (issue #150). Replacing by enzyme set alone
// evicted the other construct's entry on every call, so two windows took turns scanning in full.
// An entry a window holds is never replaced by another construct: there the one it was derived from is still needed.
function remember(entry: Entry, replaced: Entry | null) {
  const same = (e: Entry) => e.enzymeKey === entry.enzymeKey && e.circular === entry.circular && e.sequence === entry.sequence
  const i = entries.findIndex((e) => same(e) || (e === replaced && !isHeld(e)))
  if (i >= 0) entries.splice(i, 1)
  entries.unshift(entry)
  trim()
}

export function cutsitesFor(
  sequence: string,
  circular: boolean,
  enzymes: EnzymeDef[],
  full: FullCompute,
): CutsitesByName {
  const t0 = performance.now()
  const enzymeKey = enzymeKeyOf(enzymes)
  const entry = pickEntry(sequence, circular, enzymeKey)
  const got = cutsitesAfterEdit(entry, sequence, circular, enzymes, full)
  const spent = performance.now() - t0
  if (got.local) {
    cutsiteCacheStats.local++
    cutsiteCacheStats.localMs += spent
  } else {
    cutsiteCacheStats.full++
    cutsiteCacheStats.fullMs += spent
    const r = got.reason || 'unknown'
    cutsiteCacheStats.reasons[r] = (cutsiteCacheStats.reasons[r] || 0) + 1
  }
  remember({ sequence, circular, enzymeKey, result: got.result, enzymes }, entry)
  return got.result
}

/** Thrown by the `full` wrapper of `cutsitesIfCheap` to abandon a call that would scan in full. */
const NEEDS_FULL = Symbol('needs-full')
/** A full scan of this many enzymes or fewer is cheap enough to run inline (the both-sides cutters
 *  the local pass always recomputes are a handful). */
const CHEAP_FULL_ENZYMES = 8

/**
 * Like `cutsitesFor`, but never runs a full scan of a large enzyme set: answers from a cached entry
 * (the same sequence, or one small edit away), or returns null. The caller then asks the
 * background worker (`enzymes/universeCutsites.ts`) instead of freezing the window.
 */
export function cutsitesIfCheap(
  sequence: string,
  circular: boolean,
  enzymes: EnzymeDef[],
  full: FullCompute,
): CutsitesByName | null {
  if (!pickEntry(sequence, circular, enzymeKeyOf(enzymes))) return null
  // The local pass itself calls `full` on a short window around the edit; only a scan of the WHOLE
  // construct over many enzymes is what this function exists to refuse.
  const guarded: FullCompute = (seq, circ, enz) => {
    if (enz.length > CHEAP_FULL_ENZYMES && seq.length >= sequence.length) throw NEEDS_FULL
    return full(seq, circ, enz)
  }
  try {
    return cutsitesFor(sequence, circular, enzymes, guarded)
  } catch (e) {
    if (e === NEEDS_FULL) return null
    throw e
  }
}

/**
 * Store a result computed elsewhere (the background worker).
 *
 * It replaces an earlier entry for the SAME sequence and nothing else (whole-app review 22.11.2026). It used to replace the entry of a
 * similar construct as well, as `cutsitesFor` does for an edit; but a scanned result is derived from nothing, and the similar entry
 * belongs to another construct. Two plasmids differing by one base near the origin replaced each other in turn, each replacement asking
 * for the other's scan again, so a Digest window with both never left its spinner.
 */
export function seedCutsites(sequence: string, circular: boolean, enzymes: EnzymeDef[], result: CutsitesByName) {
  remember({ sequence, circular, enzymeKey: enzymeKeyOf(enzymes), result, enzymes }, null)
}

const lc = (s: string) => s.toLowerCase()
/** Two definitions cut alike: same recognition pattern and the same snip offsets. */
const sameCut = (a: EnzymeDef, b: EnzymeDef) =>
  a.forwardRegex === b.forwardRegex &&
  a.reverseRegex === b.reverseRegex &&
  a.topSnipOffset === b.topSnipOffset &&
  a.bottomSnipOffset === b.bottomSnipOffset

function byNameOf(e: Entry): Map<string, EnzymeDef> {
  if (!e.byName) e.byName = new Map(e.enzymes.map((d) => [lc(d.name), d]))
  return e.byName
}

/** A cached entry for this sequence (or one small edit away) whose enzyme set contains every
 *  requested definition, cut for cut. */
function coveringEntry(sequence: string, circular: boolean, enzymes: EnzymeDef[]): Entry | null {
  for (const e of entries) {
    if (e.circular !== circular || e.enzymes.length < enzymes.length) continue
    if (e.sequence !== sequence) {
      const d = diffSplice(e.sequence, sequence)
      if (!d || Math.max(d.removed, d.inserted) > sequence.length / 4) continue
    }
    const m = byNameOf(e)
    if (enzymes.every((d) => { const c = m.get(lc(d.name)); return !!c && sameCut(c, d) })) return e
  }
  return null
}

function pick(all: CutsitesByName, enzymes: EnzymeDef[], from: Map<string, EnzymeDef>): CutsitesByName {
  const out: CutsitesByName = {}
  for (const d of enzymes) {
    const cuts = all[from.get(lc(d.name))!.name]
    if (cuts && cuts.length) out[d.name] = cuts
  }
  return out
}

/**
 * Cut sites for ANY enzyme list, served from a cached SUPERSET when there is one (normally the
 * whole universe, filled in the background when a construct opens). The superset entry is brought
 * up to date through the local pass first, so an edit costs a window, not a construct. Same result
 * as `getCutsitesFromSequence(sequence, circular, enzymes)`: cut sites per enzyme are independent of
 * the other enzymes in the list, and the keys are the requested definitions' names.
 * `cheapOnly`: return null rather than scan a large set in full.
 */
export function sharedCutsites(
  sequence: string,
  circular: boolean,
  enzymes: EnzymeDef[],
  full: FullCompute,
  cheapOnly = false,
): CutsitesByName | null {
  const cover = coveringEntry(sequence, circular, enzymes)
  if (cover && cover.enzymeKey !== enzymeKeyOf(enzymes)) {
    const all = cheapOnly
      ? cutsitesIfCheap(sequence, circular, cover.enzymes, full)
      : cutsitesFor(sequence, circular, cover.enzymes, full)
    return all ? pick(all, enzymes, byNameOf(cover)) : null
  }
  return cheapOnly ? cutsitesIfCheap(sequence, circular, enzymes, full) : cutsitesFor(sequence, circular, enzymes, full)
}

export const CUTSITE_CACHE_GLOBAL = '__seqEditorCutsites'

declare global {
  interface Window {
    [CUTSITE_CACHE_GLOBAL]?: typeof cutsitesFor
  }
}

/** Called once from main.tsx, before any editor mounts. */
export function installCutsiteCache() {
  if (typeof window === 'undefined') return
  const w = window as unknown as Record<string, unknown>
  w[CUTSITE_CACHE_GLOBAL] = cutsitesFor
  w['__seqEditorCutsiteStats'] = cutsiteCacheStats
}

/** Drop every entry computed for this sequence: its window was closed (issue #151). A genome's
 *  universe entry is tens of megabytes, and nothing will ask for it again. */
export function forgetCutsitesOf(sequence: string | undefined) {
  if (!sequence) return
  // not what another window still holds (a Digest window on this plasmid outlives the construct's own window)
  for (let i = entries.length - 1; i >= 0; i--) if (entries[i].sequence === sequence && !isHeld(entries[i])) entries.splice(i, 1)
}

/** Tests and harnesses need a way back to a cold start. */
export function resetCutsiteCache() {
  entries.length = 0
  held.circular.clear()
  held.linear.clear()
  cutsiteCacheStats.local = 0
  cutsiteCacheStats.full = 0
  cutsiteCacheStats.localMs = 0
  cutsiteCacheStats.fullMs = 0
  for (const k of Object.keys(cutsiteCacheStats.reasons)) delete cutsiteCacheStats.reasons[k]
}
