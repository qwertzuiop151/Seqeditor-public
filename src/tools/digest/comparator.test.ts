import { describe, it, expect } from 'vitest'
import {
  classifyEnzyme,
  gelDiffScore,
  hiddenBandCount,
  laneCompromise,
  resolvePickedPlasmids,
  sortByDigestQuality,
  sortCompareCombos,
  type PlasmidInput,
  type CompareCombo,
} from './comparator'
import { bandSeparation, worstBandMargin } from './gelModel'
import { DEFAULT_DIGEST_OPTIONS } from './digestModel'

const combo = (enzymes: string[], fragSets: number[][], score = 0): CompareCombo => ({
  enzymes,
  fragSets,
  diff: gelDiffScore(fragSets),
  quality: {
    enzymeCount: enzymes.length,
    largestFragment: Math.max(...fragSets.flat()),
    score,
    // The separation of the WORST lane, the same rule compareDigests applies (2026-08-28).
    ...fragSets
      .map((f) => bandSeparation(f))
      .reduce((a, b) => (b.resolved < a.resolved || (b.resolved === a.resolved && b.closest < a.closest) ? b : a)),
    margin: Math.min(...fragSets.map((f) => worstBandMargin(f)?.margin ?? 0)),
  },
  compromise: fragSets.map(laneCompromise),
})

describe('sortCompareCombos (fewest enzymes first, then what a gel shows)', () => {

  it('ranks a single enzyme ABOVE a 2-enzyme combo even if the double distinguishes better', () => {
    const single = combo(['A'], [[3000, 500], [3000, 700]]) // 1 visible difference
    const double = combo(['A', 'B'], [[3000, 500], [1000, 700]]) // 2 visible differences
    const out = sortCompareCombos([double, single], false)
    expect(out.map((c) => c.enzymes.join('+'))).toEqual(['A', 'A+B'])
  })

  it('within the same enzyme count, MOST visible differences first (issue #75)', () => {
    const one = combo(['A'], [[3000, 500], [3000, 700]])
    const two = combo(['B'], [[3000, 500], [1800, 700]])
    expect(sortCompareCombos([one, two], false).map((c) => c.enzymes[0])).toEqual(['B', 'A'])
  })

  it('and on equal counts, the more OBVIOUS difference wins', () => {
    const subtle = combo(['A'], [[3000, 1000], [3000, 1210]]) // one shift, just resolvable
    const stark = combo(['B'], [[3000, 1000], [3000, 4000]]) // one shift, unmistakable
    expect(sortCompareCombos([subtle, stark], false).map((c) => c.enzymes[0])).toEqual(['B', 'A'])
  })
})

// Issue #85. The shortlist is SELECTED above by what a gel shows; this is the order it is then
// PRESENTED in, and it is the Optimal digest window's order — the same checkbox in the same shared
// settings row now means the same thing in both windows.
describe('sortByDigestQuality (the planner order, applied within the shortlist)', () => {
  it('with "prefer small fragments", the smallest largest band comes first', () => {
    const big = combo(['A'], [[6000, 500], [6000, 900]])
    const small = combo(['B'], [[2000, 500], [2000, 900]])
    expect(sortByDigestQuality([big, small], true).map((c) => c.enzymes[0])).toEqual(['B', 'A'])
  })

  // REWRITTEN 2026-08-28 with the key it describes: without the checkbox the order is no
  // longer the evenness score but the WIDEST CLOSEST PAIR, so a pattern whose two bands sit far
  // apart on the gel now wins over one whose sizes are merely similar. The old fixture asserted the
  // opposite and was passing on a rule that had been replaced.
  it('without it, the pattern whose closest two bands sit furthest apart comes first', () => {
    const farApart = combo(['A'], [[6000, 500]], 0.9) // "uneven" sizes, but two unmistakable bands
    const crowded = combo(['B'], [[3000, 2000]], 0.1) // "even" sizes, and they nearly co-migrate
    expect(sortByDigestQuality([crowded, farApart], false).map((c) => c.enzymes[0])).toEqual(['A', 'B'])
    // ...and the other way round with the checkbox on, which still ranks by the smallest largest band.
    expect(sortByDigestQuality([crowded, farApart], true).map((c) => c.enzymes[0])).toEqual(['B', 'A'])
  })

  // INVERTED on 2026-08-01 with the requirement it belonged to, not deleted. It
  // used to assert that fewest enzymes outrank a better band pattern here, which is what made the
  // list look untouched: a two-enzyme combination could never rise above a one-enzyme one, so only
  // neighbours within each block moved. The enzyme-count tier lives in the PLANNER's order
  // (compareDigestQuality) and in the SELECTION (sortCompareCombos) - never in this one.
  it('the enzyme count does NOT tier this order — all ten are one flat list, smallest first', () => {
    const single = combo(['A'], [[6000, 500], [6000, 900]])
    const double = combo(['A', 'B'], [[2000, 500], [2000, 900]])
    expect(sortByDigestQuality([single, double], true).map((c) => c.enzymes.join('+'))).toEqual(['A+B', 'A'])
  })

  it('a full shortlist comes out monotonically ascending by largest band', () => {
    const shortlist = [
      combo(['A'], [[9000, 500]]),
      combo(['B', 'C'], [[1500, 400]]),
      combo(['D'], [[4000, 600]]),
      combo(['E', 'F'], [[800, 300]]),
      combo(['G'], [[6000, 700]]),
    ]
    const largest = sortByDigestQuality(shortlist, true).map((c) => c.quality.largestFragment)
    expect(largest).toEqual([800, 1500, 4000, 6000, 9000])
    // Every step goes up: no block boundary interrupts it anywhere.
    expect(largest.every((v, i) => i === 0 || v >= largest[i - 1])).toBe(true)
  })

  it('does NOT re-select: it only reorders what it is given', () => {
    const a = combo(['A'], [[6000, 500], [6000, 900]])
    const b = combo(['B'], [[2000, 500], [2000, 900]])
    const out = sortByDigestQuality([a, b], true)
    expect(out).toHaveLength(2)
    expect(new Set(out.map((c) => c.enzymes[0]))).toEqual(new Set(['A', 'B']))
  })

  it('the two steps disagree on purpose — the best discriminator need not be shown first', () => {
    // A tells the plasmids apart best (two visible differences); B has the smaller largest band.
    const bestDiscriminator = combo(['A'], [[6000, 3000, 500], [6000, 2000, 900]])
    const smallestBands = combo(['B'], [[2000, 500], [2000, 900]])
    const pool = [smallestBands, bestDiscriminator]
    expect(sortCompareCombos([...pool], true)[0].enzymes[0]).toBe('A') // selection: discriminability
    expect(sortByDigestQuality([...pool], true)[0].enzymes[0]).toBe('B') // display: the planner order
  })
})

const row = (cuts: number, fragments: number[]) => ({ cuts, fragments })

describe('resolvePickedPlasmids (FB-45 selection)', () => {
  const p = (title: string): PlasmidInput => ({ title, sequence: 'ATGC', circular: true })
  const a = p('A'), b = p('B'), c = p('C')

  it('nothing checked, nothing added → empty (default is no selection)', () => {
    expect(resolvePickedPlasmids([a, b, c], new Set(), [])).toEqual([])
  })
  it('keeps only checked open candidates, in candidate order', () => {
    expect(resolvePickedPlasmids([a, b, c], new Set(['C', 'A']), []).map((x) => x.title)).toEqual(['A', 'C'])
  })
  it('appends folder-added after checked, de-duped by title (open wins)', () => {
    const addedC = { title: 'C', sequence: 'TTTT', circular: false }
    const out = resolvePickedPlasmids([a, b, c], new Set(['C']), [addedC, p('Z')])
    expect(out.map((x) => x.title)).toEqual(['C', 'Z']) // C not added twice
    expect(out[0].sequence).toBe('ATGC') // the open C, not the folder duplicate
  })
  it('compares two plasmids that are BOTH not open (only folder-added)', () => {
    expect(resolvePickedPlasmids([a], new Set(), [p('X'), p('Y')]).map((x) => x.title)).toEqual(['X', 'Y'])
  })

  // issue #100, found on the live app: two windows can carry the SAME title ("Untitled sequence"),
  // and while the selection was keyed on the title the second one could not be picked at all — it
  // was swallowed as a duplicate of the first. Identity for picking is the window (`key`); the
  // title is only what is shown.
  it('tells two windows of the same NAME apart by their key', () => {
    const w1: PlasmidInput = { key: 'doc-1', title: 'Untitled sequence', sequence: 'AAAA', circular: true }
    const w2: PlasmidInput = { key: 'doc-2', title: 'Untitled sequence', sequence: 'TTTT', circular: true }
    const out = resolvePickedPlasmids([w1, w2], new Set(['doc-1', 'doc-2']), [])
    expect(out.map((x) => x.sequence)).toEqual(['AAAA', 'TTTT'])
    // …and ticking one of them selects THAT one, not whichever came first.
    expect(resolvePickedPlasmids([w1, w2], new Set(['doc-2']), [])[0].sequence).toBe('TTTT')
  })

  it('still de-dupes a folder-added plasmid against the open window holding the same file', () => {
    // The window carries a key, the folder-added copy has only its file name — so a name match is
    // what identifies them here, and it holds because an open construct's title IS its file name.
    // Losing this to the key change would have put the same plasmid in two lanes of one gel.
    const open: PlasmidInput = { key: 'doc-7', title: 'pDC131.gb', sequence: 'ATGC', circular: true }
    const fromFolder: PlasmidInput = { title: 'pDC131.gb', sequence: 'TTTT', circular: false }
    const out = resolvePickedPlasmids([open], new Set(['doc-7']), [fromFolder])
    expect(out).toHaveLength(1)
    expect(out[0].sequence).toBe('ATGC') // the OPEN one wins — it is the one being worked on
  })
})

describe('classifyEnzyme', () => {
  it('absent: cuts some plasmids but not others', () => {
    expect(classifyEnzyme([row(1, [1000]), row(0, [])])).toBe('absent')
  })
  it('count: cuts all but a different number of times', () => {
    expect(classifyEnzyme([row(1, [1000]), row(2, [400, 600])])).toBe('count')
  })
  it('size: same cut count, different fragment sizes', () => {
    expect(classifyEnzyme([row(2, [400, 600]), row(2, [300, 700])])).toBe('size')
  })
  it('same: identical patterns', () => {
    expect(classifyEnzyme([row(2, [400, 600]), row(2, [400, 600])])).toBe('same')
  })
})

// Issue #75. These cases replace the ones that pinned the SUM-OF-LOG-DISTANCES scoring; the scoring
// was deliberately changed, so its assertions were rewritten with it rather than deleted (project
// A project rule). The variant was chosen on 2026-07-28 from five rendered as gels side by side.
describe('gelDiffScore — how many differences a GEL would show', () => {
  it('identical patterns: nothing to see', () => {
    const d = gelDiffScore([[400, 600], [400, 600]])
    expect(d.worstCount).toBe(0)
    expect(d.hasBlindPair).toBe(true)
  })

  it('a band that is present in one lane and absent in the other is the clearest difference there is', () => {
    const d = gelDiffScore([[500], [400, 600]])
    expect(d.worstCount).toBeGreaterThan(0)
    expect(d.worstClearest).toBe(1)
  })

  it('THE FIX: many sub-resolution shifts do not add up to a difference', () => {
    // Eight bands, each 3% bigger — the case the old scoring ranked above a clearly readable digest.
    const a = [1400, 1200, 1000, 900, 800, 700, 600, 400]
    const b = [1442, 1236, 1030, 927, 824, 721, 618, 412]
    expect(gelDiffScore([a, b]).worstCount).toBe(0)
    // while ONE band moving from 1.0 to 1.2 kb does count
    expect(gelDiffScore([[3500, 2500, 1000], [3500, 2500, 1210]]).worstCount).toBe(1)
  })

  it('THE OTHER FIX: a big PERCENTAGE change in fragments nobody can see is not a difference', () => {
    // 60 -> 90 bp is +50%, and neither band is ever on the gel.
    expect(gelDiffScore([[3500, 3440, 60], [3500, 3620, 90]]).worstCount).toBe(0)
  })

  it('with three plasmids the WORST pair decides — separating two of three is not enough', () => {
    const p1 = [3000, 1000]
    const p2 = [3000, 2000] // clearly different from p1
    const p3 = [3000, 2010] // but indistinguishable from p2
    const d = gelDiffScore([p1, p2, p3])
    expect(d.worstCount).toBe(0)
    expect(d.hasBlindPair).toBe(true)
    expect(d.totalCount).toBeGreaterThan(0) // the other pairs DO differ — which is exactly the trap
  })

  it('bug #7: a 0-length fragment yields finite numbers, never crashes', () => {
    // Regression for the Comparative-Digest freeze (the old scorer hit log10(0) = -Infinity here).
    for (const sets of [[[0, 100], [50, 100]], [[0], [0]], [[], []]]) {
      const d = gelDiffScore(sets)
      expect(Number.isFinite(d.worstCount)).toBe(true)
      expect(Number.isFinite(d.worstClearest)).toBe(true)
    }
  })
})

// 2026-07-28: "two of these plasmids would look identical on the gel THEN WHY ARE THEY ON
// THE LIST". They are not, any more. This is the guard, because the previous behaviour was a
// deliberate choice (show them so "nothing works" is visible) and would otherwise come back.
describe('compareDigests only lists digests that actually tell the plasmids apart', () => {
  // Two plasmids differing by a single base: no enzyme can distinguish them, so nothing may be
  // proposed — and the count of what was dropped is reported instead.
  const seq = 'GAATTC' + 'A'.repeat(900) + 'GGATCC' + 'T'.repeat(900)
  const a: PlasmidInput = { title: 'A', sequence: seq, circular: true }
  const b: PlasmidInput = { title: 'B', sequence: seq, circular: true }

  it('proposes nothing at all for two identical plasmids', async () => {
    const { compareDigests } = await import('./comparator')
    const { getAllEnzymeDefs } = await import('../../enzymes/enzymeData')
    const res = compareDigests([a, b], getAllEnzymeDefs())
    expect(res.combos).toEqual([])
    // `indistinguishable` is 0 here, and that is correct rather than a miscount: with no
    // discriminating enzyme at all nothing is ever enumerated, so there is nothing to drop. The
    // counter reports combinations that were BUILT and then found blind.
    expect(res.indistinguishable).toBe(0)
  })

  // Issue #85 at the level the user sees it: not "the sort function sorts", but "the list that comes
  // out of compareDigests is in order". The mixed-enzyme-count assertion is what gives this teeth —
  // with the old count tier the list was still ascending WITHIN each block, so a check that only
  // looked at monotonicity could have passed on a list that was reported as barely re-sorted.
  // REWRITTEN 2026-08-28 with the default it depends on: "Prefer small fragments" is now
  // OFF by default, so the shipped order is the weakest-point ranking and no longer ascending by
  // largest band. The POINT of the test is unchanged and is what is still asserted — ONE flat list
  // with 1- and 2-enzyme combinations interleaved, no count tier — plus the checkbox's own order,
  // which is now passed explicitly because it is no longer what the defaults do.
  it('returns ONE flat monotonic shortlist, with 1- and 2-enzyme combinations interleaved', async () => {
    const { compareDigests } = await import('./comparator')
    const { getAllEnzymeDefs } = await import('../../enzymes/enzymeData')
    const filler = (n: number, unit: string) => unit.repeat(Math.ceil(n / unit.length)).slice(0, n)
    // EcoRI appears THREE times on purpose: on a circle n cuts give n fragments, and the shipped
    // floor is three bands (minFrags 3 since 2026-08-28), so without three sites there could be no
    // one-enzyme combination in the list at all and the interleaving could not be tested. Kept on
    // the SHIPPED defaults rather than passing minFrags: 2 here — a test that opts out of a default
    // stops noticing when the default moves, which is how this one came to need rewriting at all.
    const p1: PlasmidInput = {
      title: 'P1',
      sequence: 'GAATTC' + filler(500, 'ACGTTGCA') + 'GAATTC' + filler(700, 'GTCAACGT') +
        'GAATTC' + filler(1100, 'ACGATTGC') +
        'GGATCC' + filler(900, 'CAGTTGAC') + 'AAGCTT' + filler(400, 'TGCAACGT'),
      circular: true,
    }
    const p2: PlasmidInput = {
      title: 'P2',
      sequence: 'GAATTC' + filler(900, 'ACGTTGCA') + 'GAATTC' + filler(400, 'GTCAACGT') +
        'GAATTC' + filler(1500, 'ACGATTGC') +
        'GGATCC' + filler(600, 'CAGTTGAC') + 'AAGCTT' + filler(600, 'TGCAACGT'),
      circular: true,
    }
    const res = compareDigests([p1, p2], getAllEnzymeDefs())
    expect(res.combos.length).toBeGreaterThan(3)
    const counts = new Set(res.combos.map((c) => c.enzymes.length))
    expect(counts.size).toBeGreaterThan(1) // otherwise the tier could not have shown up either way
    // Descending by the shipped key: the weakest point of each pattern.
    const margins = res.combos.map((c) => c.quality.margin)
    expect(margins).toEqual([...margins].sort((a, b) => b - a))

    // ...and with the checkbox on, ascending by largest band, as it always did.
    const short = compareDigests([p1, p2], getAllEnzymeDefs(), { ...DEFAULT_DIGEST_OPTIONS, preferShort: true })
    const largest = short.combos.map((c) => c.quality.largestFragment)
    expect(largest).toEqual([...largest].sort((a, b) => a - b))
  })

  it('and no listed combination is ever a blind one', async () => {
    const { compareDigests } = await import('./comparator')
    const { getAllEnzymeDefs } = await import('../../enzymes/enzymeData')
    const c: PlasmidInput = { title: 'C', sequence: seq.slice(0, 1200), circular: true }
    const res = compareDigests([a, c], getAllEnzymeDefs())
    for (const combo of res.combos) expect(combo.diff.hasBlindPair).toBe(false)
  })
})

// 2026-08-12: "if a compare digest cannot spit out a result, then fall back to enzymes
// where there are overlapping bands etc. but which can still tell the two plasmids apart. That is
// the top priority — telling the plasmids apart. If two bands end up on top of each other then that
// is how it is."
//
// So the band settings are SUBORDINATE to discriminability. The guards below pin both directions,
// because each half can fail silently: a fallback that never triggers leaves the empty list that
// prompted this, and one that triggers too eagerly quietly repeals the settings while they are still
// satisfiable.
describe('compareDigests falls back past the band rules rather than answering nothing', () => {
  const filler = (n: number, unit: string) => unit.repeat(Math.ceil(n / unit.length)).slice(0, n)
  // TWO EQUAL FRAGMENTS in plasmid A — exactly the case `minDiff` throws out (ratio 0), and exactly
  // the case to keep. A gives 1000 + 1000, B gives 1000 + 1500, so a gel still tells
  // them apart: one lane has a band the other has not.
  const a: PlasmidInput = { title: 'A', sequence: 'GAATTC' + filler(994, 'ACGTTGCA') + 'GAATTC' + filler(994, 'GTCAACGT'), circular: true }
  const b: PlasmidInput = { title: 'B', sequence: 'GAATTC' + filler(994, 'ACGTTGCA') + 'GAATTC' + filler(1494, 'GTCAACGT'), circular: true }
  // Only EcoRI, so the measurement is about THIS pattern and cannot be rescued by some other enzyme
  // that happens to satisfy the rules — which would make the test pass without the fallback existing.
  const ecoRI = async () => (await import('../../enzymes/enzymeData')).getAllEnzymeDefs().filter((e) => e.name.toLowerCase() === 'ecori')

  it('offers the co-migrating digest when it is the only one that separates the plasmids', async () => {
    const { compareDigests } = await import('./comparator')
    const res = compareDigests([a, b], await ecoRI())
    expect(res.relaxed).toBe(true)
    expect(res.combos.length).toBe(1)
    expect(res.combos[0].fragSets).toEqual([[1000, 1000], [1000, 1500]])
    // Nothing was rejected in the END, so the header must not claim a rejection count.
    expect(res.rejected).toBe(0)
  })

  it('names the compromise instead of hiding it', async () => {
    const { compareDigests } = await import('./comparator')
    const res = compareDigests([a, b], await ecoRI())
    // Plasmid A's two 1000 bp fragments run as one band; B's lane has nothing to report.
    expect(res.combos[0].compromise[0].comigrating).toEqual([[1000, 1000]])
    expect(res.combos[0].compromise[1].comigrating).toEqual([])
    expect(res.combos[0].compromise.every((l) => l.invisible.length === 0)).toBe(true)
  })

  // Measured, not reasoned (dev/digest-fallback-shortlist.mjs): ranking the fallback on visible
  // differences alone offered a 21-band frequent-cutter smear first and put the readable 11-band
  // digest tenth of ten. Past the blind-pair gate every candidate already separates the plasmids, so
  // the remaining question is which is least damaged — accepting a cost is not seeking the largest
  // one. The tier exists ONLY in the fallback; in the strict pass the band rules already guarantee a
  // readable pattern, and issue #85 is the standing warning against tiers that shuffle neighbours.
  it('ranks the LEAST damaged fallback first, not the one with the most differences', () => {
    // Three 1000 bp fragments run as ONE band in both lanes (4 bands hidden), while three other
    // pairs differ visibly — the shape of the real case: many differences, unreadable lane.
    const smear = combo(['S', 'T'], [[1000, 1000, 1000, 900, 800, 700], [1000, 1000, 1000, 600, 500, 400]])
    const clean = combo(['U', 'V'], [[3000, 1200], [3000, 900]])
    expect(smear.diff.worstCount).toBeGreaterThan(clean.diff.worstCount) // the smear "wins" on differences
    expect(hiddenBandCount(smear)).toBeGreaterThan(hiddenBandCount(clean))
    // Fallback: least damaged leads. Strict: unchanged, most differences leads.
    expect(sortCompareCombos([smear, clean], true, true).map((c) => c.enzymes[0])).toEqual(['U', 'S'])
    expect(sortCompareCombos([clean, smear], true, false).map((c) => c.enzymes[0])).toEqual(['S', 'U'])
    // Same split for the DISPLAY order: `preferShort` alone prefers the smallest largest band, which
    // on a compromised pattern is the most-cut option — i.e. the smear.
    expect(sortByDigestQuality([clean, smear], true, true).map((c) => c.enzymes[0])).toEqual(['U', 'S'])
    expect(sortByDigestQuality([clean, smear], true, false).map((c) => c.enzymes[0])).toEqual(['S', 'U'])
  })

  it('does NOT relax while the band rules still have an answer', async () => {
    const { compareDigests } = await import('./comparator')
    const { getAllEnzymeDefs } = await import('../../enzymes/enzymeData')
    const p1: PlasmidInput = {
      title: 'P1',
      sequence: 'GAATTC' + filler(500, 'ACGTTGCA') + 'GAATTC' + filler(700, 'GTCAACGT') +
        'GGATCC' + filler(900, 'CAGTTGAC') + 'AAGCTT' + filler(400, 'TGCAACGT'),
      circular: true,
    }
    const p2: PlasmidInput = {
      title: 'P2',
      sequence: 'GAATTC' + filler(900, 'ACGTTGCA') + 'GAATTC' + filler(400, 'GTCAACGT') +
        'GGATCC' + filler(600, 'CAGTTGAC') + 'AAGCTT' + filler(600, 'TGCAACGT'),
      circular: true,
    }
    const res = compareDigests([p1, p2], getAllEnzymeDefs())
    expect(res.combos.length).toBeGreaterThan(0)
    expect(res.relaxed).toBe(false)
  })

  it('still answers nothing when nothing separates the plasmids — the fallback cannot invent one', async () => {
    const { compareDigests } = await import('./comparator')
    const res = compareDigests([a, { ...b, title: 'A copy', sequence: a.sequence }], await ecoRI())
    expect(res.combos).toEqual([])
    expect(res.relaxed).toBe(false)
    // REVISED 22.11.2026 (whole-app review): until then nothing was enumerated here, because a
    // combination without an enzyme that discriminates ALONE was skipped, and `rejected` was 0. That
    // skip hid real answers (two single cutters flanking a small insert), so every combination is
    // tried now: EcoRI is tried, fails the band rules (two equal fragments) and is counted; the
    // fallback then looks without the band rules and still finds nothing to tell the copies apart.
    expect(res.rejected).toBe(1)
  })
})

// Whole-app review 22.11.2026: a combination was only tried when one of its enzymes told the
// plasmids apart on its own. Two single cutters flanking a 300 bp insert each give 6000 against
// 6300 bp alone (within the 5 % tolerance: "same"); together they give 1000 against 1300 bp.
describe('compareDigests tries combinations of enzymes that each look the same alone', () => {
  const unit = 'ACGTTGCAAGTCCATGACTGACCTAGATCAGTCATTGACA' // holds neither GAATTC nor GGATCC
  const filler = (n: number) => unit.repeat(Math.ceil(n / unit.length)).slice(0, n)
  const A = `${filler(1000)}GAATTC${filler(994)}GGATCC${filler(3994)}` // 6000 bp, EcoRI at 1000, BamHI at 2000
  const withInsert = (n: number) => `${A.slice(0, 1500)}${filler(n)}${A.slice(1500)}`
  const two = async () => (await import('../../enzymes/enzymeData')).getAllEnzymeDefs().filter((e) => ['ecori', 'bamhi'].includes(e.name.toLowerCase()))
  const opts = { ...DEFAULT_DIGEST_OPTIONS, minFrags: 2 }

  it('lists the double digest for a 300 bp insert between the two sites', async () => {
    const { compareDigests } = await import('./comparator')
    const res = compareDigests([{ title: 'A', sequence: A, circular: true }, { title: 'B', sequence: withInsert(300), circular: true }], await two(), opts)
    expect(res.matrix.map((r) => r.reason)).toEqual(['same', 'same']) // neither enzyme discriminates alone
    expect(res.discriminating).toEqual([])
    expect(res.combos.map((c) => [...c.enzymes].sort().join('+'))).toEqual(['BamHI+EcoRI'])
    expect(res.combos[0].fragSets).toEqual([[1000, 5000], [1300, 5000]])
  })

  it('a 900 bp insert is found as before (control)', async () => {
    const { compareDigests } = await import('./comparator')
    const res = compareDigests([{ title: 'A', sequence: A, circular: true }, { title: 'B', sequence: withInsert(900), circular: true }], await two(), opts)
    expect(res.combos.map((c) => [...c.enzymes].sort().join('+'))).toContain('BamHI+EcoRI')
  })
})

// Whole-app review 22.11.2026: lanes were paired by sorted index with the invisible fragments still
// in them, so one extra fragment shifted every pair above it.
describe('lanePairDiff reads two lanes band against band', () => {
  it('a fragment that is off the gel is no difference: the lanes are the same', async () => {
    const { lanePairDiff, gelDiffScore } = await import('./comparator')
    expect(lanePairDiff([1000, 3000], [60, 1000, 3000])).toEqual({ count: 0, clearest: 0 })
    expect(gelDiffScore([[1000, 3000], [60, 1000, 3000]]).hasBlindPair).toBe(true)
  })

  it('one extra band is one difference, wherever it lies in the lane', async () => {
    const { lanePairDiff } = await import('./comparator')
    expect(lanePairDiff([1000, 3000], [500, 1000, 3000])).toEqual({ count: 1, clearest: 1 })
    expect(lanePairDiff([1000, 3000], [1000, 2000, 3000])).toEqual({ count: 1, clearest: 1 })
    expect(lanePairDiff([1000, 3000], [1000, 3000, 8000])).toEqual({ count: 1, clearest: 1 })
  })

  it('identical lanes, a shifted band and two exchanged bands count as before (controls)', async () => {
    const { lanePairDiff } = await import('./comparator')
    expect(lanePairDiff([1000, 3000], [1000, 3000])).toEqual({ count: 0, clearest: 0 })
    const shifted = lanePairDiff([1000, 5000], [1300, 5000])
    expect(shifted.count).toBe(1)
    expect(shifted.clearest).toBeCloseTo(Math.log10(1.3) / 2, 2)
    expect(lanePairDiff([1000, 3000], [3000, 9000]).count).toBe(2)
    expect(lanePairDiff([], [])).toEqual({ count: 0, clearest: 0 })
    expect(lanePairDiff([], [1000, 3000])).toEqual({ count: 2, clearest: 1 })
  })
})
