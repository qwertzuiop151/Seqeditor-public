// The names and the purpose lines a plan gives its oligos (whole-app review stage 2, package 6: core [12] and cc2-10).
//   [12]   existing oligos named "Primer 1" to "Primer 4" (a lab that kept the planner's numbers) and the numbers the planner makes up met: the plan held "Primer 1" and "Primer 3"
//          twice, so that the Tm gap, the binding length and a rename of the new oligo read the wrong one of the two, and renaming the new oligo renamed the existing one as well.
//   cc2-10 a primer of a Type IIS tube was labelled with the enzyme ("P3, left end (BsaI)") whatever its tail was; the outer primer of an arc that a Gibson reaction joins carries the
//          neighbouring arc's native bases, no recognition site.
import { describe, expect, it } from 'vitest'
import { revComp } from '../../util/dna'
import { enzymeGeometry } from './enzymeGeometry'
import { planCloning } from './planCloning'
import { ALL_SITES, randomDna, part } from './cloningTestSequences'
import { isFailure, type CloningPart } from './cloningTypes'

describe('the names of the oligos of one plan', () => {
  const partsWith = (nameOf: (k: number) => string): CloningPart[] =>
    [0, 1, 2, 3].map((k) => {
      const src = randomDna(1800, 5100 + k, ALL_SITES)
      const seq = src.slice(300, 800)
      return { id: 'p' + k, name: 'P' + k, sequence: seq, template: { sequence: src, circular: true, start: 300 }, fixedForward: seq.slice(0, 24), fixedForwardName: nameOf(k) }
    })
  // The search cuts four parts into the arcs (P3 + P0) and (P1 + P2) first. Each part has an oligo of the lab for its start, and the oligo of the part that starts an arc is its outer primer:
  // here those of P3 and P1, which carry the names "Primer 4" and "Primer 2", two of the numbers the planner makes up.
  const options = { chemistry: 'typeIIS' as const, typeIIS: { stages: 'two-step' as const } }
  const duplicates = (names: string[]) => [...new Set(names.filter((n, i) => names.indexOf(n) !== i))]

  it('are all different when the lab\'s own oligos carry the names the numbering hands out', () => {
    const plan = planCloning(partsWith((k) => 'Primer ' + (k + 1)), options)
    expect(isFailure(plan)).toBe(false)
    if (isFailure(plan)) return
    expect(plan.amplicons.map((a) => a.name)).toEqual(expect.arrayContaining(['P3 + P0', 'P1 + P2']))
    expect(plan.primers.filter((p) => p.existing).map((p) => p.name).sort()).toEqual(['Primer 2', 'Primer 4'])
    expect(duplicates(plan.primers.map((p) => p.name))).toEqual([])
    // the existing oligos keep the names the lab gave them
    for (const p of plan.primers.filter((q) => q.existing)) expect(['Primer 1', 'Primer 2', 'Primer 3', 'Primer 4']).toContain(p.name)
    // every PCR names its two primers apart
    for (const a of plan.amplicons) expect(new Set(a.primers).size).toBe(2)
  })

  it('numbering goes on past the taken ones, one after the other', () => {
    const plan = planCloning(partsWith((k) => 'Primer ' + (k + 1)), options)
    if (isFailure(plan)) throw new Error(plan.reason)
    const made = plan.primers.filter((p) => !p.existing).map((p) => Number(/^Primer (\d+)$/.exec(p.name)?.[1]))
    expect(made.every((n) => Number.isInteger(n))).toBe(true)
    expect(made.slice().sort((a, b) => a - b)).toEqual(made)
    expect(new Set(made).size).toBe(made.length)
    const held = plan.primers.filter((p) => p.existing).map((p) => Number(/^Primer (\d+)$/.exec(p.name)?.[1]))
    for (const n of made) expect(held).not.toContain(n)
  })

  it('stay as they were when the lab\'s names are not the planner\'s numbers', () => {
    const plan = planCloning(partsWith((k) => 'oLab' + (100 + k)), options)
    if (isFailure(plan)) throw new Error(plan.reason)
    expect(plan.primers.filter((p) => !p.existing).map((p) => p.name)).toEqual(plan.primers.filter((p) => !p.existing).map((_, i) => `Primer ${i + 1}`))
  })
})

describe('the purpose of a primer names an enzyme only where its tail carries the site', () => {
  it('in a hybrid plan, the outer primers of an arc that a Gibson reaction joins say so', () => {
    let named = 0
    let overlaps = 0
    // the five recognition sites the parts are made free of: the tail of a primer is told by them, not by what the plan says of itself
    const sitesIn = (tail: string, sites: string[]) => sites.filter((s) => tail.includes(s) || tail.includes(revComp(s)))
    for (let seed = 1; seed <= 40; seed++) {
      const n = 4 + (seed % 3)
      const parts: CloningPart[] = Array.from({ length: n }, (_, i) => part('P' + i, 500 + 40 * i, seed * 100 + i))
      const plan = planCloning(parts, { chemistry: 'hybrid' })
      if (isFailure(plan)) continue
      for (const p of plan.primers) {
        const labelled = /\((BsaI|BsmBI|BbsI|SapI|AarI|LguI|Esp3I|BpiI)[^)]*\)$/.exec(p.purpose)
        if (!labelled) continue
        named++
        // the label names the enzyme only where the tail holds that enzyme's site (either strand), as the enzyme library says the site is
        expect(p.enzyme, `${p.name}: ${p.purpose}`).toBeDefined()
        expect(sitesIn(p.tail.toUpperCase(), [enzymeGeometry(p.enzyme!)!.site]), `${p.name}: ${p.purpose}`).toHaveLength(1)
      }
      // a tail without a site is not called an enzyme's: it carries an overlap, and holds no recognition site of any enzyme the parts were made free of
      for (const p of plan.primers) {
        if (!p.tail || p.enzyme || p.existing) continue
        overlaps++
        expect(p.purpose).toMatch(/carries an overlap/)
        expect(sitesIn(p.tail.toUpperCase(), ALL_SITES), `${p.name}: ${p.purpose}`).toEqual([])
      }
    }
    expect(named).toBeGreaterThan(0)
    expect(overlaps).toBeGreaterThan(0)
  })
})
