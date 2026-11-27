// What the default constraint set of the codon optimizer holds (review finding cst-06). The tests took the set as it is: one asserted the protein only, another read the global GC window out of the
// set itself ("cs.gc.gcMin"), so a window opened to 0 to 100 %, a homopolymer limit of 19, a direct-repeat length of 40, a dropped hairpin screen and a local GC window of 0 to 100 % all passed.
// Each limit is pinned here by the sequence just under it and the sequence just over it, and the premise of every sequence (the longest run, the longest direct repeat, whether a stem of 10 has its
// reverse complement within 50 bases, how many bases are G or C) is counted by helpers of this file, not by the constraints. The sequences are synthetic (a random draw kept only where the
// premises hold).
import { describe, expect, it } from 'vitest'
import { defaultConstraintSet, MAX_REPAIR_EVALUATIONS, repair } from './constraints'
import { mulberry32 } from './rng'
import { translate } from './geneticCode'

const HOSTS = ['chloroplast', 'plant_mitochondrion'] as const

const violationsOf = (host: string, dna: string) => defaultConstraintSet(host).positional.flatMap((c) => c.violations(dna))
const kindsOf = (host: string, dna: string) => violationsOf(host, dna).map((v) => v.kind)

// ---- the premises, counted here ----------------------------------------------------------------------------------------------------------------------------------------------------
const gcOf = (s: string) => [...s].filter((c) => c === 'G' || c === 'C').length
const longestRun = (s: string) => {
  let best = 0
  let run = 0
  for (let i = 0; i < s.length; i++) {
    run = i > 0 && s[i] === s[i - 1] ? run + 1 : 1
    best = Math.max(best, run)
  }
  return best
}
/** The length of the longest stretch that stands at two places of the sequence (overlapping places count). */
const longestDirectRepeat = (s: string) => {
  for (let k = s.length - 1; k >= 1; k--) {
    const seen = new Set<string>()
    for (let i = 0; i + k <= s.length; i++) {
      const word = s.slice(i, i + k)
      if (seen.has(word)) return k
      seen.add(word)
    }
  }
  return 0
}
const COMPLEMENT: Record<string, string> = { A: 'T', C: 'G', G: 'C', T: 'A' }
const reverseComplement = (s: string) => [...s].reverse().map((c) => COMPLEMENT[c]).join('')
/** Does a stretch of `stem` bases have its reverse complement later in the sequence, at most `maxLoop` bases after the first one ended? */
const hasInvertedRepeat = (s: string, stem: number, maxLoop: number) => {
  for (let i = 0; i + stem <= s.length; i++) {
    const partner = reverseComplement(s.slice(i, i + stem))
    for (let j = i + stem; j + stem <= s.length && j - (i + stem) <= maxLoop; j++) if (s.slice(j, j + stem) === partner) return true
  }
  return false
}

// ---- the sequences ------------------------------------------------------------------------------------------------------------------------------------------------------------------
const withRun = (n: number) => 'ATGATAGC' + 'A'.repeat(n) + 'TCCTAC'
/** A stretch of 15 and one of 14 that stand twice, the bases beside the two places all different. */
const REPEAT_15 = 'ATGATAGCCTCGCGTCTAGTGGGACATCCGTAATGCTCTCGCGTCTAGTGGGTACC'
const REPEAT_14 = 'ATGATAGCCTCGCGTCTAGTGGACATCCGTAATGCTCTCGCGTCTAGTGGTACC'
/** A stem of 10 (CTCGCGTCTA) and its reverse complement with 8, 50 and 51 bases between them, and a stem of 9 with 8. */
const HAIRPIN_LOOP_8 = 'ATGATAGCCTCGCGTCTAGTGGGTAGTAGACGCGAGTCCTAC'
const HAIRPIN_LOOP_50 = 'ATGATAGCCTCGCGTCTATGGAGCCGCTGTTTGTGCTCTGGCGTGACGGACCGTAAGGCCGTTCCATCTAGACGCGAGTCCTAC'
const HAIRPIN_LOOP_51 = 'ATGATAGCCTCGCGTCTAAACGTTTGGGTGGGCCTAGCAAGTTACACATCCATGTCCCTTTGGCATTTGTAGACGCGAGTCCTAC'
const HAIRPIN_STEM_9 = 'ATGATAGCCTCGCGTCTGTGGGTAGAGACGCGAGTCCTAC'
/** Windows of 50 bases with 40, 41, 5 and 4 G or C (a fifth is 0.8 and 0.1: the window passes at the limit, not beyond it). */
const GC_40_OF_50 = 'GGCGGTCAGGACGGCGGCCACCCGCGCGTGCTCGGCAACGGCGCGCGATC'
const GC_41_OF_50 = 'GGCGGCCAGGACGGCGGCCACCCGCGCGTGCTCGGCAACGGCGCGCGATC'
const GC_5_OF_50 = 'ACATTAAATATAATAATTGTATTTATGATAAATATTATTGTATATTTGTA'
const GC_4_OF_50 = 'ATATTAAATATAATAATTGTATTTATGATAAATATTATTGTATATTTGTA'

describe('the premises of the sequences (counted by this file)', () => {
  it('the runs, the repeats, the stems and the G or C counts are what the cases below are named for', () => {
    expect([9, 10].map((n) => longestRun(withRun(n)))).toEqual([9, 10])
    expect(longestDirectRepeat(REPEAT_15)).toBe(15)
    expect(longestDirectRepeat(REPEAT_14)).toBe(14)
    expect([HAIRPIN_LOOP_8, HAIRPIN_LOOP_50, HAIRPIN_LOOP_51, HAIRPIN_STEM_9].map((s) => hasInvertedRepeat(s, 10, 50))).toEqual([true, true, false, false])
    expect(hasInvertedRepeat(HAIRPIN_LOOP_51, 10, 51)).toBe(true) // the stem is there, 51 bases away
    expect(hasInvertedRepeat(HAIRPIN_STEM_9, 9, 50)).toBe(true)
    expect([GC_40_OF_50, GC_41_OF_50, GC_5_OF_50, GC_4_OF_50].map((s) => [s.length, gcOf(s)])).toEqual([[50, 40], [50, 41], [50, 5], [50, 4]])
    for (const s of [REPEAT_15, REPEAT_14, HAIRPIN_LOOP_8, HAIRPIN_LOOP_50, HAIRPIN_LOOP_51, HAIRPIN_STEM_9, GC_40_OF_50, GC_41_OF_50, GC_5_OF_50, GC_4_OF_50]) expect(s).toMatch(/^[ACGT]+$/)
  })
})

for (const host of HOSTS) {
  describe(`the default constraint set of ${host}`, () => {
    it('is a GC window of 20 to 55 % over the whole sequence, four positional screens, 1,000 iterations and a budget of 1,500 evaluations', () => {
      const cs = defaultConstraintSet(host)
      expect(cs.gc).toEqual({ gcMin: 0.2, gcMax: 0.55 })
      expect(cs.positional).toHaveLength(4)
      expect(cs.maxIterations).toBe(1000)
      expect(MAX_REPAIR_EVALUATIONS).toBe(1500)
      expect(cs.maxEvaluations).toBe(1500)
    })

    it('homopolymers: a run of 9 passes, a run of 10 is one violation of that run', () => {
      expect(kindsOf(host, withRun(9))).toEqual([])
      const v = violationsOf(host, withRun(10))
      expect(v.map((x) => [x.kind, x.start, x.end])).toEqual([['homopolymer', 8, 18]])
    })

    it('direct repeats: a stretch of 14 that stands twice passes, one of 15 is a violation at its second place', () => {
      expect(kindsOf(host, REPEAT_14)).toEqual([])
      const v = violationsOf(host, REPEAT_15)
      const unit = 'CTCGCGTCTAGTGGG'
      expect(v.map((x) => [x.kind, x.start, x.end])).toEqual([['repeat', REPEAT_15.lastIndexOf(unit), REPEAT_15.lastIndexOf(unit) + 15]])
    })

    it('hairpins: a stem of 10 with its reverse complement 8 or 50 bases on is a violation, 51 bases on and a stem of 9 are not', () => {
      expect(violationsOf(host, HAIRPIN_LOOP_8).map((x) => [x.kind, x.start, x.end])).toEqual([['hairpin', 8, 18]])
      expect(violationsOf(host, HAIRPIN_LOOP_50).map((x) => [x.kind, x.start, x.end])).toEqual([['hairpin', 8, 18]])
      expect(kindsOf(host, HAIRPIN_LOOP_51)).toEqual([])
      expect(kindsOf(host, HAIRPIN_STEM_9)).toEqual([])
    })

    it('local GC: a window of 50 with 40 or 5 G or C passes, one with 41 or 4 is a violation over the window', () => {
      expect(kindsOf(host, GC_40_OF_50)).toEqual([])
      expect(kindsOf(host, GC_5_OF_50)).toEqual([])
      expect(violationsOf(host, GC_41_OF_50).map((x) => [x.kind, x.start, x.end])).toEqual([['local_gc', 0, 50]])
      expect(violationsOf(host, GC_4_OF_50).map((x) => [x.kind, x.start, x.end])).toEqual([['local_gc', 0, 50]])
    })

    it('local GC: the window is 50 bases long: 50 bases of G and C are a violation, 49 of them are none', () => {
      const localGc = (dna: string) => violationsOf(host, dna).filter((v) => v.kind === 'local_gc')
      expect(localGc('GC'.repeat(25)).map((v) => [v.start, v.end])).toEqual([[0, 50]])
      expect(localGc('GC'.repeat(24) + 'G')).toEqual([])
    })

    // The window of the whole sequence is what the repair works towards: AT-rich and GC-rich codons of amino acids that have synonyms of the other kind, drawn by a seeded generator. The GC-rich
    // input holds a few AT-rich codons: a sequence that is GC-rich everywhere has every window of 50 over 80 % as well, and the repair of those uses up its budget before it reaches the global window.
    const codonsFrom = (pool: string[], n: number, seed: number) => {
      const rnd = mulberry32(seed)
      return Array.from({ length: n }, () => pool[Math.floor(rnd() * pool.length)]).join('')
    }
    const AT_RICH = ['AAA', 'AAT', 'ATT', 'TTA', 'TTT', 'TAT', 'GAA', 'GAT', 'CAA', 'CAT', 'ATA']
    const GC_RICH = ['GCC', 'GGC', 'CCC', 'GTC', 'ACC', 'CTC', 'CGC', 'TCC', 'GCG', 'GGG', 'CCG', 'AAA', 'GAA', 'TTA', 'ATT']

    it('the global GC is repaired into 20 to 55 %: an AT-rich input is raised to at least 20, a GC-rich one lowered to at most 55, the protein the same', () => {
      const cs = defaultConstraintSet(host)
      for (const [pool, seed] of [[AT_RICH, 5], [GC_RICH, 6]] as const) {
        const dna = codonsFrom([...pool], 80, seed)
        const before = gcOf(dna) / dna.length
        expect(pool === AT_RICH ? before < 0.2 : before > 0.55).toBe(true) // the input is outside the window, on the side the case is named for
        const r = repair(dna, cs, {})
        const after = gcOf(r.dna) / r.dna.length
        expect(after, pool === AT_RICH ? 'AT-rich' : 'GC-rich').toBeGreaterThanOrEqual(0.2)
        expect(after, pool === AT_RICH ? 'AT-rich' : 'GC-rich').toBeLessThanOrEqual(0.55)
        expect(r.unresolved.some((v) => v.kind === 'gc_global')).toBe(false)
        expect(translate(r.dna)).toBe(translate(dna))
      }
    })
  })
}
