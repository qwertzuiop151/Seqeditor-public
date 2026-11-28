// A near copy of an overlap is reported with its place in the CONSTRUCT, whichever reaction found it (whole-app review stage 2, package 6, cc1b-04): the note of a two-step plan counted
// from the first base of the arc being joined ("position 811" for what lies at 1311 of the construct and was reported as 1311 by the one-reaction plan of the same parts).
import { describe, expect, it } from 'vitest'
import { linearPool } from './gibsonPlan'
import { planCloning } from './planCloning'
import { ALL_SITES, randomDna } from './cloningTestSequences'
import { isFailure } from './cloningTypes'
import { revComp } from '../../util/dna'

describe('the pool of a staged reaction', () => {
  it('reports a near copy where it lies in the construct, also when the arc being joined crosses the origin', () => {
    const circle = randomDna(400, 11, ALL_SITES)
    const q = circle.slice(0, 20)
    // the arc starts at construct position 300 and runs over the origin: its molecule is circle[300..400) + circle[0..100)
    const arc = circle.slice(300) + circle.slice(0, 100)
    // a near copy (one substitution) of q written into the arc at arc position 150 would lie at construct position 50: here the arc holds it at 130, which is construct 30
    const near = q.slice(0, 7) + (q[7] === 'A' ? 'C' : 'A') + q.slice(8)
    const arcWithCopy = arc.slice(0, 130) + near + arc.slice(150)
    const hits = linearPool(arcWithCopy, 300, 400).near!(q, 2)
    expect(hits.map((h) => [h.position, h.strand, h.mismatches])).toContainEqual([30, 1, 1])
    // without the place of the arc the position is the one inside it
    expect(linearPool(arcWithCopy).near!(q, 2).map((h) => h.position)).toContain(130)
    expect(revComp(near)).not.toBe(near)
  })
})

describe('a staged Gibson plan', () => {
  // four parts of 500 bp; a copy of the 120 bases around the junction P1 | P2, every tenth base substituted, is written into P2 at offset 250 (construct position 1251, 1-based)
  const P = [1, 2, 3, 4].map((s) => randomDna(500, s, ALL_SITES, 0.55))
  const around = P[1].slice(440) + P[2].slice(0, 60)
  const sub: Record<string, string> = { A: 'C', C: 'A', G: 'T', T: 'G' }
  const copy = [...around].map((b, i) => (i % 10 === 9 ? sub[b] : b)).join('')
  const p2 = P[2].slice(0, 250) + copy + P[2].slice(370)
  const parts = [P[0], P[1], p2, P[3]].map((s, k) => ({ id: 'P' + k, name: 'P' + k, sequence: s }))
  const noteOf = (warnings: string[]) => warnings.find((w) => /^Junction P1 \| P2: the pool holds .* near cop/.test(w))
  const positionIn = (note: string | undefined) => Number(/position (\d+)/.exec(note ?? '')?.[1])

  it('names the same place as the one-reaction plan of the same parts', () => {
    const single = planCloning(parts, { chemistry: 'gibson', gibson: { stages: 'single' } })
    const staged = planCloning(parts, { chemistry: 'gibson', gibson: { stages: 'two-step' } })
    expect(isFailure(single) || isFailure(staged)).toBe(false)
    if (isFailure(single) || isFailure(staged)) return
    // the search cuts four parts into the arcs (P3 + P0) and (P1 + P2) first: P1 | P2 is joined inside the second arc, in a first reaction of its own, so its note is made from the pool of that arc
    expect(staged.junctions.find((j) => j.leftPart === 'P1' && j.rightPart === 'P2')?.stage).toBe(1)
    expect(staged.junctions.map((j) => `${j.leftPart}|${j.rightPart}`)).toContain('P3 + P0|P1 + P2')
    const a = positionIn(noteOf(single.warnings))
    const b = positionIn(noteOf(staged.warnings))
    expect(a).toBe(1311)
    expect(b).toBe(a)
  })
})
