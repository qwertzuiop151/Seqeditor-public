// Binding sites of a primer WITH MISMATCHES: the one definition of "where could this primer prime although some of its 3' bases do not pair". It stands beside `findBindingSites`
// (inSilicoPcr.ts), which finds the exact sites and is NOT changed: Custom cloning's product simulation (`cloning/pcrSim.ts`) and the primer design read the exact function, and what a
// primer that does not pair completely is worth stays the decision of those windows (Annotate primers matches exactly as well). This search is for the PREDICTION OF SIDE PRODUCTS in the
// PCR window only: it adds sites, it never takes one away.
//
// THE RULES (Primer-BLAST, Ye et al. 2012, BMC Bioinformatics 13:134, PMC3412702, DOI 10.1186/1471-2105-13-134, defaults of its specificity check):
//   - A target with 6 or more mismatches to a primer is ignored; one with up to 5 is a potential amplification target ("by default, capable of detecting potential amplification
//     targets that have up to 5 mismatches to a primer"). -> `maxMismatches`, at most 5.
//   - The default specificity stringency asks for two or more mismatches in the last five bases at the 3' end of at least one primer of a pair; a target with fewer is a
//     potential target. The paper's summary of the literature: "a two base mismatch at the 3' end generally prevents amplification. A single base mismatch (even at the very 3' end),
//     as well as a few mismatches in the middle or toward the 5' end, still allows amplification, though at a reduced efficiency for some cases." -> at most ONE mismatch among the
//     last five bases of a primer (`MAX_IN_TERMINAL_REGION` of `TERMINAL_REGION`). The rule is applied to each primer of a pair; a product needs a site of each, so a pair is a
//     potential target exactly where Primer-BLAST's pair rule makes it one.
// WHERE THIS DIFFERS from Primer-BLAST, and why: Primer-BLAST counts mismatches over the ENTIRE primer (a global alignment). The exact sites of this window leave the 5' part of a primer
// free (a tail, a restriction site, a Gibson overlap does not pair and is incorporated into the product), and the window of a site is the 3' part that must anneal: `k` bases
// ("Exact 3' match"). The mismatch search keeps both: the primer is read from its 3'-terminal base, base by base, until `k` bases have PAIRED (the same number of base pairs that
// anchor an exact site); the mismatches met on the way are the mismatches of the site. So a site with m mismatches has a 3' window of k + m bases, and the rest of the primer is, as
// for an exact site, not examined. A primer with a 5' tail is thus judged on its annealing end, as in Primer-BLAST the part that BLAST aligns.
//
// WHAT THE LITERATURE SAYS ABOUT THE POSITION AND THE ENZYME (the facts the labels of a site carry; none is turned into a verdict):
//   - Kwok et al. 1990, Nucleic Acids Res 18:999-1005: single internal mismatches had no significant effect on product yield; those at the 3'-terminal base had varied effects
//     (A:G, G:A and C:C reduced the yield about 100-fold, A:A about 20-fold, the others were amplified efficiently); two mismatches within the last four bases, one of them the
//     terminal one, in general reduced the yield dramatically.
//   - Huang, Arnheim and Goodman 1992, Nucleic Acids Res 20:4567-4573: Taq extends a 3'-terminal mispair 1e-3 to below 1e-6 as efficiently as a pair, depending on the mispair (C.T
//     about 1e-2). Newton et al. 1989, Nucleic Acids Res 17:2503-2516 (ARMS): under suitable conditions a primer with a mismatched 3' residue does not prime.
//   - Polymerases with a 3'->5' exonuclease ("proofreading") can remove the 3'-terminal base of a mismatched primer and extend it (Gale and Tafoya 2004, Photochem Photobiol 79:461-469;
//     Hu, Li and Diamond 2007, Anal Biochem 369:54-59: with such an enzyme a mismatched 3' end is amplified unless the primer is protected by a phosphorothioate bond). So whether a site
//     with a mismatch at base 1 or 2 from the 3' end primes depends on the enzyme of the reaction, which this search does not know: it lists the site and names the mismatch.
//   - Two to four internal mismatches did not reduce the yield significantly in RT-PCR, five and six with 28 and 30 nt primers reduced it 22 to 100-fold (Christopherson et al. 1997,
//     Nucleic Acids Res 25:654-658).
// The mismatch TYPE (which base faces which) is carried per mismatch, since the effect depends on it, but the search does not weigh it: Primer-BLAST counts mismatches only.
//
// IUPAC: as for the exact sites. A primer with an ambiguity code is not searched (inSilicoPcr names it, `degeneratePrimers`); a template base that is not A, C, G or T never pairs, so
// it is a mismatch where a primer base meets it. The template of a line ends where it ends (a site never runs off an end); a circle continues over its origin.
//
// Pure and deterministic (no React, no store).
import type { BindingSite, Mismatch, PcrPrimer } from './inSilicoPcr'
import { cleanBases, isPureAcgt } from '../../util/dna'
import { IUPAC_COMPLEMENT } from '../../util/iupac'
import { mod } from '../../util/circular'

/** The most mismatches a site may have (Primer-BLAST: targets with six or more mismatches to a primer are ignored). */
export const MAX_MISMATCHES = 5
/** The length of the 3' region whose mismatches weigh most: the last five bases (Primer-BLAST default of its specificity stringency). */
export const TERMINAL_REGION = 5
/** The most mismatches among those last bases (two or more there generally prevent amplification, so a site has at most one). */
export const MAX_IN_TERMINAL_REGION = 1

/**
 * The limits of what a reaction lists, from what real data does (measured 28.11.2026, dev/pcr-mismatch/: 122 real constructs x 2017 real oligos, a 364 kb genome with realistic pairs).
 * A primer has at most 71 sites with up to 5 mismatches on a construct of up to 80 kb and at most 194 on the genome; a homopolymer primer has 1,149 on the genome. So 500 per primer
 * lists every real case with room to spare and leaves out only a primer that pairs with nearly every repeat of the template. A whole reaction lists 5,000 sites (ten primers with the
 * most a primer may have), so a window of hundreds of primers on a genome stays a table that can be drawn. A pair of sites makes a product: the pairs of the genome's realistic
 * reactions reach 17,289, so 100,000 leaves them alone and stops a reaction of many primers on a genome before it makes millions of products. What is left out is NAMED in the
 * result (`mismatchSitesNotListed`, `mismatchPairsNotListed`), never dropped in silence.
 */
export const MAX_MISMATCH_SITES = 500
export const MAX_MISMATCH_SITES_TOTAL = 5000
export const MAX_MISMATCH_PAIRS = 100_000

/** `maxMismatches` as the search takes it: a whole number from 0 (exact sites only) to `MAX_MISMATCHES`. */
export const clampMismatches = (n: number | undefined): number => (n === undefined || !Number.isFinite(n) ? 0 : Math.max(0, Math.min(MAX_MISMATCHES, Math.floor(n))))

// The template as small integers: A 0, C 1, G 2, T 3 (a base's complement is 3 - code), any other letter 4 (never pairs), off the template 5 (the walk ends).
const OTHER = 4
const OFF = 5
const CODE = (() => {
  const t = new Uint8Array(128).fill(OTHER)
  t[65] = 0
  t[67] = 1
  t[71] = 2
  t[84] = 3
  return t
})()

/** The cleaned template (`cleanBases`) as codes, with `pad` bases on either side: the bases on the other side of the origin for a circle, `OFF` for a line. Made once for all primers of a reaction. */
export interface PreparedTemplate {
  text: string
  circular: boolean
  pad: number
  codes: Uint8Array
  /** The template holds nothing but A, C, G and T: the quick test of the first bases (`MISMATCHES_IN_FIRST_BASES`) reads two bits a base and can only be used then. */
  plain: boolean
}

/** The template prepared for walks of up to `pad + 1` bases (`k` + the most mismatches, less one: the primer's walk). */
export function prepareTemplate(text: string, circular: boolean, pad: number): PreparedTemplate {
  const n = text.length
  const codes = new Uint8Array(n + 2 * pad).fill(OFF)
  let plain = true
  for (let i = 0; i < n; i++) {
    const c = CODE[text.charCodeAt(i) & 127]
    codes[pad + i] = c
    if (c === OTHER) plain = false
  }
  if (circular && n > 0) {
    for (let j = 1; j <= pad; j++) {
      codes[pad - j] = codes[pad + ((n - (j % n)) % n)]
      codes[pad + n - 1 + j] = codes[pad + ((j - 1) % n)]
    }
  }
  return { text, circular, pad, codes, plain }
}

// THE QUICK TEST. Most positions fail on the first bases: no more than one of the first `TERMINAL_REGION` bases from the 3' end may be a mismatch, and that is so for about 1.6 % of the
// positions of a random sequence. Five bases are two bits each, so the window of five template bases is ONE number that moves along the template (one shift and one or per step), the primer's
// five bases are another, and the number of groups of two bits in which the two differ is looked up. Only the positions that pass this test are walked; it can only say "no site" for a
// position that the walk would reject too (the same five bases, the same rule), so it changes the speed, not the answer (the reference test of bindingSitesWithMismatchesFollowTheStatedRules
// compares the whole search with a reading of the rules that has no such shortcut). Measured on a 364 kb genome: 10.7 ms for a primer before it, see dev/pcr-mismatch/.
const WINDOW_BITS = 2 * TERMINAL_REGION
const WINDOW_MASK = (1 << WINDOW_BITS) - 1
const MISMATCHES_IN_FIRST_BASES = (() => {
  const t = new Uint8Array(1 << WINDOW_BITS)
  for (let x = 0; x < t.length; x++) for (let g = 0; g < TERMINAL_REGION; g++) if ((x >> (2 * g)) & 3) t[x]++
  return t
})()

/**
 * One walk from the primer's 3'-terminal base: `idx0` is the index of the template base the 3' base faces (in `codes`), `step` the direction (-1 along the top strand for a forward
 * primer, +1 for a reverse one), `expect[j]` the code that the j-th base from the 3' end pairs with. Returns the number of mismatches on the way to the `kk`-th paired base (0 = an
 * exact site), or -1 when there is no site: the walk met more than `maxMismatches` mismatches, a second one among the first `TERMINAL_REGION` bases, the end of a line, or the
 * primer ran out of bases (`width`) before `kk` of them paired. The index j of each mismatch is left in `where`.
 */
function walk(codes: Uint8Array, idx0: number, step: number, expect: Uint8Array, width: number, kk: number, maxMismatches: number, where: Int32Array): number {
  let mismatches = 0
  let paired = 0
  let terminal = 0
  for (let j = 0; j < width; j++) {
    const t = codes[idx0 + step * j]
    if (t === expect[j]) {
      if (++paired === kk) return mismatches
      continue
    }
    if (t === OFF || mismatches >= maxMismatches) return -1
    if (j < TERMINAL_REGION && ++terminal > MAX_IN_TERMINAL_REGION) return -1
    where[mismatches++] = j
  }
  return -1
}

export interface MismatchedSites {
  /** The sites with 1 to `maxMismatches` mismatches (never an exact site), by 3' position, then strand; the first `limit` of them. */
  sites: BindingSite[]
  /** How many sites there are (more than `sites.length` where the limit cut the list). */
  total: number
}

/**
 * The sites of one primer with mismatches, on both strands, over the origin of a circle. `bases` is the cleaned primer, pure A, C, G, T (the caller names the others, as it does for
 * the exact search). `k` is the exact 3' match of the window: the walk ends at the k-th paired base (the whole primer where it is shorter than k). `limit` bounds the sites that are
 * built; `total` counts all. The exact sites (no mismatch) are NOT returned: `findBindingSites` is their one definition.
 */
export function scanMismatchedSites(prep: PreparedTemplate, name: string, bases: string, k: number, maxMismatches: number, limit = Infinity): MismatchedSites {
  const text = prep.text
  const n = text.length
  const len = bases.length
  const kk = Math.min(k, len)
  const m = clampMismatches(maxMismatches)
  const width = Math.min(len, kk + m)
  // a primer cannot pair with more bases than the template has (a short circle would be walked more than once round)
  if (m === 0 || n === 0 || kk === 0 || n < width || prep.pad < width - 1) return { sites: [], total: 0 }

  const fromEnd = new Uint8Array(width) // code of the j-th base from the 3' end
  for (let j = 0; j < width; j++) fromEnd[j] = CODE[bases.charCodeAt(len - 1 - j)]
  const facing = fromEnd.map((c) => 3 - c) // what a reverse primer's j-th base pairs with on the top strand
  const where = new Int32Array(MAX_MISMATCHES)
  const sites: BindingSite[] = []
  let total = 0

  const record = (pos3: number, strand: 1 | -1, count: number, topIndexOf: (j: number) => number) => {
    total++
    if (sites.length >= limit) return
    const mismatches: Mismatch[] = []
    for (let q = 0; q < count; q++) {
      const j = where[q]
      const top = text[topIndexOf(j)]
      mismatches.push({ fromEnd: j + 1, primerBase: bases[len - 1 - j], templateBase: strand === 1 ? (IUPAC_COMPLEMENT[top] ?? top) : top })
    }
    sites.push({ primer: name, pos3, strand, primerLen: len, mismatches })
  }

  // the quick test: the windows of the first five bases, forward (bases i, i-1, ..., i-4, the base i in the lowest two bits) and reverse (bases i, i+1, ..., i+4); where a window would reach
  // over the end of a line the walk decides alone
  const codes = prep.codes
  const pad = prep.pad
  const quick = prep.plain && width >= TERMINAL_REGION
  let patternF = 0
  let patternR = 0
  let windowF = 0
  let windowR = 0
  if (quick) {
    for (let j = 0; j < TERMINAL_REGION; j++) {
      patternF |= fromEnd[j] << (2 * j)
      patternR |= facing[j] << (2 * j)
      windowF |= (codes[pad - j] & 3) << (2 * j)
      windowR |= (codes[pad + j] & 3) << (2 * j)
    }
  }
  const lineEnds = !prep.circular
  for (let i = 0; i < n; i++) {
    // forward primer: its 3' base faces the complement of top-strand base i, the walk goes left along the top strand
    if (!quick || (lineEnds && i < TERMINAL_REGION - 1) || MISMATCHES_IN_FIRST_BASES[windowF ^ patternF] <= MAX_IN_TERMINAL_REGION) {
      const f = walk(codes, pad + i, -1, fromEnd, width, kk, m, where)
      if (f > 0) record(i + 1, 1, f, (j) => mod(i - j, n))
    }
    // reverse primer: its 3' base faces top-strand base i, the walk goes right
    if (!quick || (lineEnds && i > n - TERMINAL_REGION) || MISMATCHES_IN_FIRST_BASES[windowR ^ patternR] <= MAX_IN_TERMINAL_REGION) {
      const r = walk(codes, pad + i, 1, facing, width, kk, m, where)
      if (r > 0) record(i + 1, -1, r, (j) => (i + j) % n)
    }
    if (quick) {
      windowF = ((windowF << 2) | (codes[pad + i + 1] & 3)) & WINDOW_MASK
      windowR = (windowR >> 2) | ((codes[pad + i + TERMINAL_REGION] & 3) << (WINDOW_BITS - 2))
    }
  }
  sites.sort((a, b) => a.pos3 - b.pos3 || a.strand - b.strand)
  return { sites, total }
}

/**
 * The sites of one primer with 1 to `maxMismatches` mismatches (see the rules above): the convenient form of `scanMismatchedSites` for one primer on one template. A primer with an
 * ambiguity code has none (it is not searched, as in the exact search).
 */
export function findMismatchedBindingSites(template: string, circular: boolean, primer: PcrPrimer, k = 12, maxMismatches: number = MAX_MISMATCHES): BindingSite[] {
  const seq = cleanBases(template)
  const bases = cleanBases(primer.sequence)
  const m = clampMismatches(maxMismatches)
  if (m === 0 || !isPureAcgt(bases)) return []
  return scanMismatchedSites(prepareTemplate(seq, circular, k + m - 1), primer.name, bases, k, m).sites
}
