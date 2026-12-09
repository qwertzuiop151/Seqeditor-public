// A part that lies in a repeat of its template is planned, never refused for its 3' end.
//
// Issues #243 and #240 (08.12.2026): a part of a mitogenome map ("repeat 2", 4713 bp) lies in a repeat of the genome, so no candidate annealing part has a unique 3' end, and the planner answered "No plan".
// Parts of a mitogenome are amplified routinely, so the uniqueness of the 3' end is a label like the G/C rules: the planner takes the best candidate by the other rules, and the primer says how many
// sites its 3' end matches (the PCR check of the plan then lists the products). The first pass of the planner is unchanged: where a unique 3' end exists it is taken, whatever the repeat does elsewhere.
//
// The count of sites is read here by plain loops over both strands, not by `siteCount` of the app.
import { describe, expect, it } from 'vitest'
import { forgetAnnealingAnswers, forwardAnnealing, reverseAnnealing, plainTpl, type Tpl } from './primerDesign'
import { planCloning } from './planCloning'
import { ALL_SITES, part, randomDna, rc } from './cloningTestSequences'
import { DEFAULT_RULES, isFailure, type CloningPart } from './cloningTypes'

const soft = { ...DEFAULT_RULES, allowRuleMisses: true }
/** The rules of the last attempt of the planner: the G/C rules as labels, and the uniqueness of the 3' end a label too. */
const shared = { ...soft, allowSharedEnds: true }

/** How often the last `k` nt of `primer` occur in the circular `genome`, both strands (plain loops). */
function sitesOf3PrimeEnd(genome: string, primer: string, k = 12): number {
  const t = primer.slice(-k)
  const tRc = rc(t)
  const ring = genome + genome.slice(0, k - 1)
  let n = 0
  for (let i = 0; i < genome.length; i++) {
    const w = ring.slice(i, i + k)
    if (w === t) n++
    if (w === tRc) n++
  }
  return n
}
const gcOf = (s: string) => [...s].filter((c) => c === 'G' || c === 'C').length

// a genome of 10.4 kb with a repeat of 1.6 kb, twice, in the same direction
const REPEAT = randomDna(1600, 101, ALL_SITES)
const UNIQUE_A = randomDna(3000, 102, ALL_SITES)
const UNIQUE_B = randomDna(3200, 103, ALL_SITES)
const UNIQUE_C = randomDna(1600, 104, ALL_SITES)
const GENOME = UNIQUE_A + REPEAT + UNIQUE_B + REPEAT + UNIQUE_C
const COPY_AT = UNIQUE_A.length

describe('the annealing part of an end whose template holds the part twice', () => {
  const tpl: Tpl = { seq: GENOME, circular: true, offset: COPY_AT, length: REPEAT.length }

  it('set-up: every candidate of both ends has a 3′ end that occurs twice, and the first pass refuses it for that', () => {
    forgetAnnealingAnswers()
    const f = forwardAnnealing(tpl, 0, 25, DEFAULT_RULES)
    const r = reverseAnnealing(tpl, REPEAT.length, 25, DEFAULT_RULES)
    expect(f.ok).toBe(false)
    expect(r.ok).toBe(false)
    expect(f.ok ? '' : f.reason).toMatch(/not unique/)
    for (let n = 20; 25 + n <= 120; n++) {
      expect(sitesOf3PrimeEnd(GENOME, REPEAT.slice(0, n))).toBe(2)
      expect(sitesOf3PrimeEnd(GENOME, rc(REPEAT.slice(REPEAT.length - n)))).toBe(2)
    }
  })

  it('the pass that accepts the G/C rules as labels still refuses it: only the last attempt of the planner takes a 3′ end that is not unique', () => {
    forgetAnnealingAnswers()
    const f = forwardAnnealing(tpl, 0, 25, soft)
    expect(f.ok).toBe(false)
    expect(f.ok ? '' : f.reason).toMatch(/not unique/)
  })

  it('the last attempt takes the shortest part that meets the G/C rules and says that its 3′ end matches 2 sites', () => {
    forgetAnnealingAnswers()
    const f = forwardAnnealing(tpl, 0, 25, shared)
    expect(f.ok).toBe(true)
    if (!f.ok) return
    // the shortest length that meets the G/C rules, found here by a plain scan
    const expectedLength = Array.from({ length: 100 }, (_, i) => 20 + i).find((n) => gcOf(REPEAT.slice(0, n)) >= 10 && gcOf(REPEAT.slice(n - 5, n)) >= 3)!
    expect(f.choice.annealing).toBe(REPEAT.slice(0, expectedLength))
    expect(f.choice.notes).toEqual([`its 3′ end matches 2 sites of the template (last 12 nt, both strands)`])
    expect(sitesOf3PrimeEnd(GENOME, f.choice.annealing)).toBe(2)

    const r = reverseAnnealing(tpl, REPEAT.length, 25, shared)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.choice.annealing).toBe(rc(REPEAT.slice(REPEAT.length - r.choice.annealing.length)))
    expect(r.choice.notes?.at(-1)).toBe(`its 3′ end matches 2 sites of the template (last 12 nt, both strands)`)
  })

  it('a G/C rule that no candidate meets is refused where the rules are strict, and a label next to the sites where they are labels too', () => {
    forgetAnnealingAnswers()
    // the first 90 bases of the repeat are A/T only: with a tail of 25 the longest candidate is 95 nt, so none carries the 10 G/C the rules ask for; the template holds the repeat twice
    const atRun = 'ATTAATAATTTAATATTAAATTATATAATTAATATATAATTATAAATATTAATTAATAATATTAATATAATTATTAATAATTTAAT'.slice(0, 90)
    const unit = atRun + randomDna(300, 111, ALL_SITES)
    const genome = randomDna(900, 112, ALL_SITES) + unit + randomDna(700, 113, ALL_SITES) + unit
    const t: Tpl = { seq: genome, circular: true, offset: 900, length: unit.length }
    const strictGc = forwardAnnealing(t, 0, 25, { ...DEFAULT_RULES, allowSharedEnds: true })
    expect(strictGc.ok).toBe(false)
    expect(strictGc.ok ? '' : strictGc.reason).toMatch(/fewer than 10 G\/C/)
    const labelled = forwardAnnealing(t, 0, 25, shared)
    expect(labelled.ok).toBe(true)
    if (!labelled.ok) return
    expect(labelled.choice.notes!.length).toBeGreaterThanOrEqual(2)
    expect(labelled.choice.notes![0]).toMatch(/^the annealing part carries \d+ G\/C \(minimum 10\)$/)
    expect(labelled.choice.notes?.at(-1)).toMatch(/^its 3′ end matches \d+ sites of the template \(last 12 nt, both strands\)$/)
  })

  it('a part whose 3′ end is unique keeps its plain answer, with no label, whatever the rules say', () => {
    forgetAnnealingAnswers()
    const own = plainTpl(randomDna(400, 105, ALL_SITES))
    const f = forwardAnnealing(own, 0, 25, shared)
    expect(f.ok).toBe(true)
    if (f.ok) expect(f.choice.notes).toBeUndefined()
  })

  it('the count stops where counting would take long: a template of copies of one unit names "at least 50"', () => {
    forgetAnnealingAnswers()
    const unit = randomDna(60, 106, ALL_SITES)
    const many: Tpl = { seq: unit.repeat(80), circular: false, offset: 0, length: unit.length }
    const f = forwardAnnealing(many, 0, 25, shared)
    expect(f.ok).toBe(true)
    if (f.ok) expect(f.choice.notes?.at(-1)).toBe(`its 3′ end matches at least 50 sites of the template (last 12 nt, both strands)`)
  })

  it('a candidate with an ambiguity code has no site and is no candidate: the refusal stays', () => {
    forgetAnnealingAnswers()
    const amb: Tpl = { seq: 'N'.repeat(30) + randomDna(200, 107, ALL_SITES), circular: false, offset: 0, length: 30 }
    const f = forwardAnnealing(amb, 0, 25, shared)
    expect(f.ok).toBe(false)
  })
})

describe('the plan of a list whose middle part lies in a repeat of its template', () => {
  const copy: CloningPart = { id: 'R', name: 'repeat 2', sequence: REPEAT, template: { sequence: GENOME, circular: true, start: COPY_AT, name: 'mitogenome map' } }
  const list: CloningPart[] = [part('A', 700, 108), copy, part('B', 700, 109)]

  for (const chemistry of ['gibson', 'typeIIS'] as const) {
    it(`${chemistry}: a plan comes out (it was "No plan"), and each end of the part names its sites`, () => {
      forgetAnnealingAnswers()
      const plan = planCloning(list, { chemistry, ...(chemistry === 'typeIIS' ? { typeIIS: { stages: 'single' as const } } : {}) })
      if (isFailure(plan)) throw new Error(`no plan: ${plan.reason}`)
      const ends = plan.primers.filter((p) => p.template === 'repeat 2')
      expect(ends).toHaveLength(2)
      for (const p of ends) {
        expect(p.warning).toContain('its 3′ end matches 2 sites of the template (last 12 nt, both strands)')
        expect(sitesOf3PrimeEnd(GENOME, p.annealing)).toBe(2)
      }
      // The product the plan takes for the part is the one the primers were designed for (the one of the copy it was cut from), not a pair of sites taken from two copies: it is derived here
      // from the part's own bases by plain concatenation (forward primer, the part between the two annealing parts, the reverse primer read back), and the simulated circle is the construct.
      const f = ends.find((p) => p.direction === 'forward')!
      const r = ends.find((p) => p.direction === 'reverse')!
      const from = REPEAT.indexOf(f.annealing)
      const upTo = REPEAT.indexOf(rc(r.annealing))
      expect(from).toBeGreaterThanOrEqual(0)
      expect(upTo).toBeGreaterThan(from)
      const amplicon = plan.amplicons.find((a) => a.name === 'repeat 2')!
      expect(amplicon.sequence).toBe(f.sequence + REPEAT.slice(from + f.annealing.length, upTo) + rc(r.sequence))
      expect(plan.verification.circleEqualsTarget).toBe(true)
      // the other products of the PCR are told, with how many there are (two copies: the copy it was cut from and the other one, and the pairs across)
      expect(plan.verification.problems.some((s) => /^repeat 2: \d+ PCR products with Primer \d+ \+ Primer \d+ \(/.test(s))).toBe(true)
      // the others are as before: no label on the primers of the unique parts
      expect(plan.primers.filter((p) => p.template !== 'repeat 2').every((p) => !(p.warning ?? '').includes('sites of the template'))).toBe(true)
    })
  }
})
