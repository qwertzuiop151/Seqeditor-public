// Digest tool — module 2 "Multi-Plasmid Comparator" (ported from DigestPrediction
// digestion_app.py l.1640-1760). Given several plasmids, find enzyme combinations whose band
// patterns best TELL THEM APART, and a matrix of which enzymes discriminate. The pure helpers
// (classifyEnzyme / pairDiffScore) are unit-tested with synthetic data; compareDigests wraps them
// with real cut positions via the shared digest model.
import {
  cutPositionsByEnzyme,
  fragmentsFromCuts,
  scoreCombination,
  evennessScore,
  combinations,
  compareDigestBands,
  clampComboSize,
  DEFAULT_DIGEST_OPTIONS,
  type DigestOptions,
  type DigestQuality,
} from './digestModel'
import type { Enzyme } from '../../enzymes/enzymeTypes'
import { GEL_RESOLUTION, laneX, isVisibleBand, bandSeparation, worstBandMargin } from './gelModel'

export interface PlasmidInput {
  title: string
  sequence: string
  circular: boolean
  /** A stable identity for PICKING, independent of the shown name — the source window for an open
   *  construct, absent for one loaded from a folder (then the file name is the identity). The two
   *  are not the same question: two windows genuinely can carry the title "Untitled sequence", and
   *  keying the selection on the title made the second of them unselectable — it was silently
   *  swallowed as a duplicate of the first (measured, issue #100). What is DISPLAYED stays `title`. */
  key?: string
  /** For a plasmid loaded from a folder: WHICH file it is (`id`), and the name that tells it from another file of the same file name
   *  (`pathTitle`: its path relative to the folder, led by the folder's name when several folders are searched). */
  folderFile?: { id: string; pathTitle: string }
  /** Parsed annotations (features/primers) when loaded from a folder rather than an open window, so the Digest vector map displays them. */
  sequenceData?: { sequence?: string; features?: unknown; primers?: unknown }
}

/**
 * The folder-loaded set after `p` was picked. The same file again changes nothing. A DIFFERENT file whose file name is already in the
 * set is added too, and the files of that name are then shown under their paths (`backup/pDC011.gb` beside `pDC011.gb`): by the file
 * name alone the second pick was dropped as if it were the first (whole-app review, digest-09; accepted 23.11.2026).
 */
export function withFolderPick(added: readonly PlasmidInput[], p: PlasmidInput): PlasmidInput[] {
  if (p.folderFile && added.some((x) => x.folderFile?.id === p.folderFile!.id)) return [...added]
  if (!added.some((x) => x.title === p.title)) return [...added, p]
  if (!p.folderFile) return [...added]
  const byPath = (x: PlasmidInput): PlasmidInput => (x.folderFile ? { ...x, title: x.folderFile.pathTitle } : x)
  const renamed = added.map((x) => (x.title === p.title ? byPath(x) : x))
  const mine = byPath(p)
  return renamed.some((x) => x.title === mine.title) ? [...added] : [...renamed, mine]
}

/** The identity a selection is keyed on. Falls back to the title, which is the file name for a
 *  folder-loaded plasmid and unique among files in one selection. */
export function plasmidKey(p: PlasmidInput): string {
  return p.key ?? p.title
}

export type DiscReason = 'absent' | 'count' | 'size' | 'same'

export interface EnzymeRow {
  enzyme: string
  perPlasmid: { cuts: number; fragments: number[] }[]
  reason: DiscReason
}

/**
 * How well one digest tells the plasmids apart, in terms of what a GEL shows (issue #75).
 *
 * `worstCount` leads because the job is telling EVERY plasmid apart from every other: a digest that
 * separates A from B beautifully while leaving B and C identical has not done it. So the pair that
 * does WORST decides, not the sum over pairs.
 */
export interface GelDiff {
  /** Visible differences in the worst-off plasmid PAIR — the ranking number. */
  worstCount: number
  /** How far apart the clearest difference in that worst pair lands, as a fraction of the lane. */
  worstClearest: number
  /** Visible differences summed over all pairs — only a tiebreak. */
  totalCount: number
  /** True when some pair of plasmids gives patterns a gel cannot tell apart at all. */
  hasBlindPair: boolean
}

/** What a gel will NOT show about ONE plasmid's lane, named rather than used as a veto. */
export interface LaneCompromise {
  /** Groups of fragments that would run as ONE band. */
  comigrating: number[][]
  /** Fragments off the gel: under 100 bp runs out, over 10 kb does not separate. */
  invisible: number[]
}

export interface CompareCombo {
  enzymes: string[]
  fragSets: number[][] // fragment sizes per plasmid (same order as `plasmids`)
  diff: GelDiff
  /** How good a digest this is to RUN (issue #85) — the planner's key, applied within the top N.
   *  `score` is the WORST plasmid's evenness, the same "the worst one decides" rule as `diff`. */
  quality: DigestQuality
  /** Per plasmid (same order as `fragSets`): what its lane will not show. Filled for the shortlist
   *  only. Present even on a combination that passed the band rules — `minDiff` is a size RATIO
   *  while co-migration is a lane DISTANCE, and `maxFrag` defaults to no cap, so a compliant
   *  combination can still put two bands on top of each other up near the well. */
  compromise: LaneCompromise[]
}

export interface CompareResult {
  plasmids: string[]
  matrix: EnzymeRow[]
  discriminating: string[]
  combos: CompareCombo[]
  /** Combinations thrown out by the band filters — most often because two bands would co-migrate
   *  (DigestOptions.minDiff). Surfaced so "my enzyme is missing" has an answer instead of looking
   *  like the tool never considered it. */
  rejected: number
  /** Combinations dropped because some pair of plasmids would look identical on the gel. */
  indistinguishable: number
  /** True when the band rules left NOTHING and the list below comes from the fallback pass, which
   *  keeps every combination that still tells the plasmids apart — co-migrating or off-gel bands
   *  and all (2026-08-12: telling the plasmids apart is the top priority, "if two bands
   *  end up on top of each other then that is how it is"). `rejected` is 0 in that case, because
   *  nothing was rejected in the end; each combination names its own compromise instead. */
  relaxed: boolean
}

function fragmentsClose(a: number[], b: number[], tol: number): boolean {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) {
    if (Math.abs(a[i] - b[i]) / Math.max(a[i], b[i], 1) > tol) return false
  }
  return true
}

/** PURE — the plasmid set a digest window works on (FB-45; issue #100 gave it a second consumer):
 *  the checked open windows (in `candidates` order) followed by the folder-added ones,
 *  de-duplicated by title (first wins). How MANY are needed is the caller's rule — the comparator
 *  needs two to have a question at all, the manual digest works from one. */
export function resolvePickedPlasmids(
  candidates: PlasmidInput[],
  checkedKeys: ReadonlySet<string>,
  added: PlasmidInput[],
): PlasmidInput[] {
  const out: PlasmidInput[] = []
  const seen = new Set<string>()
  const names = new Set<string>()
  for (const c of candidates) {
    const k = plasmidKey(c)
    if (checkedKeys.has(k) && !seen.has(k)) { seen.add(k); names.add(c.title); out.push(c) }
  }
  // A folder-loaded plasmid is skipped when one of that NAME is already in the set: it has no
  // window to be identified by, and an open construct's title IS its file name, so same name means
  // the same file. The two halves are keyed differently on purpose — among open windows the window
  // decides (two of them may legitimately show one name), from the folder the name does.
  for (const a of added) {
    const k = plasmidKey(a)
    if (!seen.has(k) && !names.has(a.title)) { seen.add(k); names.add(a.title); out.push(a) }
  }
  return out
}

/** PURE — how an enzyme distinguishes the plasmids, from its per-plasmid (cuts, fragments). */
export function classifyEnzyme(perPlasmid: { cuts: number; fragments: number[] }[], tol = 0.05): DiscReason {
  const cuts = perPlasmid.map((p) => p.cuts)
  const anyZero = cuts.some((c) => c === 0)
  const anyCut = cuts.some((c) => c > 0)
  if (anyZero && anyCut) return 'absent' // present in some, absent in others
  if (!anyCut) return 'same' // cuts nothing anywhere
  if (new Set(cuts).size > 1) return 'count' // cuts everywhere but a different number of times
  const ref = perPlasmid[0].fragments
  for (let i = 1; i < perPlasmid.length; i++) {
    if (!fragmentsClose(ref, perPlasmid[i].fragments, tol)) return 'size' // same count, different sizes
  }
  return 'same'
}

// --- the gel model (issue #75) --------------------------------------------------------------------
//
// The scoring answers ONE question: how many differences would you actually SEE on the gel? It
// replaced a sum of log-size distances, which had no notion of what a gel resolves and so ranked a
// digest whose every difference was invisible ABOVE one with a single unmistakable shift. Chosen
// from five candidates rendered as real gels side by side (the spike is deleted; the table
// that decided it is in the git history of src/spike/gelScoring*).
//
// Two things it deliberately does NOT do:
//   · it does not merge co-migrating fragments into one band. Two fragments of the same size are a
//     reason to REJECT a digest ("then i would not wanna use the enzyme at all"), and
//     scoreCombination's minDiff already throws those combinations out before they reach here.
//   · it does not reward evenly spaced bands. One giant and one small band is perfectly readable.

// The lane model itself now lives in ./gelModel — `comparator.ts` imports `digestModel.ts`, so
// anything the PLANNER's ranking also needs has to sit below both. Re-exported here because this
// is where every caller has always found it, and because "what would you see on a gel" is one
// model with one home, whichever file that home is.
export {
  MIN_VISIBLE_BP,
  MAX_VISIBLE_BP,
  GEL_RESOLUTION,
  RESOLVED_GAP,
  laneX,
  isVisibleBand,
  bandSeparation,
} from './gelModel'

/**
 * HOW BRIGHT A BAND IS: in proportion to its LENGTH, because that is what a gel does.
 *
 * A restriction digest cuts every copy of the plasmid the same way, so each fragment is present in
 * the same molar amount — and the stain binds along the fragment, so the signal is proportional to
 * the number of base pairs in it. A fragment twice as long is twice as bright, exactly (
 * 2026-08-21, from real gels).
 *
 * Lives here rather than in `VirtualGel.tsx` for the same reason `laneX` and `isVisibleBand` do:
 * "what would you see on a gel" is one model, and a drawing component is not where it is decided.
 * It also keeps it importable without JSX, which is what lets a headless script check it against a
 * real digest.
 *
 * Two departures from pure proportionality, both of them things a real gel does too:
 *
 *  · THE REFERENCE IS THE BIGGEST BAND ON THE GEL, not the construct length. A gel is exposed so
 *    that its strongest band reads well; normalising against the full-length construct would leave a
 *    digest that happens to produce only small fragments uniformly faint, which is not what the
 *    photograph looks like. Ratios inside the gel are untouched by this — which is where the
 *    "twice as long, twice as bright" statement lives.
 *  · A FLOOR (`MIN_BAND_OPACITY`). Strict proportionality puts a 100 bp fragment beside a 10 kb one
 *    at 1 % opacity, i.e. invisible — and a band that is DRAWN must be seen, or the picture says the
 *    fragment is not there. The floor is the detector's own lower limit and only ever brightens the
 *    very faintest.
 *    NOTE the gel draws what its caller hands it, which is NOT the same set as `isVisibleBand`
 *    admits: measured on pDC128 cut with HindIII + EcoRI, a 73 bp fragment is drawn although it is
 *    below `MIN_VISIBLE_BP`. That is existing behaviour and deliberate — the manual digest names
 *    such fragments separately in words rather than hiding them — so this floor lifts them too. If
 *    that ever changes, it is a decision about what the gel SHOWS, not about how bright a band is.
 *
 * NOT modelled, deliberately: two fragments of the SAME length are drawn as two overlapping
 * rectangles, and alpha compositing makes that spot brighter on its own — 1-(1-a)², i.e. about twice
 * as bright while a is small, saturating towards 1. That is the right behaviour (two fragments of
 * one size carry twice the mass, and a real band saturates) and it costs no code.
 */
export const MIN_BAND_OPACITY = 0.18

export function bandOpacity(bp: number, brightestBp: number): number {
  if (!(brightestBp > 0)) return 1
  return Math.min(1, Math.max(MIN_BAND_OPACITY, bp / brightestBp))
}

/**
 * Visible differences between two lanes, and how obvious the clearest of them is.
 *
 * Only bands that are ON the gel take part, and the two lanes are read the way an eye reads them
 * side by side: a band is matched with the band at its height in the other lane. What remains is
 * counted, each once: a band with no partner (present in one lane, absent in the other: the clearest
 * readout there is, 1), or two bands taken as the same fragment at visibly different heights (the
 * distance between them). Of all ways to match the lanes, the one with the FEWEST differences is the
 * count, because that is the least a reader has to see.
 *
 * Until 22.11.2026 the lanes were paired by sorted index with the invisible fragments still in them
 * (whole-app review): one extra fragment shifted every pair above it. [1000, 3000] against
 * [60, 1000, 3000] counted 3 differences where the gel shows two identical lanes (60 bp is off the
 * gel), so a digest that tells nothing apart stayed in the list; [1000, 3000] against
 * [500, 1000, 3000] counted 3 where one band differs.
 */
export function lanePairDiff(a: number[], b: number[]): { count: number; clearest: number } {
  const A = a.filter(isVisibleBand).sort((x, y) => x - y)
  const B = b.filter(isVisibleBand).sort((x, y) => x - y)
  const n = A.length
  const m = B.length
  // best[i][j]: the fewest differences between A[i..] and B[j..], and among those the largest
  // clearest. Filled from the ends; lanes hold a handful of bands.
  const count: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0))
  const clear: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0))
  for (let i = n; i >= 0; i--) {
    for (let j = m; j >= 0; j--) {
      if (i === n && j === m) continue
      let bestCount = Infinity
      let bestClear = 0
      const take = (c: number, cl: number) => {
        if (c < bestCount || (c === bestCount && cl > bestClear)) {
          bestCount = c
          bestClear = cl
        }
      }
      if (i < n) take(1 + count[i + 1][j], 1) // A[i] has no partner
      if (j < m) take(1 + count[i][j + 1], 1) // B[j] has no partner
      if (i < n && j < m) {
        const d = Math.abs(laneX(A[i]) - laneX(B[j]))
        if (d < GEL_RESOLUTION) take(count[i + 1][j + 1], clear[i + 1][j + 1]) // the same band
        else take(1 + count[i + 1][j + 1], Math.max(d, clear[i + 1][j + 1])) // one fragment, shifted
      }
      count[i][j] = bestCount
      clear[i][j] = bestClear
    }
  }
  return { count: count[0][0], clearest: clear[0][0] }
}

/**
 * PURE — how distinguishable a digest makes a whole set of plasmids. Higher `worstCount` first; the
 * WORST pair decides, because the digest has to separate every plasmid from every other.
 */
export function gelDiffScore(fragSets: number[][]): GelDiff {
  let worstCount = Infinity
  let worstClearest = Infinity
  let totalCount = 0
  let pairs = 0
  for (let i = 0; i < fragSets.length; i++) {
    for (let j = i + 1; j < fragSets.length; j++) {
      const { count, clearest } = lanePairDiff(fragSets[i], fragSets[j])
      totalCount += count
      pairs++
      if (count < worstCount || (count === worstCount && clearest < worstClearest)) {
        worstCount = count
        worstClearest = clearest
      }
    }
  }
  if (pairs === 0) return { worstCount: 0, worstClearest: 0, totalCount: 0, hasBlindPair: true }
  return { worstCount, worstClearest, totalCount, hasBlindPair: worstCount === 0 }
}

/** Compare plasmids: the discrimination matrix + the best distinguishing digest combinations. */
export function compareDigests(
  plasmids: PlasmidInput[],
  enzymeDefs: Enzyme[],
  opts: DigestOptions = DEFAULT_DIGEST_OPTIONS,
): CompareResult {
  return compareDigestsFromPositions(
    plasmids.map(plasmidShapeOf),
    plasmids.map((p) => cutPositionsByEnzyme(p.sequence, p.circular, enzymeDefs)),
    opts,
  )
}

/** What the comparison needs to know of a plasmid once its cut positions are read: no bases. */
export interface PlasmidShape {
  title: string
  length: number
  circular: boolean
}
export const plasmidShapeOf = (p: PlasmidInput): PlasmidShape => ({ title: p.title, length: p.sequence.length, circular: p.circular })

/**
 * The comparison from cut positions alone: pure data in, pure data out. This is the part that grows
 * with the number of enzyme combinations, split off so that it can run off the main thread
 * (`useDigestJob.ts`); reading the cut positions needs the shared cut-site cache and stays where it was.
 */
export function compareDigestsFromPositions(
  plasmids: PlasmidShape[],
  posByPlasmid: Record<string, number[]>[],
  opts: DigestOptions = DEFAULT_DIGEST_OPTIONS,
): CompareResult {
  const allEnzymes = [...new Set(posByPlasmid.flatMap((m) => Object.keys(m)))].sort()

  const matrix: EnzymeRow[] = allEnzymes.map((enz) => {
    const perPlasmid = plasmids.map((p, pi) => {
      const positions = posByPlasmid[pi][enz] ?? []
      return { cuts: positions.length, fragments: fragmentsFromCuts(positions, p.length, p.circular) }
    })
    return { enzyme: enz, perPlasmid, reason: classifyEnzyme(perPlasmid) }
  })

  const discriminating = matrix.filter((r) => r.reason !== 'same').map((r) => r.enzyme)
  const universalSame = matrix
    .filter((r) => r.reason === 'same' && r.perPlasmid.every((p) => p.cuts > 0))
    .map((r) => r.enzyme)
  const pool = [...discriminating, ...universalSame]

  // ONE enumeration, run at most twice. `applyBandRules` is the only difference between the two
  // passes, so the fallback cannot drift away from the strict pass as either is edited.
  const collect = (applyBandRules: boolean) => {
    const combos: CompareCombo[] = []
    let rejected = 0
    let indistinguishable = 0
    const [lo, hi] = clampComboSize(opts.comboSize)
    for (let size = lo; size <= hi; size++) {
      for (const combo of combinations(pool, size)) {
        // EVERY combination of the pool is tried, also one whose enzymes each give the same pattern
        // alone. Two single cutters flanking a 300 bp insert are "same" one by one (6000 against
        // 6300 bp, under the 5 % tolerance) and give 1000 against 1300 bp together; such a pair used
        // to be skipped here ("must contain a discriminator"), and the window could state that no
        // combination distinguishes the plasmids (whole-app review 22.11.2026). Whether a combination
        // tells them apart is decided below, on its own fragments.
        const fragSets: number[][] = []
        let valid = true
        let worstScore = 0
        for (let pi = 0; pi < plasmids.length; pi++) {
          const merged = combo.flatMap((e) => posByPlasmid[pi][e] ?? [])
          const frags = fragmentsFromCuts(merged, plasmids[pi].length, plasmids[pi].circular)
          const score = applyBandRules ? scoreCombination(frags, opts) : evennessScore(frags)
          if (score === null) {
            valid = false
            break
          }
          worstScore = Math.max(worstScore, score)
          fragSets.push(frags)
        }
        if (!valid) {
          rejected++
          continue
        }
        const diff = gelDiffScore(fragSets)
        // A digest that leaves two of the plasmids looking identical does not belong in a list of
        // digests that tell them apart — it is not "ranked last", it is not a candidate (
        // 2026-07-28). It was listed for an hour on the theory that showing it made "nothing works"
        // visible; the empty-list message already does that, and better. This is also the ONE
        // criterion the fallback pass keeps: without it the fallback would offer digests that
        // answer nothing.
        if (diff.hasBlindPair) {
          indistinguishable++
          continue
        }
        combos.push({
          enzymes: combo,
          fragSets,
          diff,
          quality: {
            enzymeCount: combo.length,
            largestFragment: Math.max(...fragSets.flat()),
            score: worstScore,
            // WORST plasmid decides, the same rule as the gel diff and `score` above: a
            // combination is only as readable as its least readable lane.
            ...fragSets
              .map((f) => bandSeparation(f))
              .reduce((a, b) => (b.resolved < a.resolved || (b.resolved === a.resolved && b.closest < a.closest) ? b : a)),
            // The WORST lane again: a set of plasmids is only as readable as its least readable one.
            margin: Math.min(...fragSets.map((f) => worstBandMargin(f)?.margin ?? 0)),
          },
          // In the FALLBACK the cost is a ranking key, so it has to exist before the sort, not after
          // the shortlist is cut — otherwise the ten are chosen without it and the readable candidate
          // may not even be among them. Measured on a real pair: the least-damaged combination was
          // #10 of 10, one place from being invisible. In the strict pass nothing reads it, so it
          // stays unmeasured there and is filled for the shortlist only.
          compromise: applyBandRules ? [] : fragSets.map(laneCompromise),
        })
      }
    }
    return { combos, rejected, indistinguishable }
  }

  // THE FALLBACK (2026-08-12). Telling the plasmids apart is the top priority and the band
  // settings are subordinate to it: if no combination satisfies both, the settings give way, not the
  // answer. An empty list is only correct when NO combination separates the plasmids — and that case
  // survives, because `indistinguishable` is counted in both passes and `hasBlindPair` still drops.
  let { combos, rejected, indistinguishable } = collect(true)
  let relaxed = false
  if (combos.length === 0 && rejected > 0) {
    const fallback = collect(false)
    if (fallback.combos.length > 0) {
      combos = fallback.combos
      // Nothing was rejected in the end, so reporting a rejection count would misdescribe the list.
      rejected = 0
      indistinguishable = fallback.indistinguishable
      relaxed = true
    }
  }

  // TWO steps, and they answer two different questions (issue #85). WHICH combinations make the
  // list is decided by what a gel shows — that is what this window is for. In WHICH ORDER those
  // survivors are presented is then the planner's question, "which of these would I rather run",
  // so it uses the planner's own key.
  sortCompareCombos(combos, opts.preferShort, relaxed)
  const shortlist = combos.slice(0, opts.topN)
  sortByDigestQuality(shortlist, opts.preferShort, relaxed)
  // The strict pass leaves the cost unmeasured (nothing ranks on it there); the shortlist still has
  // to state it, because a combination that satisfied every band rule can co-migrate anyway.
  for (const c of shortlist) if (c.compromise.length === 0) c.compromise = c.fragSets.map(laneCompromise)
  return {
    plasmids: plasmids.map((p) => p.title),
    matrix,
    discriminating,
    combos: shortlist,
    rejected,
    indistinguishable,
    relaxed,
  }
}

/**
 * Which fragments would land on top of each other. Worth its own function because the rule for
 * reading a gel is exactly this: "if two bands have the same size then i would not wanna use the
 * enzyme at all". The planner REJECTS such a combination; a manual digest and the comparator's
 * fallback pass must not reject the user's own choice or the only answer there is — they show it and
 * say what will happen. Lives here beside `laneX`/`GEL_RESOLUTION`, the model it is expressed in.
 */
export function findComigrating(fragments: number[]): number[][] {
  const sorted = [...fragments].sort((a, b) => a - b)
  const groups: number[][] = []
  let current: number[] = []
  for (let i = 0; i < sorted.length; i++) {
    const prev = current.length ? current[current.length - 1] : null
    if (prev !== null && isVisibleBand(prev) && isVisibleBand(sorted[i]) && Math.abs(laneX(prev) - laneX(sorted[i])) < GEL_RESOLUTION) {
      current.push(sorted[i])
    } else {
      if (current.length > 1) groups.push(current)
      current = [sorted[i]]
    }
  }
  if (current.length > 1) groups.push(current)
  return groups
}

/** PURE — what one lane will not show. */
export function laneCompromise(fragments: number[]): LaneCompromise {
  return { comigrating: findComigrating(fragments), invisible: fragments.filter((f) => !isVisibleBand(f)) }
}

/** PURE — SELECT the best combos: which ones are worth showing at all. PRIMARILY by fewest enzymes
 *  (FB 2026-07-17): a single enzyme that already tells the plasmids apart is cheaper — less
 *  pipetting, contamination, enzyme, money — so it must outrank any 2-enzyme combo. WITHIN the same
 *  enzyme count, by what a GEL shows (issue #75, variant chosen 2026-07-28 from five
 *  rendered side by side): most visible differences in the worst-off plasmid pair first, then how
 *  obvious the clearest of them is, then the total across all pairs. `preferShort` (smallest largest
 *  band) only breaks a remaining tie — the DISPLAY order of the survivors is `sortByDigestQuality`'s
 *  job (issue #85). Mutates and returns `combos`. */
export function sortCompareCombos(combos: CompareCombo[], preferShort: boolean, relaxed = false): CompareCombo[] {
  return combos.sort((a, b) => {
    if (a.enzymes.length !== b.enzymes.length) return a.enzymes.length - b.enzymes.length
    // FALLBACK ONLY: past the blind-pair gate every candidate already tells the plasmids apart, so
    // the question left is which one is least damaged — "if two bands end up on top of each other
    // then that is how it is" accepts a cost, it does not ask for the largest one. Ranking on
    // visible differences alone put a 21-band frequent-cutter smear first and the readable 11-band
    // digest tenth (measured, dev/digest-fallback-shortlist.mjs). Not a tier in the strict pass:
    // there the band rules already guarantee a readable pattern, and #85 is the standing warning
    // against tiers that only shuffle neighbours.
    if (relaxed && hiddenBandCount(a) !== hiddenBandCount(b)) return hiddenBandCount(a) - hiddenBandCount(b)
    if (a.diff.worstCount !== b.diff.worstCount) return b.diff.worstCount - a.diff.worstCount
    if (a.diff.worstClearest !== b.diff.worstClearest) return b.diff.worstClearest - a.diff.worstClearest
    if (a.diff.totalCount !== b.diff.totalCount) return b.diff.totalCount - a.diff.totalCount
    return preferShort ? a.quality.largestFragment - b.quality.largestFragment : 0
  })
}

/** PURE — ORDER an already-selected shortlist by its BAND PATTERN, smallest largest band first (or
 *  most even, when `preferShort` is off). It does NOT decide which combinations are in the list —
 *  `sortCompareCombos` does that, by discriminability — only in which order the survivors are shown.
 *
 *  ALL TEN, one flat order (issue #85, 2026-08-01: the whole top 10 sorted from small to
 *  large). The first attempt kept the planner's fewest-enzymes-first tier in
 *  front, so a two-enzyme combination could never rise above a one-enzyme one however small its
 *  bands, and only neighbours inside each block moved. The enzyme count still shapes WHICH ten are
 *  here, through `sortCompareCombos`; it must not shape the order they are read in.
 *  Mutates and returns `combos`. */
export function sortByDigestQuality(combos: CompareCombo[], preferShort: boolean, relaxed = false): CompareCombo[] {
  return combos.sort((a, b) => {
    // FALLBACK ONLY: `preferShort` means "smallest largest band", which on a compromised pattern
    // rewards the MOST-cut option — exactly the smear. So the cost leads here, and the band key
    // decides between equally damaged ones.
    if (relaxed && hiddenBandCount(a) !== hiddenBandCount(b)) return hiddenBandCount(a) - hiddenBandCount(b)
    return compareDigestBands(a.quality, b.quality, preferShort)
  })
}

/** PURE — how many fragments this combination's gel will not show separately, over all plasmids: the
 *  surplus of every co-migrating group (three fragments in one band hide two) plus every fragment off
 *  the gel. It is the COST of a combination, which is why it both ranks the fallback and appears as a
 *  number on the row rather than as a footnote. Returns 0 where `compromise` was never measured. */
export function hiddenBandCount(c: CompareCombo): number {
  return c.compromise.reduce(
    (sum, l) => sum + l.comigrating.reduce((s, g) => s + g.length - 1, 0) + l.invisible.length,
    0,
  )
}

