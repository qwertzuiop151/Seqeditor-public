// The ranking key of the digest planner (2026-08-28), and the failure that replaced the old one.
//
// The real top ten for pDC011 (kit enzymes, "Prefer small fragments" OFF) was:
//   1. EheI    4856, 6040          evenness 0.013
//   ...
//   8. NdeI    1682, 2490, 6724    evenness 0.073
// — six two-band patterns whose bands sit within a tenth of the gel of each other, ranked above the
// three-band pattern judged much better. Not a bug in the code: evenness is a coefficient of
// variation over log sizes, so it is asking whether the fragments are SIMILAR SIZES, and for two
// bands it is happiest when they are identical, i.e. when they run in one place.
import { describe, it, expect } from 'vitest'
import { bandSeparation, closestBandPair, worstBandMargin, laneX, RESOLVED_GAP, MIN_VISIBLE_BP } from './gelModel'
import { evennessScore, compareDigestBands, type DigestQuality } from './digestModel'

const quality = (fragments: number[]): DigestQuality => ({
  enzymeCount: 1,
  largestFragment: Math.max(...fragments),
  score: evennessScore(fragments),
  ...bandSeparation(fragments),
  margin: worstBandMargin(fragments)?.margin ?? 0,
})

describe('why evenness had to go', () => {
  it('scores two fragments of EQUAL size as perfect — one band on the gel', () => {
    expect(evennessScore([5448, 5448])).toBe(0)
    expect(bandSeparation([5448, 5448]).closest).toBe(0)
  })

  it('and rated the rejected digest better than the preferred one', () => {
    expect(evennessScore([4856, 6040])).toBeLessThan(evennessScore([1682, 2490, 6724]))
  })
})

describe('bandSeparation', () => {
  it('now ranks the preferred pattern above the rejected one', () => {
    const nde = quality([1682, 2490, 6724])
    const ehe = quality([4856, 6040])
    expect(compareDigestBands(nde, ehe, false)).toBeLessThan(0) // negative = NdeI first
  })

  // INVERTED on 2026-08-28, hours after it was written, with the requirement it belonged to
  //. It asserted that the uncut plasmid counts as a band. The objection: why include uncut
  // plasmid? Because a COMPLETE digest leaves none in the lane, and uncut plasmid is supercoiled
  // and would not run at its linear size anyway. Both reasons are right, and the crowding it
  // was meant to model is already in the scale (laneX clamps at MAX_VISIBLE_BP).
  it('does NOT know the construct length, and does not want to', () => {
    // Two fragments, one of them nearly the size of pDC011: on a real gel that is two clear bands.
    const nearFullLength = bandSeparation([950, 9946])
    expect(nearFullLength.resolved).toBe(1)
    expect(nearFullLength.closest).toBeGreaterThan(0.4)
    // …and the same pattern judged the same way whatever construct it came from — there is no
    // parameter left to pass one.
    expect(bandSeparation([950, 9946])).toEqual(bandSeparation([950, 9946]))
  })

  it('keeps an over-large fragment at the well, where two of them collapse into one', () => {
    // Past MAX_VISIBLE_BP everything piles up, so two such fragments land on the same spot: that is
    // the crowding the uncut band was wrongly invented to model, and the scale already has it.
    expect(bandSeparation([10398, 12000]).closest).toBe(0)
    // One of them alone is still a band, and still far from a small one — it is not dropped.
    expect(bandSeparation([498, 10398]).closest).toBeGreaterThan(RESOLVED_GAP)
  })

  it('DOES drop a fragment that runs off the bottom', () => {
    const tiny = MIN_VISIBLE_BP - 1
    expect(bandSeparation([tiny, 3000])).toEqual(bandSeparation([3000]))
  })

  it('measures distance where bands LAND, not as a size ratio', () => {
    // 60 -> 90 bp is +50% and both run off the bottom; 3000 -> 4000 is +33% and clearly visible.
    expect(bandSeparation([60, 90]).resolved).toBe(0)
    expect(bandSeparation([3000, 4000]).closest).toBeCloseTo(
      Math.abs(laneX(3000) - laneX(4000)),
      6,
    )
  })

  // THE RULE SINCE 2026-08-28, chosen from five candidates rendered as gels over five plasmids
  // ("Widest closest pair is by far the best"): the tightest pair decides, and band count does NOT
  // lead. This block used to assert the opposite — count first — and it kept passing after the rule
  // changed, for a different reason than its name gave, which is how a stale assertion survives its
  // requirement. Rewritten rather than deleted.
  it('the tightest pair decides, even against a pattern with more bands', () => {
    // FOUR bands, two of which crowd (500 and 700 land 0.073 apart) against THREE whose tightest
    // pair is 0.085. Count would pick the first; the chosen rule picks the second.
    const four = quality([500, 700, 2000, 5000])
    const three = quality([1682, 2490, 6724])
    expect(closestBandPair([500, 700, 2000, 5000])!.gap).toBeLessThan(
      closestBandPair([1682, 2490, 6724])!.gap,
    )
    expect(four.resolved).toBeGreaterThan(three.resolved) // more bands ARE told apart
    expect(compareDigestBands(three, four, false)).toBeLessThan(0) // and it still loses
  })

  it('but a pattern with more bands AND a wider closest pair rightly wins', () => {
    // PfoI on pDC011, which this rule puts first. Worth pinning, because the test above reads like
    // "fewer bands are better" and the first version of it wrongly used PfoI as the crowded example:
    // its tightest pair is 0.125, WIDER than the three-band pattern's 0.085. It is not a case of the
    // rule tolerating a crowded gel — it is a genuinely better one.
    const pfoI = quality([251, 456, 1421, 3134, 5634])
    const three = quality([1682, 2490, 6724])
    expect(pfoI.closest).toBeGreaterThan(three.closest)
    expect(compareDigestBands(pfoI, three, false)).toBeLessThan(0)
  })

  it('and a wider closest pair wins even with FEWER bands', () => {
    // NOT [2726, 8170], which the first version of this test used on the strength of a table whose
    // gaps excluded the uncut band: 8170 sits 0.044 from the well, so its tightest pair is WORSE
    // than the three-band pattern's. Two bands both clear of the well and of each other:
    const two = quality([1000, 4000])
    const three = quality([1682, 2490, 6724])
    expect(two.closest).toBeGreaterThan(three.closest)
    expect(compareDigestBands(two, three, false)).toBeLessThan(0)
  })

  it('an average could not do this — one wide gap carries a tight pair', () => {
    // NOT [201, 2726, 7969], which the first version used: that example only looked bad while the
    // uncut plasmid was counted as a band, and without it those three are genuinely well spread.
    // A real case for the point: two bands almost on top of each other, rescued by one huge gap.
    const oneHugeGap = [1000, 1100, 9000] // closest pair 0.021, mean gap 0.239
    const even = [1682, 2490, 6724] //        closest pair 0.085, mean gap 0.150
    const meanGap = (f: number[]) => {
      const xs = f.map(laneX).sort((a, b) => a - b)
      const g = xs.slice(1).map((x, i) => x - xs[i])
      return g.reduce((a, b) => a + b, 0) / g.length
    }
    expect(meanGap(oneHugeGap)).toBeGreaterThan(meanGap(even)) // the average prefers it
    expect(compareDigestBands(quality(even), quality(oneHugeGap), false)).toBeLessThan(0) // we do not
  })

  it('names the closest pair, so the row can say where the pattern would fail first', () => {
    const inside = closestBandPair([1682, 2490, 6724])!
    expect([inside.lower, inside.upper]).toEqual([1682, 2490])
    // Sizes, not lane fractions, and the larger of the two is `upper` (nearer the well).
    expect(inside.upper).toBeGreaterThan(inside.lower)
    expect(closestBandPair([3000])).toBeNull() // one band has no pair
  })

  it('a smear cannot win on count — bands packed together are not resolved', () => {
    const smear = quality([300, 330, 360, 400, 440, 480, 530, 580])
    expect(smear.resolved).toBeLessThan(smear.largestFragment > 0 ? 8 : 0)
    expect(compareDigestBands(quality([1682, 2490, 6724]), smear, false)).toBeLessThan(0)
  })

  it('leaves the preferShort branch alone — that order was chosen and stays', () => {
    const big = quality([1682, 2490, 6724])
    const small = quality([4856, 6040])
    expect(compareDigestBands(big, small, true)).toBeGreaterThan(0) // smallest largest band first
  })
})

// THE CHOSEN RULE (2026-08-28): the pattern is judged by its worst band, over every way a band can
// fail to be read. Brightness is deliberately NOT one of them.
describe('worstBandMargin — the ranking key', () => {
  it('a band at the well limits a pattern even with no neighbour near it', () => {
    const w = worstBandMargin([950, 9946])!
    expect(w.reason).toBe('well')
    expect(w.bp).toBe(9946)
    // The widest-closest-pair key, which this replaced, saw nothing wrong here: one gap, 0.51 wide.
    expect(bandSeparation([950, 9946]).closest).toBeGreaterThan(0.4)
  })

  it('and so does one about to run off the bottom', () => {
    const w = worstBandMargin([120, 3000, 6000])!
    expect(w.reason).toBe('bottom')
    expect(w.bp).toBe(120)
  })

  it('crowding still counts, and names both bands', () => {
    const w = worstBandMargin([1682, 2490, 6724])!
    expect(w.reason).toBe('crowded')
    expect([w.bp, w.other].sort((a, b) => a! - b!)).toEqual([1682, 2490])
  })

  it('BRIGHTNESS IS NOT A CRITERION (too faint is no criterion)', () => {
    // 251 bp beside 5634 bp is ~4 % as bright, and must still rank on geometry alone. PfoI on
    // pDC011 is the case: it is the top pick, and a brightness term is what would have sunk it.
    const pfoI = worstBandMargin([251, 456, 1421, 3134, 5634])!
    expect(pfoI.margin).toBeGreaterThan(worstBandMargin([1682, 2490, 6724])!.margin)
  })

  it('needs two usable bands to mean anything', () => {
    expect(worstBandMargin([3000])).toBeNull()
    expect(worstBandMargin([50, 3000])).toBeNull() // 50 bp runs off the bottom and is not a band
  })
})

// The checkbox is OFF by default since 2026-08-28 ("actually its better without prefer small
// fragments"): it REPLACES the ranking rather than refining it.
describe('the shipped defaults', () => {
  it('do not prefer small fragments', async () => {
    const { DEFAULT_DIGEST_OPTIONS } = await import('./digestModel')
    expect(DEFAULT_DIGEST_OPTIONS.preferShort).toBe(false)
    expect(DEFAULT_DIGEST_OPTIONS.minFrags).toBe(3)
  })
})
