// What the annealing-part search says when it finds none, and what it tries before it says so (whole-app review stage 2, package 6: core finding [9] and cc1b-02).
//   [9]    a tail that leaves no room for the shortest annealing part is a refusal of its own: the answer used to be "the template is shorter than the shortest
//          annealing part" for a 500 bp template, because the search loop never ran and the first, default reason was never replaced.
//   cc1b-02  with the G/C rules accepted as labels, only the twelve best-ranked candidates were tested for a unique 3' end; where every candidate misses by the same
//          amount (an A/T-only stretch) a unique candidate that ranks later was never looked at, and the refusal named the G/C rules, not the 3' end.
import { describe, expect, it } from 'vitest'
import { ALL_SITES, randomDna } from './cloningTestSequences'
import { DEFAULT_RULES } from './cloningTypes'
import { forgetAnnealingAnswers, forwardAnnealing, plainTpl, reverseAnnealing, type Tpl } from './primerDesign'
import { revComp } from '../../util/dna'

describe('a tail that leaves no room for an annealing part', () => {
  const long = randomDna(500, 5, ALL_SITES)
  const { maxPrimerLen, minAnnealLen } = DEFAULT_RULES

  it('is named as such, never as a template that is too short (forward and reverse, at the edge and far beyond it)', () => {
    for (const tail of [maxPrimerLen - minAnnealLen + 1, maxPrimerLen - minAnnealLen + 5, maxPrimerLen]) {
      for (const r of [forwardAnnealing(plainTpl(long), 0, tail, DEFAULT_RULES), reverseAnnealing(plainTpl(long), long.length, tail, DEFAULT_RULES)]) {
        expect(r.ok).toBe(false)
        if (r.ok) continue
        expect(r.reason).not.toMatch(/shorter than the shortest annealing part/)
        expect(r.reason).toContain(`${tail} nt`)
        expect(r.reason).toMatch(/no room/)
      }
    }
  })

  it('a template that really is too short still says so', () => {
    const r = forwardAnnealing(plainTpl(randomDna(15, 5, ALL_SITES)), 0, 25, DEFAULT_RULES)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.reason).toBe('the template is shorter than the shortest annealing part')
  })

  it('a tail that still fits is judged by the rules, as before', () => {
    const r = forwardAnnealing(plainTpl(long), 0, maxPrimerLen - minAnnealLen, DEFAULT_RULES)
    if (!r.ok) expect(r.reason).not.toMatch(/no room|shorter than/)
  })
})

describe('the pass that accepts the G/C rules as labels', () => {
  // an A/T-only run in which every 12-mer is unique on both strands (built base by base from a fixed order of choices)
  function uniqueAtRun(len: number, seed: number): string {
    let x = seed >>> 0
    const coin = () => {
      x = (Math.imul(x, 1103515245) + 12345) & 0x7fffffff
      return (x >> 8) & 1
    }
    let s = ''
    const seen = new Set<string>()
    while (s.length < len) {
      let placed = false
      for (const b of coin() ? ['A', 'T'] : ['T', 'A']) {
        const t = s + b
        if (t.length >= 12) {
          const k = t.slice(-12)
          const rc = revComp(k)
          if (seen.has(k) || seen.has(rc) || k === rc) continue
          seen.add(k)
          seen.add(rc)
        }
        s = t
        placed = true
        break
      }
      if (!placed) throw new Error('run generator stuck')
    }
    return s
  }
  // how often the 3' 12-mer of `ann` occurs in the circular `src`, both strands (plain loops)
  function threePrimeCopies(src: string, ann: string): number {
    const t = ann.slice(-12)
    const rc = revComp(t)
    const ring = src + src.slice(0, 11)
    let n = 0
    for (let i = 0; i < src.length; i++) {
      const w = ring.slice(i, i + 12)
      if (w === t) n++
      if (w === rc) n++
    }
    return n
  }
  const RUN = uniqueAtRun(140, 7)
  const REST = randomDna(900, 5, ALL_SITES)
  const TAIL = 25
  // bases 8..39 of the run are in the source a second time: every candidate whose 3' 12-mer lies there (lengths 20 to 40) is not unique
  const src = RUN + REST.slice(0, 300) + RUN.slice(8, 40) + REST.slice(300)
  const tpl: Tpl = { seq: src, circular: true, offset: 0, length: 400 }
  const misses = { ...DEFAULT_RULES, allowRuleMisses: true }

  it('the set-up has what the check needs: every candidate misses alike, and the first unique 3\' end ranks behind the twelfth candidate', () => {
    const lengths: number[] = []
    for (let n = DEFAULT_RULES.minAnnealLen; TAIL + n <= DEFAULT_RULES.maxPrimerLen; n++) lengths.push(n)
    expect(lengths.every((n) => !/[GC]/.test(src.slice(0, n)))).toBe(true)
    const firstUnique = lengths.findIndex((n) => threePrimeCopies(src, src.slice(0, n)) === 1)
    expect(firstUnique).toBeGreaterThanOrEqual(12)
  })

  it('takes the shortest candidate with a unique 3\' end whatever its rank, and still names the G/C rules it misses', () => {
    forgetAnnealingAnswers()
    const r = forwardAnnealing(tpl, 0, TAIL, misses)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(threePrimeCopies(src, r.choice.annealing)).toBe(1)
    // the shortest unique one (every shorter candidate has a 3' end that occurs twice)
    for (let n = DEFAULT_RULES.minAnnealLen; n < r.choice.annealing.length; n++) expect(threePrimeCopies(src, src.slice(0, n))).toBeGreaterThan(1)
    expect(r.choice.notes).toHaveLength(2)
  })

  it('a refusal in that pass names the 3\' end among its reasons (the G/C rules alone are no reason: they are accepted)', () => {
    forgetAnnealingAnswers()
    // a template whose every A/T-only candidate ends in a stretch that occurs twice
    const twice = RUN.slice(0, 60)
    const doubled = twice + REST.slice(0, 200) + twice + REST.slice(200)
    const t: Tpl = { seq: doubled, circular: false, offset: 0, length: 60 }
    const r = forwardAnnealing(t, 0, TAIL, misses)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.reason).toMatch(/not unique/)
  })
})
