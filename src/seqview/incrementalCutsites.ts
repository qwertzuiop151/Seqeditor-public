// Recompute cut sites LOCALLY around an edit instead of over the whole construct (issue #121).
//
// The question, and it is the right one: can it not simply be recomputed locally?
// Yes. Deleting or inserting bases at position p cannot create or destroy a recognition site
// anywhere except in a window around p; every site after p keeps its sequence and only its
// POSITION moves, by exactly the number of bases added or removed.
//
// WHY IT IS WORTH THE TROUBLE — measured, with the profile resolved through sourcemaps (before
// that the hot function was called `C1e` and said nothing): cutSequenceByRestrictionEnzyme +
// cutSequence + getReverseComplementSequenceString account for ~380 ms of a typing profile, plus
// ~500 ms inside OVE rebuilding the layer. pDC011 carries 5191 cut sites and they were recomputed
// for every enzyme on EVERY keystroke. That cost is what forces a held key into visible steps.
//
// HOW BIG THE WINDOW HAS TO BE, from the enzyme database rather than from a guess:
//   longest recognition site           15 bp  (Eco1265I, over all 3732 aliased definitions)
//   largest recognition-site-to-cut span 41 bp  (BceSI)
// so SPAN below is 64 — comfortably above both, and still ~170× smaller than a 10.9 kb construct.
//
// THE ORACLE IS THE FUNCTION THIS REPLACES. A wrong cut site is not a slow program, it is a wrong
// answer about where an enzyme cuts, so the incremental result must equal the full recomputation
// exactly — same sites, same positions, same snips. That equality is a property, not an example,
// which is what makes it testable over random edits on real constructs
// (incrementalCutsites.test.ts). Anything this module is not certain about, it declines: it
// returns null and the caller does the full pass.
import type { EnzymeDef, Cutsite, CutsitesByName } from './cutsiteTypes'

/** Bigger than the longest recognition site (15) and the longest site-to-cut span (41). */
export const SPAN = 64

export type FullCompute = (
  sequence: string,
  circular: boolean,
  enzymes: EnzymeDef[],
) => CutsitesByName

/** The single splice that turns `a` into `b`, or null when they are equal. */
export function diffSplice(
  a: string,
  b: string,
): { at: number; removed: number; inserted: number } | null {
  if (a === b) return null
  const min = Math.min(a.length, b.length)
  let p = 0
  while (p < min && a.charCodeAt(p) === b.charCodeAt(p)) p++
  let s = 0
  while (s < min - p && a.charCodeAt(a.length - 1 - s) === b.charCodeAt(b.length - 1 - s)) s++
  return { at: p, removed: a.length - p - s, inserted: b.length - p - s }
}

/**
 * Move every positional field of a cut site, EACH ONE ON ITS OWN.
 *
 * Shifting the object as a whole is the obvious thing and it is wrong for the case this project
 * keeps meeting: a site that spans the ORIGIN of a circular construct begins near the end of the
 * sequence and finishes near the start, so one half of it lies after the edit and the other half
 * before. Its start must move and its end must not. Deciding per field is also simply the truthful
 * rule — a position moves if, and only if, it sits behind the bases that were added or removed —
 * and it makes the ordinary case fall out unchanged, since then every field is on the same side.
 * `from` is the end of the edited stretch in OLD coordinates.
 */
function shiftCutsite(c: Cutsite, from: number, delta: number): Cutsite {
  const mv = (p: number) => (p >= from ? p + delta : p)
  const out: Cutsite = { ...c }
  out.start = mv(c.start)
  out.end = mv(c.end)
  if (typeof c.topSnipPosition === 'number') out.topSnipPosition = mv(c.topSnipPosition)
  if (typeof c.bottomSnipPosition === 'number') out.bottomSnipPosition = mv(c.bottomSnipPosition)
  if (typeof c.upstreamTopSnip === 'number') out.upstreamTopSnip = mv(c.upstreamTopSnip)
  if (typeof c.upstreamBottomSnip === 'number') out.upstreamBottomSnip = mv(c.upstreamBottomSnip)
  if (c.recognitionSiteRange) {
    out.recognitionSiteRange = {
      start: mv(c.recognitionSiteRange.start),
      end: mv(c.recognitionSiteRange.end),
    }
  }
  return out
}

/** Absolute offset for a site found in the window slice: everything moves by the same amount. */
function offsetCutsite(c: Cutsite, by: number): Cutsite {
  return shiftCutsite(c, Number.NEGATIVE_INFINITY, by)
}

/**
 * Does a site touch the edited stretch? A site that WRAPS the origin (start > end) occupies both
 * ends of the sequence and nothing in the middle — and the caller has already declined any edit
 * within 2·SPAN of either end — so it cannot overlap, and saying so here is what lets a circular
 * construct take the local route at all.
 */
function overlaps(c: Cutsite, from: number, to: number): boolean {
  if (c.start > c.end) return false
  const [lo, hi] = extentOf(c)
  return hi >= from && lo <= to
}

/**
 * Everything a cut site states a position for: the recognition site AND its snips, padded by one
 * base. A snip is a BETWEEN coordinate (the cut before base p), so a snip at the very end of a site
 * (TscI, ACGT^) sits on the boundary to the next base; an edit right there leaves the site where it
 * is but would move that snip if the site were judged untouched — measured (issue #150): after
 * inserting behind such a site the cut was drawn three bases off. Judged on the whole extent, such a
 * site counts as touched and is recomputed from the window instead.
 */
function extentOf(c: Cutsite): [number, number] {
  let lo = c.start
  let hi = c.end
  for (const p of [c.topSnipPosition, c.bottomSnipPosition, c.upstreamTopSnip, c.upstreamBottomSnip]) {
    if (typeof p !== 'number') continue
    if (p < lo) lo = p
    if (p > hi) hi = p
  }
  return [lo - 1, hi + 1]
}

export type CutsiteCache = {
  sequence: string
  enzymeKey: string
  circular: boolean
  result: CutsitesByName
}

/**
 * An enzyme that cuts on BOTH sides of its recognition site (BcgI-like, `usForward`/`usReverse`)
 * is excluded from the local pass and recomputed in full every time.
 *
 * Not out of caution — measured: on a linear construct an edit at 526 left BarI's `upstreamTopSnip`
 * at 725 in the full recomputation while every ordinary field moved by -3, so that position does
 * not follow the simple "everything behind the edit shifts" rule the rest of the object follows.
 * Rather than model a rule I cannot derive from the data, these enzymes take the exact route. It
 * costs nothing: **2 of the 267 default definitions, 23 of all 3732**.
 */
export const cutsBothSides = (e: EnzymeDef): boolean =>
  (e as { usForward?: number }).usForward !== undefined ||
  (e as { usReverse?: number }).usReverse !== undefined

/**
 * Enzyme sets are rebuilt on every call, so identity is the CONTENT, not the array reference: each
 * enzyme's name AND everything the cut algorithm reads from its definition. Names alone let a custom
 * enzyme redefined under the same name keep the old definition's cut sites from the cache (whole-app
 * review packet 3). Measured over the 353-enzyme universe in Node: 3.3 us per key by name, 15.3 us
 * with the definitions, beside 38.8 us for building the universe list that every caller does anyway.
 */
export function enzymeKeyOf(enzymes: EnzymeDef[]): string {
  let k = String(enzymes.length)
  for (let i = 0; i < enzymes.length; i++) {
    const e = enzymes[i] as EnzymeDef & { usForward?: number; usReverse?: number; cutType?: number }
    k += '|' + e.name + ':' + e.forwardRegex + ':' + e.reverseRegex + ':' + e.topSnipOffset + ':' + e.bottomSnipOffset
    if (e.usForward !== undefined || e.usReverse !== undefined || e.cutType !== undefined) k += ':' + e.usForward + ':' + e.usReverse + ':' + e.cutType
  }
  return k
}

/**
 * The incremental pass. Returns null whenever it is not certain — a changed enzyme set, a
 * multi-part edit, anything touching the origin region of a circular construct, or a cached site
 * that wraps the origin. The caller then does the full computation, which is always correct.
 */
export function cutsitesAfterEdit(
  cache: CutsiteCache | null,
  sequence: string,
  circular: boolean,
  enzymes: EnzymeDef[],
  full: FullCompute,
): { result: CutsitesByName; local: boolean; reason?: string } {
  const enzymeKey = enzymeKeyOf(enzymes)
  const localEnzymes = enzymes.filter((e) => !cutsBothSides(e))
  const exactEnzymes = enzymes.filter(cutsBothSides)
  /** The handful that never take the local route, recomputed on every call. */
  const exact = () => (exactEnzymes.length ? full(sequence, circular, exactEnzymes) : {})

  if (!cache || cache.enzymeKey !== enzymeKey || cache.circular !== circular) {
    const reason = !cache ? 'no-entry' : cache.enzymeKey !== enzymeKey ? 'enzymes-changed' : 'circularity-changed'
    return { result: full(sequence, circular, enzymes), local: false, reason }
  }
  // The cache was computed on THIS sequence, both-sides cutters included, so an unchanged
  // sequence needs nothing recomputed at all.
  if (cache.sequence === sequence) return { result: cache.result, local: true }
  const d = diffSplice(cache.sequence, sequence)
  if (!d) return { result: cache.result, local: true }

  // The whole point is a LOCAL change. A rewrite of half the construct is not one, and the window
  // would not be smaller than the construct anyway.
  const changed = Math.max(d.removed, d.inserted)
  if (changed > sequence.length / 4) {
    return { result: full(sequence, circular, enzymes), local: false, reason: 'not-a-local-edit' }
  }

  // A circular construct's origin is where a site can straddle the ends, and the slice below is
  // linear. Near either end, decline rather than reason about it.
  const near = SPAN * 2
  if (circular && (d.at < near || d.at + d.removed > cache.sequence.length - near)) {
    return { result: full(sequence, circular, enzymes), local: false, reason: 'origin-region' }
  }

  const delta = d.inserted - d.removed
  const coreStart = d.at
  const coreEndOld = d.at + d.removed
  const coreEndNew = d.at + d.inserted

  // Wide enough that any site OVERLAPPING the core lies entirely inside it, so the window pass
  // sees every site the full pass would see there.
  const winStart = Math.max(0, coreStart - SPAN)
  const winEnd = Math.min(sequence.length, coreEndNew + SPAN)
  const windowSeq = sequence.slice(winStart, winEnd)
  const windowHits = full(windowSeq, false, localEnzymes)

  const out: CutsitesByName = {}
  const names = new Set<string>([...Object.keys(cache.result), ...Object.keys(windowHits)])
  for (const name of names) {
    const kept: Cutsite[] = []
    for (const c of cache.result[name] || []) {
      // A site that does not touch the edit still exists, with the same bases; only positions
      // behind the edit move. One that does touch it is not carried over at all — the window pass
      // below decides whether it survived, which is the same decision the full pass would make.
      if (!overlaps(c, coreStart, coreEndOld)) kept.push(shiftCutsite(c, coreEndOld, delta))
    }
    for (const c of windowHits[name] || []) {
      const abs = offsetCutsite(c, winStart)
      // Only sites that actually touch the edited region come from the window; the ones outside it
      // are already in `kept`, unchanged, and taking them twice would duplicate every cut near the
      // caret.
      // Same extent rule as `overlaps`, in new coordinates, so window and cache split the sites
      // exactly: every site is taken from one of them, none from both.
      const [lo, hi] = extentOf(abs)
      if (hi < coreStart || lo > coreEndNew) continue
      kept.push(abs)
    }
    if (kept.length) {
      kept.sort((x, y) => x.start - y.start || x.end - y.end)
      out[name] = kept
    }
  }
  return { result: { ...out, ...exact() }, local: true }
}
