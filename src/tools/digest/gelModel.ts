// WHERE A FRAGMENT LANDS ON A GEL, and what that means for reading it — the one model behind every
// "would you SEE that" question in the app (the digest planner, the manual digest, the comparator,
// the PCR check, the drawn gel).
//
// It used to live in `comparator.ts`. It moved down here on 2026-08-28 when the PLANNER's ranking
// key became a separation measured on the gel (`bandSeparation`): `comparator.ts` imports
// `digestModel.ts`, so anything both of them need has to sit below both. Nothing changed but the
// file — `comparator.ts` re-exports all of it, so every existing import still resolves.

/** Fragment sizes as every digest window LISTS them: largest first, the order the bands stand on
 *  the gel from the well down (2026-10-11: from large to small, in every digest
 *  window). Display only; the models keep their own order. Returns a copy. */
export function bandsLargestFirst(fragments: readonly number[]): number[] {
  return [...fragments].sort((a, b) => b - a)
}

/** Fragments below this run off the bottom of an ordinary gel / do not stain. */
export const MIN_VISIBLE_BP = 100
/** Above this everything piles up in the compressed smear near the well and stops separating. */
export const MAX_VISIBLE_BP = 10000
/** Two bands are separable when they land at least this far apart (~2 mm on a 10 cm gel). */
export const GEL_RESOLUTION = 0.02

/**
 * A gap below which two neighbouring bands are not worth calling two bands. Deliberately far above
 * `GEL_RESOLUTION`, which is where two bands merge: this asks the stronger question of whether a
 * pattern READS as several bands, not whether a densitometer could separate them.
 *
 * The exact value is not load-bearing — measured on pDC011 the shortlist comes out in the same
 * order at 0.05 and at 0.08 (dev/digest-ranking/pdc011-ranking-metrics.mjs).
 */
export const RESOLVED_GAP = 0.05

/** Where a fragment lands: 0 = at the well (largest), 1 = at the bottom (smallest). */
export function laneX(bp: number): number {
  const size = Math.min(MAX_VISIBLE_BP, Math.max(MIN_VISIBLE_BP, bp))
  return (Math.log10(MAX_VISIBLE_BP) - Math.log10(size)) / (Math.log10(MAX_VISIBLE_BP) - Math.log10(MIN_VISIBLE_BP))
}

/** Is this fragment on the gel at all? A band nobody can see cannot tell two plasmids apart. */
export function isVisibleBand(bp: number): boolean {
  return bp >= MIN_VISIBLE_BP && bp <= MAX_VISIBLE_BP
}

/**
 * HOW MUCH A GEL OF THIS DIGEST ACTUALLY TELLS YOU: how many neighbouring pairs stand far enough
 * apart to read as separate bands, and how close the closest pair is. Measured where the bands LAND
 * (`laneX`), never as a ratio of their sizes.
 *
 * THE UNCUT PLASMID IS NOT A BAND HERE, and briefly was (2026-08-28, removed the same day:
 * why include uncut plasmid?). Two reasons:
 *   · a COMPLETE digest leaves no uncut plasmid in the lane, so counting one measures a band that
 *     is not on the gel;
 *   · uncut plasmid is supercoiled and does not run at its linear size anyway, so `laneX(seqLen)`
 *     was not even the right place for the band that is not there.
 * What that term was there to catch — big fragments crowding near the well — the SCALE already
 * does: `laneX` clamps at MAX_VISIBLE_BP, so two fragments past it land on the same spot and score
 * a gap of zero. The clamp is physics; the uncut band was a second, wrong model of the same thing.
 *
 * A FRAGMENT TOO LARGE TO RESOLVE IS STILL NOT ABSENT — it piles up at the well and is drawn there,
 * so the filter below is one-sided on purpose and is NOT `isVisibleBand`: only fragments running off
 * the BOTTOM disappear.
 *
 * This replaced `evennessScore` as the ranking key (2026-08-28). Evenness is a coefficient of
 * variation over log sizes, so for TWO bands it is minimised when the two sizes are EQUAL — the best
 * possible score, 0.0000, belongs to a digest whose two fragments run in the same place and show one
 * band. Measured against the real pDC011 list, which this reproduced row for row: the top six
 * were all two-band patterns between 4200 and 6700 bp (EheI 4856 + 6040 first, evenness 0.013),
 * while the three-band NdeI pattern judged much better sat eighth. Evenness was answering "are
 * the fragments similar sizes"; the question is "can they be told apart".
 */
export function bandSeparation(fragments: number[]): { resolved: number; closest: number } {
  const xs = fragments.filter((f) => f >= MIN_VISIBLE_BP).map(laneX).sort((a, b) => a - b)
  let resolved = 0
  let closest = Infinity
  for (let i = 1; i < xs.length; i++) {
    const gap = xs[i] - xs[i - 1]
    if (gap >= RESOLVED_GAP) resolved++
    closest = Math.min(closest, gap)
  }
  return { resolved, closest: closest === Infinity ? 0 : closest }
}

/**
 * WHICH TWO BANDS SIT CLOSEST, in sizes rather than in lane fractions — the pair that decides the
 * ranking, so it is the pair worth naming on the row. `upper` is the one nearer the
 * well.
 *
 * Chosen as the ranking key on 2026-08-28, from five candidates rendered as real gels
 * over five plasmids ("Widest closest pair is by far the best"). The rule is the one the plasmid
 * comparator already follows for telling constructs apart: a pattern is only as readable as its
 * tightest pair, so the WORST pair decides rather than an average, which any one lucky wide gap can
 * carry (the average-distance candidate ranked a pattern with a 201 bp band first for exactly that
 * reason).
 */
export function closestBandPair(
  fragments: number[],
): { gap: number; lower: number; upper: number } | null {
  const items = fragments
    .filter((f) => f >= MIN_VISIBLE_BP)
    .map((f) => ({ bp: f, x: laneX(f) }))
    .sort((a, b) => a.x - b.x)
  if (items.length < 2) return null
  let best: { gap: number; lower: number; upper: number } | null = null
  for (let i = 1; i < items.length; i++) {
    const gap = items[i].x - items[i - 1].x
    if (best === null || gap < best.gap) {
      // Sorted by lane position: index i-1 is nearer the well (the LARGER fragment).
      best = { gap, lower: items[i].bp, upper: items[i - 1].bp }
    }
  }
  return best
}

/** What limits a pattern's worst band: a neighbour too close, the well, or the bottom of the gel. */
export type BandLimit = 'crowded' | 'well' | 'bottom'

/**
 * THE RANKING KEY (chosen on 2026-08-28 from two rounds of candidates rendered as real
 * gels over five plasmids: d, without the faintness criterion).
 *
 * Every band is scored on all the ways it can fail to be read, and the PATTERN is judged by its
 * worst band — one rule instead of a window plus a spacing term plus a size cap:
 *   · a neighbour too close on either side (the gap in lane fractions),
 *   · how far it sits from the WELL, where everything large piles up together,
 *   · how far it is from the BOTTOM, where small fragments run off.
 * All three are distances along the same lane, so they compare directly and the smallest one is the
 * pattern's weakest point. Maximising it is the "worst case decides" rule the plasmid comparator
 * already uses for telling constructs apart.
 *
 * BRIGHTNESS IS NOT ONE OF THEM. The candidate that won also scored each band by its intensity
 * (a gel stains along the DNA, so a 288 bp band beside an 8791 bp one is ~3 % as bright) and
 * that term was struck out: a faint band is still a band you can see and load more of. Removing
 * it brings small fragments back into the top picks, which is the intended consequence, not a
 * regression — 251 and 327 bp bands are now ordinary members of a good pattern.
 *
 * Returns the margin AND the band that sets it, so the row can say where the pattern would fail
 * first rather than printing a number nobody can act on. `null` for fewer than two
 * usable bands, where "the worst pair" means nothing.
 */
export function worstBandMargin(
  fragments: number[],
): { margin: number; bp: number; reason: BandLimit; other?: number } | null {
  const bands = fragments.filter((f) => f >= MIN_VISIBLE_BP).sort((a, b) => laneX(a) - laneX(b))
  if (bands.length < 2) return null
  let best: { margin: number; bp: number; reason: BandLimit; other?: number } | null = null
  bands.forEach((bp, i) => {
    const x = laneX(bp)
    const candidates: { margin: number; reason: BandLimit; other?: number }[] = [
      { margin: x, reason: 'well' },
      { margin: 1 - x, reason: 'bottom' },
    ]
    if (i > 0) candidates.push({ margin: x - laneX(bands[i - 1]), reason: 'crowded', other: bands[i - 1] })
    if (i < bands.length - 1) candidates.push({ margin: laneX(bands[i + 1]) - x, reason: 'crowded', other: bands[i + 1] })
    for (const c of candidates) {
      if (best === null || c.margin < best.margin) best = { margin: c.margin, bp, reason: c.reason, other: c.other }
    }
  })
  return best
}
