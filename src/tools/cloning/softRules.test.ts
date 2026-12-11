// The lab's G/C rules choose between candidates, they do not condemn a design (28.10.2026, after the five verified Gibson builds failed the
// planner's old hard stops: pDC126 got no plan at all because its AT-rich terminator has no clamp of 3 G/C). What has to hold:
//   - a design the rules allow is exactly what it was (the strict pass is untouched and wins),
//   - only when there is none, a second pass takes the candidate that misses the rules least and NAMES the miss,
//   - uniqueness, the 15 nt join floor, the oligo limit stay hard,
//   - a near copy of an overlap in the pool (up to 12 % mismatches) is reported, never a reason to stop,
//   - a part of up to 70 bp rides on a neighbour's primer: one fragment less.
import { describe, expect, it } from 'vitest'
import { nearCopies } from './cloningMath'
import { chooseAnnealing, plainTpl, tplSlice } from './primerDesign'
import { chooseOverlap, circularPool } from './gibsonPlan'
import { planCloning } from './planCloning'
import { ALL_SITES, randomDna, part } from './cloningTestSequences'
import { DEFAULT_RULES, isFailure, type CloningPart, type CloningPlan } from './cloningTypes'
import { revComp } from '../../util/dna'

const plan = (parts: CloningPart[], chemistry: 'gibson' | 'typeIIS' | 'hybrid' = 'gibson', rules = {}): CloningPlan => {
  const p = planCloning(parts, { chemistry, gibson: { rules }, typeIIS: { rules }, hybrid: { rules } })
  if (isFailure(p)) throw new Error(`no plan: ${p.reason} | ${p.details.join(' ; ')}`)
  return p
}

describe('nearCopies', () => {
  const q = 'ACGTTGCAAGGCTTAACCGT'
  const filler = (n: number, seed: number) => randomDna(n, seed, [], 0.5)

  it('lists a site with a few mismatches, on either strand, and not the exact copy or one with too many', () => {
    const one = q.slice(0, 7) + (q[7] === 'A' ? 'C' : 'A') + q.slice(8)
    const three = [3, 9, 15].reduce((s, i) => s.slice(0, i) + (s[i] === 'A' ? 'C' : 'A') + s.slice(i + 1), q)
    const f1 = filler(100, 1)
    const f2 = filler(100, 2)
    const f3 = filler(100, 3)
    const pool = f1 + q + f2 + one + f3 + revComp(one) + filler(100, 4) + three + filler(100, 5)
    const posOne = f1.length + q.length + f2.length
    const posRev = posOne + one.length + f3.length
    // the exact copy (position 100) is not a near copy, and the three-mismatch site is beyond the budget of 2
    expect(nearCopies(pool, false, q, 2).map((h) => [h.position, h.strand, h.mismatches])).toEqual([
      [posOne, 1, 1],
      [posRev, -1, 1],
    ])
  })

  it('wraps the origin on a circle, and finds nothing when there is no budget', () => {
    const near = q.slice(0, 5) + (q[5] === 'A' ? 'C' : 'A') + q.slice(6)
    const body = filler(200, 7)
    const circle = near.slice(10) + body + near.slice(0, 10)
    expect(nearCopies(circle, true, q, 2)).toHaveLength(1)
    expect(nearCopies(circle, false, q, 2)).toHaveLength(0)
    expect(nearCopies(circle, true, q, 0)).toHaveLength(0)
  })
})

describe('the annealing part: rules first, a named miss only when there is no other way', () => {
  // an AT-rich template that no length can bring to 3 G/C in the last five nt
  const at = 'TTAAATATTTATAATTATTAATAATTTAAATAATATAATTTATATTAATTATTTAAAATATAATTAATATTTAATTAATAAATATTATTAAATTAATAATTTATTATAAA'
  const read = (n: number) => tplSlice(plainTpl(at), 0, n)

  it('refuses without the switch, and with it takes the candidate that misses least and says which rule it misses', () => {
    const strict = chooseAnnealing(plainTpl(at), read, 0, DEFAULT_RULES)
    expect(strict.ok).toBe(false)
    const soft = chooseAnnealing(plainTpl(at), read, 0, { ...DEFAULT_RULES, allowRuleMisses: true })
    expect(soft.ok).toBe(true)
    if (soft.ok) {
      expect(soft.choice.notes?.join(' ')).toMatch(/last five nt carry \d+ G\/C \(minimum 3\)/)
      expect(soft.choice.notes?.join(' ')).toMatch(/annealing part carries \d+ G\/C \(minimum 10\)/)
    }
  })

  it('never takes a part that passes the rules when one exists (no notes on a clean choice)', () => {
    const gc = randomDna(120, 11, [], 0.55)
    const r = chooseAnnealing(plainTpl(gc), (n) => tplSlice(plainTpl(gc), 0, n), 0, { ...DEFAULT_RULES, allowRuleMisses: true })
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.choice.notes).toBeUndefined()
  })
})

describe('a plan the rules allow is the plan it was', () => {
  it('is identical with and without the switch, and says nothing about misses', () => {
    const parts = [part('a', 700, 21), part('b', 600, 22), part('v', 1500, 23)]
    const strict = plan(parts)
    const withSwitch = plan(parts, 'gibson', { allowRuleMisses: true })
    expect(withSwitch.primers.map((p) => p.sequence)).toEqual(strict.primers.map((p) => p.sequence))
    expect(withSwitch.junctions.map((j) => j.sequence)).toEqual(strict.junctions.map((j) => j.sequence))
    expect(strict.warnings.filter((w) => /rule:/.test(w))).toEqual([])
  })
})

describe('a plan the rules refuse is made with the misses named', () => {
  it('an overlap with too few G/C is taken when no other overlap is unique, and the junction says so', () => {
    // an AT-rich stretch on both sides of every junction: no overlap of 20 nt can carry 10 G/C
    const parts = [part('a', 500, 31, 0.04), part('b', 500, 32, 0.04), part('v', 1500, 33)]
    const p = plan(parts)
    expect(p.verification.circleEqualsTarget).toBe(true)
    expect(p.warnings.join(' ')).toMatch(/Junction .* \| .*: the overlap carries \d+ G\/C \(minimum 10\)/)
  })

  it('is made even where no unique overlap exists at all: the best possible overlap, labelled with its copies, and the simulation names the problem', () => {
    const repeat = randomDna(200, 41, ALL_SITES)
    // the same 200 bp as two parts: every overlap between them occurs twice in the pool (a requirement revised 10.12.2026: this was a refusal, "no unique overlap up to 60 nt")
    const parts = [{ id: 'a', name: 'a', sequence: repeat }, { id: 'b', name: 'b', sequence: repeat }, part('v', 900, 42)]
    for (const allowRuleMisses of [false, true]) {
      const p = planCloning(parts, { chemistry: 'gibson', gibson: { stages: 'single', rules: { allowRuleMisses } } })
      expect(isFailure(p), `allowRuleMisses ${allowRuleMisses}`).toBe(false)
      if (!isFailure(p)) {
        expect(p.warnings.join(' ')).toMatch(/Junction a \| b: the overlap occurs 2 times in the construct/)
        expect(p.verification.problems.join(' ')).toMatch(/the overlap between a and b \(\d+ nt\) occurs 2 times/)
        // the junction offers both sides to the switch, as the best possible ones, and says what they lack
        const j = p.junctions.find((x) => x.leftPart === 'a' && x.rightPart === 'b')!
        expect(j.weakOn).toEqual({ left: { kind: 'unique', upTo: 60 }, right: { kind: 'unique', upTo: 60 } })
      }
    }
  })
})

describe('a near copy of an overlap in the pool is reported', () => {
  it('names the junction, the mismatches and the position, and does not stop the plan', () => {
    const A = randomDna(600, 51, ALL_SITES)
    const B = randomDna(600, 52, ALL_SITES)
    const flip = (s: string, i: number) => s.slice(0, i) + (s[i] === 'A' ? 'C' : 'A') + s.slice(i + 1)
    // the vector holds a near copy of the end of A (one mismatch at 590) and of the start of B (one mismatch at 10): whichever carries the overlap has one
    let V = randomDna(1200, 53, ALL_SITES)
    V = V.slice(0, 200) + flip(A.slice(570, 600), 20) + V.slice(230)
    V = V.slice(0, 500) + flip(B.slice(0, 30), 10) + V.slice(530)
    const p = plan([{ id: 'a', name: 'a', sequence: A }, { id: 'b', name: 'b', sequence: B }, { id: 'v', name: 'v', sequence: V }])
    expect(p.verification.circleEqualsTarget).toBe(true)
    expect(p.warnings.join(' ')).toMatch(/Junction a \| b: the pool holds 1 near copy of the overlap \(closest: 1 mismatch of \d+ nt/)
  })
})

describe('a short part rides on a neighbour\'s primer', () => {
  it('a 60 bp part is carried, not amplified: four oligos instead of six', () => {
    const parts = [part('gene', 600, 61), part('linker', 60, 62), part('vector', 1200, 63)]
    const p = plan(parts)
    expect(p.verification.circleEqualsTarget).toBe(true)
    expect(p.parts.flatMap((s) => s.members ?? []).filter((m) => m.carried).map((m) => m.name)).toEqual(['linker'])
    expect(p.primers).toHaveLength(4)
  })

  it('a part over 70 bp is still amplified', () => {
    const parts = [part('gene', 600, 71), part('insert', 150, 72), part('vector', 1200, 73)]
    const p = plan(parts)
    expect(p.primers).toHaveLength(6)
  })
})

describe('chooseOverlap keeps the hard floors', () => {
  const target = randomDna(400, 81, [], 0.15)
  const left = { id: 'l', name: 'l', start: 0, length: 200 }
  const right = { id: 'r', name: 'r', start: 200, length: 200 }
  const pool = circularPool(target)
  // rules that no overlap can meet (100 G/C), so that the second pass, the one that may miss the rules, is the one that answers
  const unmeetable = { ...DEFAULT_RULES, minOverlapGc: 100 }
  const gcOf = (s: string) => [...s].filter((c) => c === 'G' || c === 'C').length

  it('with the rules out of reach the first pass has no answer and the second takes the unique overlap that misses them least, and says which rule it misses', () => {
    expect(chooseOverlap(target, left, right, pool, unmeetable)).toMatch(/^no overlap at l \| r \(last bases of l: fewer than 100 G\/C up to 60 nt; first bases of r: fewer than 100 G\/C up to 60 nt\)$/)
    const res = chooseOverlap(target, left, right, pool, { ...unmeetable, allowRuleMisses: true })
    if (typeof res === 'string') throw new Error(res)
    // the overlap is the last bases of the left molecule or the first bases of the right one, as long as it says (the junction lies at base 200), and it occurs once
    expect(res.sequence).toBe(res.carrier === 'left' ? target.slice(200 - res.length, 200) : target.slice(200, 200 + res.length))
    expect(pool(res.sequence)).toBe(1)
    expect(res.gc).toBe(gcOf(res.sequence))
    expect(res.notes).toEqual([`the overlap carries ${res.gc} G/C (minimum 100)`])
  })

  it('never takes an overlap shorter than the join floor of 15 nt even when the rules are being missed', () => {
    // the longest overlap the rules allow is 14 nt, below the floor: there is none, whatever the second pass would be willing to miss
    const tooShort = chooseOverlap(target, left, right, pool, { ...unmeetable, allowRuleMisses: true, maxOverlapLen: 14 })
    expect(tooShort).toMatch(/^no overlap at l \| r /)
    // with room for the floor itself the overlap is 15 nt, and it says that it is shorter than the rules ask for
    const atTheFloor = chooseOverlap(target, left, right, pool, { ...unmeetable, allowRuleMisses: true, maxOverlapLen: 15 })
    if (typeof atTheFloor === 'string') throw new Error(atTheFloor)
    expect(atTheFloor.length).toBe(15)
    expect(atTheFloor.notes).toContain('the overlap is 15 nt (minimum 20)')
  })
})
