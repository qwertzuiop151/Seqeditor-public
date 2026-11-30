// Digest tool — module 1 "Restriction Digest Planner" (ported from DigestPrediction
// digestion_app.py l.320-415). Finds enzyme combinations that give well-separated, diagnostic
// band patterns on a (circular) plasmid. The PURE combinatorics (fragmentsFromCuts /
// scoreCombination / findBestDigests) take pre-computed cut positions so they unit-test without
// real enzyme defs; planDigest is the thin wrapper that computes cuts via the SAME primitive the
// maps use (getCutsitesFromSequence, FB-39).
import { getCutsitesFromSequence } from '@teselagen/sequence-utils'
import { sharedCutsites } from '../../seqview/cutsiteCacheBridge'
import type { CutsitesByName, EnzymeDef } from '../../seqview/cutsiteTypes'
import type { Enzyme } from '../../enzymes/enzymeTypes'
import { cutPositionsIn } from '../../enzymes/cutPosition'
import { bandSeparation, worstBandMargin } from './gelModel'

export interface DigestOptions {
  minFrag: number // reject any fragment smaller than this (bp)
  maxFrag: number // reject any fragment larger than this (0 = no cap)
  minFrags: number // min number of bands
  maxFrags: number // max number of bands
  minDiff: number // adjacent bands must differ by at least this fraction (resolvability)
  comboSize: [number, number] // enzyme-count range to try, e.g. [1, 2]
  topN: number
  preferShort: boolean // rank by smallest largest-fragment instead of by the weakest point
}

/**
 * The most enzymes one suggested digest may combine. Without a bound the field could hold 13 after
 * Backspace and "3" (whole-app review 22.11.2026): with 54 cutting enzymes that is 10^12
 * combinations, and the app stopped responding.
 *
 * THREE, because the number of combinations grows by a factor of about fifteen with every further
 * enzyme. Measured 22.11.2026 with the lab kit on pDC128 and pDC126f (74 enzymes cut at least one of
 * them; `dev/whole-app-review/packet2/digest-compare-and-single-cost-by-max-enzymes.mjs`): comparing
 * the two with up to three enzymes takes 0.1 s, with four 2.3 s, with five 40 s. The search for ONE
 * plasmid stays under a second even at five, because `findBestDigests` stops extending a combination
 * that can no longer pass; the comparison of several plasmids has no such shortcut in its fallback
 * pass. A search that is still large (many enzymes, many plasmids) runs off the main thread
 * (`useDigestJob.ts`). The bound was 5 for a few hours of 22.11.2026 and never released.
 */
export const MAX_ENZYMES_PER_DIGEST = 3

/** The enzyme-count range that is actually enumerated: whole numbers, 1 to MAX_ENZYMES_PER_DIGEST, low end not above the high end. */
export function clampComboSize(range: readonly [number, number]): [number, number] {
  const whole = (v: number) => (Number.isFinite(v) ? Math.round(v) : 1)
  const lo = Math.min(MAX_ENZYMES_PER_DIGEST, Math.max(1, whole(range[0])))
  const hi = Math.min(MAX_ENZYMES_PER_DIGEST, Math.max(lo, whole(range[1])))
  return [lo, hi]
}

// What typing into one of the two "Enzymes per digest" fields makes of the range. A field holds one
// digit (1 to MAX_ENZYMES_PER_DIGEST), so the LAST digit typed is the value: Backspace leaves the
// field showing 1, and "3" typed behind it reads "13" and means 3. An emptied field keeps the range.
function lastDigit(text: string): number | null {
  const digits = text.replace(/[^0-9]/g, '')
  return digits ? +digits[digits.length - 1] : null
}
/** The low field was edited: the high end follows upward, so the range never turns empty. */
export function comboSizeFromLow(text: string, current: readonly [number, number]): [number, number] {
  const v = lastDigit(text)
  if (v === null) return clampComboSize(current)
  const [lo] = clampComboSize([v, v])
  return clampComboSize([lo, Math.max(lo, current[1])])
}
/** The high field was edited: the low end follows downward. */
export function comboSizeFromHigh(text: string, current: readonly [number, number]): [number, number] {
  const v = lastDigit(text)
  if (v === null) return clampComboSize(current)
  const [hi] = clampComboSize([v, v])
  return clampComboSize([Math.min(current[0], hi), hi])
}

export const DEFAULT_DIGEST_OPTIONS: DigestOptions = {
  minFrag: 200,
  maxFrag: 0,
  // THREE BANDS MINIMUM (2026-08-28, after testing v1.56.0: with 3 instead of 2 minimum bands
  // the choice for pDC011 is good). Two bands on a circular plasmid is one cut, and the whole
  // pattern is then a single ratio — there is nothing to recognise it by, which is why the two-band
  // block dominated the shortlist under every key it was ranked with. It stays a settable number.
  minFrags: 3,
  maxFrags: 8,
  minDiff: 0.1,
  // Default 1–2 enzymes (issue #8): a double digest is the lab sweet spot — fewer pipetting
  // steps, less contamination risk, less enzyme/cost than a triple. The user can still widen it.
  comboSize: [1, 2],
  topN: 10,
  // OFF by default (2026-08-28, after seeing both lists side by side: "actually its
  // better without prefer small fragments"). It does not refine the ranking, it REPLACES it —
  // with it on, pDC011's ten become 6-8 band patterns with pairs 100 bp apart, i.e. exactly what
  // the chosen rule exists to keep out. It stays available as a checkbox.
  preferShort: false,
}

/**
 * Settings that exclude every digest by themselves, named in the words of their fields (UI prototype F8, 28.11.2026: "No digest meets
 * these settings." with Min. bands 30 and Max. bands 8 named nothing, and the contradiction was accepted silently).
 */
export function digestSettingsConflicts(o: DigestOptions): string[] {
  const out: string[] = []
  if (o.minFrags > o.maxFrags) out.push('Min. bands exceeds Max. bands.')
  if (o.maxFrag > 0 && o.minFrag >= o.maxFrag) out.push('Min. band size equals or exceeds Max. band size.')
  return out
}

/** Whether the settings are the defaults (then "Restore defaults" has nothing to restore). */
export function isDefaultDigestOptions(o: DigestOptions): boolean {
  const d = DEFAULT_DIGEST_OPTIONS
  return (
    o.minFrag === d.minFrag &&
    o.maxFrag === d.maxFrag &&
    o.minFrags === d.minFrags &&
    o.maxFrags === d.maxFrags &&
    o.minDiff === d.minDiff &&
    o.comboSize[0] === d.comboSize[0] &&
    o.comboSize[1] === d.comboSize[1] &&
    o.topN === d.topN &&
    o.preferShort === d.preferShort
  )
}

export interface DigestCombo {
  enzymes: string[]
  fragments: number[] // sorted ascending (bp)
  n: number
  score: number
}

interface RawCut {
  topSnipPosition: number
}

/**
 * PURE — fragment sizes from a set of cut positions on a sequence of length `seqLen`.
 * CIRCULAR (default, plasmids): n cuts → n fragments, the last wrapping across the origin.
 * LINEAR: the sequence ends (0 and seqLen) are also boundaries, so n cuts → n+1 fragments and
 * nothing wraps. (Digest on a linear .gb would otherwise merge the two ends into one band.)
 */
export function fragmentsFromCuts(cutPositions: number[], seqLen: number, circular = true): number[] {
  const uniq = [...new Set(cutPositions)].filter((p) => p >= 0 && p <= seqLen).sort((a, b) => a - b)
  if (uniq.length === 0) return circular ? [] : seqLen > 0 ? [seqLen] : []
  const frags: number[] = []
  if (circular) {
    for (let i = 0; i < uniq.length; i++) {
      const start = uniq[i]
      const end = uniq[(i + 1) % uniq.length]
      frags.push(end > start ? end - start : seqLen - start + end)
    }
  } else {
    let prev = 0
    for (const c of uniq) {
      if (c > prev) frags.push(c - prev)
      prev = c
    }
    if (seqLen > prev) frags.push(seqLen - prev)
  }
  // A band is >=1 bp; a 0-length fragment (e.g. cuts at both 0 and seqLen on a circle) is not a
  // real band, and would make downstream log10(0) blow up (bug #7). Drop them at the source.
  return frags.filter((f) => f > 0).sort((a, b) => a - b)
}

/**
 * PURE — how evenly the bands spread across a gel (log-space coefficient of variation). Lower =
 * more even. It JUDGES a pattern and never rejects one, which is why it is separate from
 * `scoreCombination`: the comparator's fallback pass (2026-08-12) keeps patterns the band filters
 * would have thrown out and still needs a number for them, and a rejecting scorer cannot give one.
 */
export function evennessScore(fragments: number[]): number {
  const logs = fragments.map((f) => Math.log10(f))
  const mean = logs.reduce((a, b) => a + b, 0) / logs.length
  const variance = logs.reduce((a, b) => a + (b - mean) ** 2, 0) / logs.length
  return Math.sqrt(variance) / mean
}

/**
 * PURE — `evennessScore`, but null if the pattern is rejected by the filters (band count out of
 * range / a band too small or large / two adjacent bands closer than `minDiff`).
 * (Port of `score_combination`.)
 */
export function scoreCombination(fragments: number[], opts: DigestOptions): number | null {
  const n = fragments.length
  if (n < opts.minFrags || n > opts.maxFrags) return null
  if (fragments.some((f) => f < opts.minFrag)) return null
  if (opts.maxFrag && fragments.some((f) => f > opts.maxFrag)) return null
  for (let i = 0; i < fragments.length - 1; i++) {
    const ratio = (fragments[i + 1] - fragments[i]) / fragments[i + 1]
    if (ratio < opts.minDiff) return null
  }
  return evennessScore(fragments)
}

/** What makes one digest a better one to actually RUN, independent of what it is being used for. */
export interface DigestQuality {
  enzymeCount: number
  largestFragment: number
  /** Evenness of the band spread, lower = more even (`scoreCombination`). Where a digest has
   *  several fragment sets — one per plasmid in the comparator — this is the WORST of them, the
   *  same way its gel ranking is decided by the worst plasmid pair.
   *  NO LONGER THE RANKING KEY (2026-08-28) — see `resolved`/`closest`. It still gates the
   *  candidate list through `scoreCombination`, and the comparator still reports it. */
  score: number
  /** How many neighbouring pairs on the gel — the uncut plasmid included — stand far enough apart
   *  to read as separate bands (`bandSeparation`). MORE is better: it is what the gel tells you. */
  resolved: number
  /** How close the closest neighbouring pair is, as a fraction of the lane. HIGHER is better.
   *  Reported, not ranked on: it sees only crowding, and a band at the well or about to run off
   *  the bottom fails without any neighbour being close. */
  closest: number
  /** THE RANKING KEY — the pattern's weakest point: its worst band's margin against a neighbour,
   *  the well, or the bottom of the gel (`worstBandMargin`). HIGHER is better. */
  margin: number
}

/**
 * PURE — which of two digests gives the better BAND PATTERN, and nothing else: the smallest largest
 * band when `preferShort`, else the evenness score ascending. No enzyme-count tier.
 *
 * This is the whole order the comparator's shortlist is shown in (issue #85, 2026-08-01:
 * the whole top 10 sorted from small to large). Keeping a count tier in front
 * of it re-sorted only within the one-enzyme block and within the two-enzyme block, which reads as a
 * few neighbours swapping places rather than as a sorted list — that was the first attempt.
 */
export function compareDigestBands(a: DigestQuality, b: DigestQuality, preferShort: boolean): number {
  if (preferShort) return a.largestFragment - b.largestFragment
  // THE PATTERN'S WEAKEST POINT DECIDES (`worstBandMargin`): every band is scored on all the ways it
  // can fail to be read — a neighbour too close, the well, the bottom of the gel — and the worst one
  // ranks the pattern.
  // Chosen on 2026-08-28 from five candidates rendered as real gels over five plasmids
  // ("Widest closest pair is by far the best"), replacing the evenness score, which asked whether
  // the fragments were similar SIZES and so rated two bands running in one place as perfect.
  //
  // It is the same rule the plasmid comparator uses for telling constructs apart: a pattern is only
  // as readable as its tightest pair. An AVERAGE cannot do this job — one lucky wide gap carries it,
  // which is measurably how the average-distance candidate came to rank a pattern with a 201 bp
  // band first. Band COUNT does not lead either: it was tried (the first version of this line) and
  // the count-led order fills the top with 7- and 8-band patterns whose neighbours crowd.
  // Ties fall back on how many pairs are resolved at all, then on the smaller construct-sized band.
  return b.margin - a.margin || b.resolved - a.resolved || a.largestFragment - b.largestFragment
}

/**
 * PURE — the PLANNER's order: fewest enzymes FIRST (FB 2026-07-17: a single enzyme that does the job
 * is cheaper — less pipetting, contamination, enzyme, money), and within one enzyme count by the
 * band pattern above. The count tier belongs here, where the list is a menu of digests to CHOOSE
 * from; it does not belong in the comparator's ten, which are already chosen.
 */
export function compareDigestQuality(a: DigestQuality, b: DigestQuality, preferShort: boolean): number {
  if (a.enzymeCount !== b.enzymeCount) return a.enzymeCount - b.enzymeCount
  return compareDigestBands(a, b, preferShort)
}

export function* combinations<T>(items: T[], k: number): Generator<T[]> {
  const n = items.length
  if (k > n || k <= 0) return
  const idx = Array.from({ length: k }, (_, i) => i)
  while (true) {
    yield idx.map((i) => items[i])
    let i = k - 1
    while (i >= 0 && idx[i] === i + n - k) i--
    if (i < 0) return
    idx[i]++
    for (let j = i + 1; j < k; j++) idx[j] = idx[j - 1] + 1
  }
}

/**
 * PURE — enumerate enzyme combinations (by name) over the size range, compute each combo's
 * circular fragments from `positionsByEnzyme`, score, sort (score asc, or by largest fragment when
 * `preferShort`), dedupe by fragment pattern, return the top-N. (Port of `find_best_digests`.)
 */
export function findBestDigests(
  positionsByEnzyme: Record<string, number[]>,
  seqLen: number,
  opts: DigestOptions,
  circular = true,
): DigestCombo[] {
  const cutting = Object.keys(positionsByEnzyme).filter((e) => positionsByEnzyme[e].length > 0)
  const [lo, hi] = clampComboSize(opts.comboSize)
  // NOT EVERY COMBINATION IS TRIED. Adding an enzyme adds cuts, and a cut can only split a fragment:
  // the number of fragments never falls and the smallest fragment never grows. So a combination that
  // already has more bands than `maxFrags`, or a band below `minFrag`, cannot be rescued by a further
  // enzyme, and nothing that contains it is looked at. The result is exactly that of trying them all
  // (digestModel.test.ts compares the two); with the default settings five enzymes on pDC126f are
  // 14 million combinations and a few thousand of them are reached. The other two rules (`maxFrag`,
  // `minDiff`) CAN be repaired by a further cut and are therefore only applied to the combination itself.
  const found: { r: DigestCombo; at: number[] }[] = []
  const at: number[] = []
  const extend = (from: number, merged: number[]) => {
    for (let i = from; i < cutting.length; i++) {
      const next = merged.concat(positionsByEnzyme[cutting[i]])
      const frags = fragmentsFromCuts(next, seqLen, circular)
      at.push(i)
      if (frags.length > 0 && at.length >= lo) {
        const score = scoreCombination(frags, opts)
        if (score !== null) found.push({ r: { enzymes: at.map((k) => cutting[k]), fragments: frags, n: frags.length, score }, at: at.slice() })
      }
      const beyondRescue = frags.length > opts.maxFrags || (frags.length > 0 && frags[0] < opts.minFrag)
      if (at.length < hi && !beyondRescue) extend(i + 1, next)
      at.pop()
    }
  }
  extend(0, [])
  // The order in which trying every combination produced them (fewer enzymes first, then by position
  // in the enzyme list): the sort below is stable, so equal digests keep this order in the shortlist.
  found.sort((a, b) => {
    if (a.at.length !== b.at.length) return a.at.length - b.at.length
    for (let k = 0; k < a.at.length; k++) if (a.at[k] !== b.at[k]) return a.at[k] - b.at[k]
    return 0
  })
  const results: DigestCombo[] = found.map((f) => f.r)
  // Fewest enzymes first, then the quality key — the one shared order (compareDigestQuality), so
  // this window and the comparator cannot drift apart. The largest fragment is computed ONCE per
  // combination rather than inside the comparison, which runs O(n log n) times.
  const ranked = results
    .map((r) => ({
      r,
      q: {
        enzymeCount: r.enzymes.length,
        largestFragment: Math.max(...r.fragments),
        score: r.score,
        ...bandSeparation(r.fragments),
        margin: worstBandMargin(r.fragments)?.margin ?? 0,
      },
    }))
    .sort((a, b) => compareDigestQuality(a.q, b.q, opts.preferShort))
  const seen: string[] = []
  const unique: DigestCombo[] = []
  for (const { r } of ranked) {
    const key = r.fragments.join(',')
    if (!seen.includes(key)) {
      seen.push(key)
      unique.push(r)
    }
    if (unique.length >= opts.topN) break
  }
  return unique
}

/** Cut positions (top-strand snip) per enzyme, via OVE's own cut algorithm. */
export function cutPositionsByEnzyme(
  sequence: string,
  circular: boolean,
  enzymeDefs: Enzyme[],
): Record<string, number[]> {
  // Through the shared cut-site cache (issue #150): served from the construct's cached universe
  // when the background scan has run, instead of a fresh scan per window.
  const full = (seq: string, circ: boolean, enz: EnzymeDef[]) =>
    getCutsitesFromSequence(seq, circ, enz as never) as unknown as CutsitesByName
  const byName = (sharedCutsites(sequence, !!circular, enzymeDefs as unknown as EnzymeDef[], full) ?? {}) as unknown as Record<string, RawCut[]>
  const out: Record<string, number[]> = {}
  for (const [name, cuts] of Object.entries(byName)) {
    // A cut of a circle reported at the length itself IS the origin (`enzymes/cutPosition.ts`): the fragment maths coped, the number shown did not.
    out[name] = cutPositionsIn(cuts.map((c) => c.topSnipPosition).filter((p) => typeof p === 'number'), sequence.length, !!circular)
  }
  return out
}

export interface DigestResult {
  seqLen: number
  combos: DigestCombo[]
  /** enzymes that cut at least once (the search universe actually used). */
  cutters: string[]
}

/** Full plan: compute cuts for the enzyme universe, then find the best diagnostic combos. */
export function planDigest(
  sequence: string,
  circular: boolean,
  enzymeDefs: Enzyme[],
  opts: DigestOptions = DEFAULT_DIGEST_OPTIONS,
): DigestResult {
  const positions = cutPositionsByEnzyme(sequence, circular, enzymeDefs)
  const cutters = Object.keys(positions).filter((e) => positions[e].length > 0)
  const combos = findBestDigests(positions, sequence.length, opts, circular)
  return { seqLen: sequence.length, combos, cutters }
}
