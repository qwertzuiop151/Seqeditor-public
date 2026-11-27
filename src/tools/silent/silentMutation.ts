// Silent mutations (issue #81): change bases WITHOUT changing the protein, and change as few as
// possible.
//
// WHY THIS IS NOT THE CODON OPTIMIZER, although both rewrite synonymous codons (2026-07-29):
// the optimizer rewrites a whole coding region for expression. This answers a different question —
// "what is the SMALLEST edit that gets rid of this site / puts one here / moves the GC", because the
// answer is what a mutagenesis primer is ordered from. "Base 412 G→A, BamHI gone, protein unchanged"
// is usable; a newly written 1.2 kb sequence is not.
//
// Three goals, one operation, by decision: remove a site · introduce a site · adjust GC. Secondary
// structure is deliberately out — it needs a folding energy model and would only be built against an
// external oracle (the discipline the Tm work established); it can become a fourth goal later.
//
// EVERY proposal is synonymous BY CONSTRUCTION: a codon is only ever replaced by one the same amino
// acid maps to, read from the project's single validated genetic code (geneticCode.ts — the file that
// carries the ATA=Ile warning from issue #15). `verifyProteinUnchanged` re-translates anyway, which
// catches a FRAME or INDEXING mistake here; it cannot catch a wrong TABLE, because it reads the same
// one. That limit is the point of the note in geneticCode.ts and is not repaired by testing harder.
import { CODON_TO_AA, synonymousCodons, translate } from '../codon/geneticCode'
import { bpsToRegexString, reverseComplementSite } from '../../enzymes/bpsToRegex'
import { gcFractionOfLength } from '../../util/dna'

/** What the user is trying to achieve. */
export type SilentGoal = 'remove' | 'introduce' | 'gc'

/** One base substitution, reported in the coordinates the user reads. */
export interface BaseEdit {
  /** 0-based offset within the construct. */
  position: number
  from: string
  to: string
}

/** One proposal: the minimal set of base changes that achieves the goal at one place. */
export interface SilentProposal {
  /** Codon indices (0-based, within the region) this proposal rewrites. */
  codonIndices: number[]
  edits: BaseEdit[]
  /** "GGT→GGC" per rewritten codon, in the same order as codonIndices. */
  codonChanges: { index: number; from: string; to: string; aa: string }[]
  /** How many bases change — the ranking key, and what the user is minimising. */
  changedBases: number
  /** Where the affected site sits in the construct (0-based inclusive), for selecting it on the map. */
  siteStart: number
  siteEnd: number
  /** Which strand the motif was matched on. A site is double-stranded; both readings are real. */
  strand: '+' | '-'
}

/**
 * The region being worked on: the CODING-STRAND bases of one reading frame, already in frame.
 *
 * `offset` is only carried through into the reported positions. Callers that work through
 * `readingFrame.ts` pass 0 and map the result back themselves — a reverse gene needs the position
 * mirrored and the base complemented, which no plain offset can express.
 */
export interface CodingRegion {
  offset: number
  /** In-frame bases (length need not be a multiple of 3; a trailing 1-2 nt is ignored). */
  sequence: string
}

/**
 * Which part of the region to look in — the user's SELECTION, expressed in region coordinates.
 *
 * The frame comes from the whole gene, the search from the selection (2026-07-29). Selecting
 * 100 bases inside a 1 kb CDS must not surface edits 800 bases away, and must equally not move the
 * frame to the selection's edge. Omitted = the whole region.
 */
export interface SearchWindow {
  from: number
  to: number
}

/** Is this site inside the window? Judged on the SITE, not on the codons an edit may touch: a codon
 *  straddling the edge is legitimately rewritten as long as the site itself is what was asked about. */
function inWindow(start: number, end: number, w?: SearchWindow): boolean {
  return !w || (end >= w.from && start <= w.to)
}

const GC = new Set(['G', 'C'])

/** GC fraction of a string, 0..1, over the FULL length -- an ambiguity code counts in the
 *  denominator, never as GC. See `countBases` for why the app holds two GC denominators and which
 *  windows use which. */
export const gcFraction = gcFractionOfLength

/** Bases that differ between two equal-length strings. */
function diffPositions(a: string, b: string): number[] {
  const out: number[] = []
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) out.push(i)
  return out
}

/**
 * Every occurrence of `motif` in `seq`, on BOTH strands, as 0-based inclusive ranges.
 *
 * A recognition site is double-stranded: a non-palindromic motif present on the bottom strand is
 * just as real as one on the top, and a tool that only scanned the given string would silently miss
 * half of them. Overlapping matches are found too (a sticky regex advances by one, not by the match
 * length) — two overlapping sites are two sites and both have to be dealt with.
 */
export function findMotif(seq: string, motif: string): { start: number; end: number; strand: '+' | '-' }[] {
  const s = seq.toUpperCase()
  const out: { start: number; end: number; strand: '+' | '-' }[] = []
  for (const { pattern: pat, strand } of motifReadings(motif)) {
    const re = new RegExp(bpsToRegexString(pat.toUpperCase()), 'i')
    for (let i = 0; i + pat.length <= s.length; i++) {
      if (re.test(s.slice(i, i + pat.length))) out.push({ start: i, end: i + pat.length - 1, strand })
    }
  }
  return out.sort((a, b) => a.start - b.start || (a.strand === '+' ? -1 : 1))
}

/** One way a motif can read in a sequence: as written on the top strand, or its reverse complement on the bottom strand. */
interface MotifReading {
  pattern: string
  strand: '+' | '-'
}

/** The readings of a motif that `findMotif` looks for: the motif on the top strand and, unless it is its own reverse complement, its reverse complement on the bottom strand. */
function motifReadings(typed: string): MotifReading[] {
  // A motif written as RNA (AAUAAA) is read as DNA, U being T: the pattern held a literal U, which no base of a construct is (review finding cs1-09 = cs2-13).
  const motif = typed.replace(/U/gi, 'T')
  const rc = reverseComplementSite(motif)
  return rc.toUpperCase() === motif.toUpperCase()
    ? [{ pattern: motif, strand: '+' }]
    : [{ pattern: motif, strand: '+' }, { pattern: rc, strand: '-' }]
}

const BASE_BIT: Record<string, number> = { A: 1, C: 2, G: 4, T: 8 }
/** Which of A, C, G, T a motif letter accepts (a bit mask), asked of the regular expression `findMotif` is built from, so that the two cannot disagree. A motif has a handful of different letters. */
const LETTER_MASK = new Map<string, number>()
/** The same question for a character that is no plain base: an ambiguity code inside a codon, which has no synonyms and keeps what it is. */
const OTHER_BASE_ALLOWED = new Map<string, boolean>()

/**
 * Does the motif letter `want` accept `base`? ONE position of the regular expression `findMotif` matches with: that expression is the motif written out letter by letter, so
 * a window matches as a whole exactly when every position accepts its base, and a placement decided here is a site `findMotif` finds there.
 */
function positionAllows(want: string, base: string): boolean {
  const bit = BASE_BIT[base]
  if (bit !== undefined) {
    let mask = LETTER_MASK.get(want)
    if (mask === undefined) {
      const re = new RegExp(bpsToRegexString(want), 'i')
      mask = 0
      for (const b of 'ACGT') if (re.test(b)) mask |= BASE_BIT[b]
      LETTER_MASK.set(want, mask)
    }
    return (mask & bit) !== 0
  }
  const key = want + base
  let allowed = OTHER_BASE_ALLOWED.get(key)
  if (allowed === undefined) {
    allowed = new RegExp(bpsToRegexString(want), 'i').test(base)
    OTHER_BASE_ALLOWED.set(key, allowed)
  }
  return allowed
}

/** Does `pattern` read at `start` in `seq`: the window `findMotif` tests at that index. The caller keeps `start + pattern.length` inside `seq`. */
function patternMatchesAt(seq: string, start: number, pattern: string): boolean {
  for (let q = 0; q < pattern.length; q++) if (!positionAllows(pattern[q], seq[start + q])) return false
  return true
}

/** The codon indices a region-relative span touches, and the span of those codons. */
function codonsSpanning(start: number, end: number, codonCount: number): number[] {
  const first = Math.max(0, Math.floor(start / 3))
  const last = Math.min(codonCount - 1, Math.floor(end / 3))
  const out: number[] = []
  for (let i = first; i <= last; i++) out.push(i)
  return out
}

/** Split the region into whole codons; a trailing 1-2 nt is not touched by any goal. */
function codonsOf(region: CodingRegion): string[] {
  const s = region.sequence.toUpperCase()
  const out: string[] = []
  for (let i = 0; i + 3 <= s.length; i += 3) out.push(s.slice(i, i + 3))
  return out
}

function rebuild(codons: string[], trailing: string): string {
  return codons.join('') + trailing
}

/**
 * Enumerate every synonymous rewrite of the given codon indices, cheapest first.
 *
 * The candidate space is deliberately the FULL product over the touched codons rather than a greedy
 * per-codon choice: a site is often only destroyed by a base that no single codon owns alone, and a
 * site is often only created by two codons agreeing. The product is small — a restriction site spans
 * at most four codons and an amino acid has at most six synonyms — so exhaustive is both affordable
 * and the only way to be sure the MINIMAL edit was found rather than the first one that worked.
 */
function* synonymousCombinations(
  codons: string[],
  indices: number[],
): Generator<{ codons: string[]; changed: number }> {
  const options = indices.map((i) => {
    const aa = CODON_TO_AA[codons[i]]
    // An unknown codon (ambiguity code, or a truncated tail) has no synonyms: leave it alone rather
    // than guess. Its presence simply removes that codon as a lever.
    return aa === undefined ? [codons[i]] : synonymousCodons(aa)
  })
  const combos: { codons: string[]; changed: number }[] = []
  const walk = (k: number, acc: string[], changed: number) => {
    if (k === indices.length) {
      const next = [...codons]
      indices.forEach((idx, j) => (next[idx] = acc[j]))
      combos.push({ codons: next, changed })
      return
    }
    for (const c of options[k]) {
      walk(k + 1, [...acc, c], changed + diffPositions(codons[indices[k]], c).length)
    }
  }
  walk(0, [], 0)
  combos.sort((a, b) => a.changed - b.changed)
  for (const c of combos) yield c
}

/** Turn a codon-level rewrite into the base edits the user sees, in construct coordinates. */
function editsFor(
  before: string[],
  after: string[],
  indices: number[],
  regionOffset: number,
): { edits: BaseEdit[]; codonChanges: SilentProposal['codonChanges'] } {
  return editsOfCodons(indices, indices.map((i) => before[i]), indices.map((i) => after[i]), regionOffset)
}

/** The same for a rewrite given only for the codons it touches: `from[j]` becomes `to[j]` at codon `indices[j]`. */
function editsOfCodons(
  indices: number[],
  from: string[],
  to: string[],
  regionOffset: number,
): { edits: BaseEdit[]; codonChanges: SilentProposal['codonChanges'] } {
  const edits: BaseEdit[] = []
  const codonChanges: SilentProposal['codonChanges'] = []
  indices.forEach((i, j) => {
    if (from[j] === to[j]) return
    codonChanges.push({ index: i, from: from[j], to: to[j], aa: CODON_TO_AA[from[j]] ?? 'X' })
    for (const p of diffPositions(from[j], to[j])) {
      edits.push({ position: regionOffset + i * 3 + p, from: from[j][p], to: to[j][p] })
    }
  })
  return { edits, codonChanges }
}

/**
 * REMOVE: the smallest synonymous edit that destroys each occurrence of `motif`.
 *
 * A proposal is only accepted when the motif is gone from the WHOLE rewritten region, not merely
 * from the codons that were touched. Rewriting a codon changes its neighbours' context, so a naive
 * local check can destroy one site and create another a base away and report success.
 *
 * `alsoAvoid` are the other motifs on the list the window works with: an edit that removes this site but CREATES a site of one of those is no proposal (HindIII gone, PstI there, and
 * the window said "Protein unchanged." and offered it ticked: review finding cs2-10). The next cheapest rewrite is taken instead, and where none avoids it there is no proposal.
 */
export function removeMotif(region: CodingRegion, motif: string, window?: SearchWindow, alsoAvoid: readonly string[] = []): SilentProposal[] {
  const codons = codonsOf(region)
  const trailing = region.sequence.toUpperCase().slice(codons.length * 3)
  const original = rebuild(codons, trailing)
  const out: SilentProposal[] = []
  const before = findMotif(original, motif)
  // the sites the other listed motifs have now, by place: only a site that is NEW after an edit counts against it (the edit may remove one, which is no harm)
  const siteKey = (h: { start: number; strand: '+' | '-' }) => `${h.start}:${h.strand}`
  const others = [...new Set(alsoAvoid.map((m) => m.toUpperCase()).filter((m) => m && m !== motif.toUpperCase()))].map((m) => ({ motif: m, now: new Set(findMotif(original, m).map(siteKey)) }))
  /** Does the rewrite of the codons `indices` create a site of `o`? A new site overlaps a changed base, so only the stretch around the changed codons is read (the whole region for every rewrite was 12 times slower at 30 listed enzymes). */
  const createsSiteOf = (rebuilt: string, indices: number[], o: { motif: string; now: Set<string> }): boolean => {
    const from = Math.max(0, indices[0] * 3 - (o.motif.length - 1))
    const to = Math.min(rebuilt.length, (indices[indices.length - 1] + 1) * 3 + (o.motif.length - 1))
    return findMotif(rebuilt.slice(from, to), o.motif).some((h) => !o.now.has(siteKey({ start: h.start + from, strand: h.strand })))
  }

  for (const hit of before) {
    if (!inWindow(hit.start, hit.end, window)) continue
    const indices = codonsSpanning(hit.start, hit.end, codons.length)
    if (!indices.length) continue
    let best: SilentProposal | null = null
    for (const combo of synonymousCombinations(codons, indices)) {
      if (combo.changed === 0) continue
      const rebuilt = rebuild(combo.codons, trailing)
      // This exact occurrence must be gone, and the edit must not have produced a new one anywhere.
      const after = findMotif(rebuilt, motif)
      if (after.length >= before.length) continue
      if (after.some((h) => h.start === hit.start && h.strand === hit.strand)) continue
      // ... nor a site of another motif on the list
      if (others.some((o) => createsSiteOf(rebuilt, indices, o))) continue
      const { edits, codonChanges } = editsFor(codons, combo.codons, indices, region.offset)
      best = {
        codonIndices: codonChanges.map((c) => c.index),
        edits,
        codonChanges,
        changedBases: combo.changed,
        siteStart: region.offset + hit.start,
        siteEnd: region.offset + hit.end,
        strand: hit.strand,
      }
      break // combinations arrive cheapest-first, so the first that works IS the minimal one
    }
    if (best) out.push(best)
  }
  return out
}

/**
 * What one codon can become to carry its part of a wanted site: the cheapest synonym with the wanted bases, given as its place in the synonym list (`option`) and the bases it
 * changes. `option` -1: no synonym has them.
 */
interface CodonPick {
  option: number
  to: string
  changed: number
}
const NO_SYNONYM_HAS_THEM: CodonPick = { option: -1, to: '', changed: 0 }

/** The synonyms of a codon in the genetic code's own order, which is the order the exhaustive search walked them in. A codon the code does not know (an ambiguity code) has none and stays as it is. */
const SYNONYMS_OF = new Map<string, readonly string[]>()
function synonymsOf(codon: string): readonly string[] {
  let v = SYNONYMS_OF.get(codon)
  if (!v) {
    const aa = CODON_TO_AA[codon]
    v = aa === undefined ? [codon] : synonymousCodons(aa)
    SYNONYMS_OF.set(codon, v)
  }
  return v
}

/**
 * THE CHOICE FOR A PLACEMENT DECOMPOSES PER CODON. A motif put at one position fixes specific bases at specific offsets; every codon under it is constrained only at its own
 * offsets, and the codons are otherwise independent. So the cheapest rewrite that creates the motif is, codon by codon, the cheapest synonym that has the wanted bases there,
 * and it exists exactly when every codon has one (that is what `canIntroduceMotif` asks). The exhaustive search this replaced (cs1-07) tried every combination of the synonyms
 * of the codons under the position and rescanned the whole region for each; both give the same answer, down to the tie-breaks: it ordered the combinations by the number of
 * changed bases (stable), walking them with the first codon outermost, so among the cheapest the first was the one with the earliest synonym in the first codon, then in the
 * second, and a sum of costs is cheapest exactly when every term is, so "the cheapest synonym of each codon, the earliest among equally cheap" IS that combination.
 *
 * Returns the pick for reading `reading` (an index into `readings`) of the codon `codon` whose first base lies `rel` bases after the first base of the motif (-2 to the motif's
 * length minus 1): base `k` of the codon is motif position `rel + k` when that lies inside the motif. Memoised: the same codon recurs constantly along a coding sequence.
 */
function makeCodonPicker(readings: MotifReading[]): (reading: number, rel: number, codon: string) => CodonPick {
  const memo = new Map<string, CodonPick>()
  return (reading, rel, codon) => {
    const key = `${reading}:${rel}:${codon}`
    let pick = memo.get(key)
    if (pick) return pick
    const pattern = readings[reading].pattern
    pick = NO_SYNONYM_HAS_THEM
    const options = synonymsOf(codon)
    for (let o = 0; o < options.length; o++) {
      const alt = options[o]
      let has = true
      for (let k = 0; k < 3 && has; k++) {
        const q = rel + k
        if (q >= 0 && q < pattern.length && !positionAllows(pattern[q], alt[k])) has = false
      }
      if (!has) continue
      const changed = diffPositions(codon, alt).length
      if (pick === NO_SYNONYM_HAS_THEM || changed < pick.changed) pick = { option: o, to: alt, changed }
    }
    memo.set(key, pick)
    return pick
  }
}

/**
 * INTRODUCE: every place the motif could be created by synonymous changes alone, cheapest first.
 *
 * Used for a screening marker — a site that lets you tell clones apart by digest without changing the
 * protein. Positions where the motif ALREADY exists are skipped: nothing to introduce there.
 *
 * The rewrite at each position is chosen per codon (`makeCodonPicker`), so the work is positions x the few codons under each, not positions x every combination of synonyms x
 * the whole region as it was until 24.11.2026 (whole-app review stage 2, cs1-07: 4 to 8 seconds per chip on a coding sequence of 3 kb, the window frozen meanwhile). The proposals are
 * the same, field for field: `introduceMotifExhaustiveSearchReference.ts` keeps the old search and `introduceMotifProposalsEqualTheExhaustiveSearch.test.ts` holds this to it.
 */
export function introduceMotif(
  region: CodingRegion,
  motif: string,
  limit = 50,
  window?: SearchWindow,
): SilentProposal[] {
  const codons = codonsOf(region)
  const trailing = region.sequence.toUpperCase().slice(codons.length * 3)
  const original = rebuild(codons, trailing)
  const existing = new Set(findMotif(original, motif).map((h) => `${h.start}:${h.strand}`))
  const len = motif.length
  const readings = motifReadings(motif)
  const pickFor = makeCodonPicker(readings)
  const out: SilentProposal[] = []

  /** What it takes to make reading `r` appear at `start`: the pick of every codon under it, or null when one of them has no synonym with the wanted bases. */
  const placement = (start: number, indices: number[], r: number): { changed: number; picks: CodonPick[] } | null => {
    const picks: CodonPick[] = []
    let changed = 0
    for (const ci of indices) {
      const pick = pickFor(r, 3 * ci - start, codons[ci])
      if (pick.option < 0) return null
      picks.push(pick)
      changed += pick.changed
    }
    return { changed, picks }
  }
  /** `a` walks the synonym lists to an earlier choice than `b` (the first codon decides, then the second). */
  const earlier = (a: CodonPick[], b: CodonPick[]): boolean => {
    for (let j = 0; j < a.length; j++) if (a[j].option !== b[j].option) return a[j].option < b[j].option
    return false
  }

  for (let start = 0; start + len <= codons.length * 3; start++) {
    const end = start + len - 1
    if (!inWindow(start, end, window)) continue
    const indices = codonsSpanning(start, end, codons.length)
    if (!indices.length) continue
    // The strands that can still be created here: one that already reads at this position is not introduced again. Of two possible, the cheaper; the top strand when they are
    // equal (a rewrite that makes both read is reported as the top strand, as `findMotif` lists it first). No rewrite makes the site where it already is: nothing to change.
    let best: { reading: number; changed: number; picks: CodonPick[] } | null = null
    for (let r = 0; r < readings.length; r++) {
      if (existing.has(`${start}:${readings[r].strand}`)) continue
      const p = placement(start, indices, r)
      if (p && (!best || p.changed < best.changed || (p.changed === best.changed && earlier(p.picks, best.picks)))) best = { reading: r, ...p }
    }
    if (!best) continue
    const { edits, codonChanges } = editsOfCodons(indices, indices.map((i) => codons[i]), best.picks.map((p) => p.to), region.offset)
    out.push({
      codonIndices: codonChanges.map((c) => c.index),
      edits,
      codonChanges,
      changedBases: best.changed,
      siteStart: region.offset + start,
      siteEnd: region.offset + end,
      strand: readings[best.reading].strand,
    })
  }
  out.sort((a, b) => a.changedBases - b.changedBases || a.siteStart - b.siteStart)
  return out.slice(0, limit)
}

/**
 * CAN this motif be created anywhere in the window without changing the protein? Boolean, fast.
 *
 * Exists so the picker can offer only the enzymes that are actually available here (
 * 2026-07-29, the same point as for "remove": a list of 353 names when three are usable is a
 * haystack, not a choice).
 *
 * It does NOT enumerate synonymous combinations, and does not have to: **the constraint decomposes
 * per codon.** The wanted motif fixes specific bases at specific offsets; each codon overlapping the
 * placement is constrained only at its own offsets, and codons are otherwise independent. So a
 * placement is feasible exactly when EVERY touched codon has at least one synonym matching its
 * constrained bases — a per-codon test, not a product over codons. That turns a combinatorial scan
 * into ~24 comparisons per position, which is what makes screening the whole enzyme list affordable
 * while the user types.
 *
 * It is the same per-codon choice `introduceMotif` makes (`makeCodonPicker`), asked only whether every codon has a synonym. `introduceFeasibility.test.ts` holds it to the exhaustive
 * search (`introduceMotifExhaustiveSearchReference.ts`): the two must agree on every case, because a fast predicate that quietly disagrees with the real search would hide
 * enzymes that do work, or offer ones that do not.
 */
export function canIntroduceMotif(region: CodingRegion, motif: string, window?: SearchWindow): boolean {
  const codons = codonsOf(region)
  if (!codons.length) return false
  const trailing = region.sequence.toUpperCase().slice(codons.length * 3)
  const original = rebuild(codons, trailing)
  const len = motif.length
  // Both readings of the site: a non-palindromic motif may be introduced on either strand.
  const readings = motifReadings(motif)
  // "Already there" for a reading: the window already reads as that reading or, unless it is its own reverse complement, as its reverse complement.
  const alreadyThere = readings.map((r) => motifReadings(r.pattern))
  const pickFor = makeCodonPicker(readings)

  for (let start = 0; start + len <= codons.length * 3; start++) {
    const end = start + len - 1
    if (!inWindow(start, end, window)) continue
    const indices = codonsSpanning(start, end, codons.length)
    for (let r = 0; r < readings.length; r++) {
      // Already there? Then there is nothing to introduce at this position.
      if (alreadyThere[r].some((x) => patternMatchesAt(original, start, x.pattern))) continue
      if (indices.every((ci) => pickFor(r, 3 * ci - start, codons[ci]).option >= 0)) return true
    }
  }
  return false
}

export interface GcPlan {
  proposals: SilentProposal[]
  gcBefore: number
  gcAfter: number
  /** The sequence with every proposal applied — what `gcAfter` was measured on. */
  result: string
  /** True when the target could not be reached with synonymous changes alone. */
  short: boolean
}

/**
 * ADJUST GC: move the region's GC content toward `target` (0..1) with synonymous swaps only.
 *
 * Greedy by EFFICIENCY — GC gained per base changed — so the cheapest levers are pulled first and the
 * user can stop reading at any point down the list and still have the biggest effect. It stops the
 * moment a step would overshoot the target more than staying put would miss it, which is why the
 * result can be short of the target: with a fixed protein there is a hard limit to how far GC can go,
 * and reporting that limit is the honest answer rather than changing the protein to reach a number.
 */
export function adjustGc(region: CodingRegion, target: number, window?: SearchWindow): GcPlan {
  const codons = codonsOf(region)
  const trailing = region.sequence.toUpperCase().slice(codons.length * 3)
  const total = region.sequence.length
  const gcCount = (s: string) => [...s].filter((c) => GC.has(c)).length

  const current = [...codons]
  const proposals: SilentProposal[] = []
  let gcNow = gcCount(rebuild(current, trailing))
  const wanted = target * total
  const used = new Set<number>()

  for (;;) {
    const need = wanted - gcNow
    if (Math.abs(need) < 0.5) break
    let bestGain = 0
    let bestIdx = -1
    let bestCodon = ''
    let bestCost = Infinity

    for (let i = 0; i < current.length; i++) {
      if (used.has(i)) continue
      if (!inWindow(i * 3, i * 3 + 2, window)) continue
      const aa = CODON_TO_AA[current[i]]
      if (aa === undefined) continue
      for (const alt of synonymousCodons(aa)) {
        if (alt === current[i]) continue
        const delta = gcCount(alt) - gcCount(current[i])
        if (delta === 0) continue
        // Only moves in the direction we need, and never past the target.
        if (Math.sign(delta) !== Math.sign(need)) continue
        if (Math.abs(delta) > Math.abs(need)) continue
        const cost = diffPositions(current[i], alt).length
        const efficiency = Math.abs(delta) / cost
        const bestEfficiency = bestIdx === -1 ? 0 : bestGain / bestCost
        if (efficiency > bestEfficiency) {
          bestGain = Math.abs(delta)
          bestIdx = i
          bestCodon = alt
          bestCost = cost
        }
      }
    }
    if (bestIdx === -1) break

    const before = current[bestIdx]
    current[bestIdx] = bestCodon
    used.add(bestIdx)
    gcNow = gcCount(rebuild(current, trailing))
    const { edits, codonChanges } = editsFor(
      Object.assign([...current], { [bestIdx]: before }),
      current,
      [bestIdx],
      region.offset,
    )
    proposals.push({
      codonIndices: [bestIdx],
      edits,
      codonChanges,
      changedBases: bestCost,
      siteStart: region.offset + bestIdx * 3,
      siteEnd: region.offset + bestIdx * 3 + 2,
      strand: '+',
    })
  }

  const result = rebuild(current, trailing)
  return {
    proposals,
    gcBefore: gcFraction(region.sequence),
    gcAfter: gcFraction(result),
    result,
    short: Math.abs(gcFraction(result) - target) > 0.005,
  }
}

/** Apply a set of proposals to the region, returning the rewritten CONSTRUCT-level edits' result. */
export function applyProposals(region: CodingRegion, proposals: SilentProposal[]): string {
  const chars = [...region.sequence.toUpperCase()]
  for (const p of proposals) {
    for (const e of p.edits) {
      const local = e.position - region.offset
      if (local < 0 || local >= chars.length) continue
      chars[local] = e.to
    }
  }
  return chars.join('')
}

/**
 * Independent check that a rewrite really is silent.
 *
 * It re-translates both strings rather than trusting that only synonymous codons were offered — it
 * catches a frame or indexing error in THIS file. It cannot catch a wrong genetic-code table, since
 * it reads the same one (issue #15); that is why the table itself is pinned externally.
 */
export function verifyProteinUnchanged(before: string, after: string): boolean {
  return translate(before) === translate(after)
}
