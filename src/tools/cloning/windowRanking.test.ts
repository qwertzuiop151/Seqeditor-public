// Which overhang window the planner prefers (02.11.2026: one primer carries the whole overhang, as in Gibson, where one primer carries a
// whole overlap): a window that lies wholly in ONE part ranks before every window across the junction (some bases of each part), whatever their
// G/C. A window across the junction was the best by the old score for no reason beyond being nearest to the junction's centre, and it made the two
// primers of a junction each carry bases of the other part.
import { describe, expect, it } from 'vitest'
import { DEFAULT_RULES, type CloningPart } from './cloningTypes'
import { enzymeGeometry } from './enzymeGeometry'
import { junctionCandidates } from './typeIISWindows'
import { partTpl, prepareParts } from './prepareParts'
import { planCloning } from './planCloning'
import { isFailure } from './cloningTypes'
import { ALL_SITES, randomDna } from './cloningTestSequences'

const mk = (n: string, len: number, s: number): CloningPart => ({ id: n, name: n, sequence: randomDna(len, s, ALL_SITES) })
const straddles = (where: string) => / and first \d+ of /.test(where)

describe('the ranking of the overhang windows of a junction', () => {
  for (const enzyme of ['SapI', 'BsaI', 'BbsI']) {
    it(`${enzyme}: every window in one part comes before every window across the junction`, () => {
      const geo = enzymeGeometry(enzyme)!
      let junctions = 0
      let withBoth = 0
      for (let seed = 1; seed <= 12; seed++) {
        const prep = prepareParts([mk('A', 900, seed * 7), mk('B', 700, seed * 7 + 1), mk('C', 800, seed * 7 + 2)])
        if ('failed' in prep) throw new Error(prep.reason)
        const mols = prep.spans.map((x) => ({ id: x.id, name: x.name, start: x.start, length: x.length }))
        for (let i = 0; i < mols.length; i++) {
          const j = (i + 1) % mols.length
          const set = junctionCandidates(prep.target, mols[i], partTpl(prep, i), mols[j], partTpl(prep, j), geo, DEFAULT_RULES)
          const usable = set.candidates.filter((c) => !c.relaxed)
          junctions++
          const firstAcross = usable.findIndex((c) => straddles(c.where))
          const lastInOne = usable.map((c) => !straddles(c.where)).lastIndexOf(true)
          if (firstAcross >= 0 && lastInOne >= 0) {
            withBoth++
            expect(lastInOne, `${enzyme} seed ${seed} junction ${i}`).toBeLessThan(firstAcross)
          }
          // the best usable window is in one part whenever any window is
          if (usable.some((c) => !straddles(c.where))) expect(straddles(usable[0].where), `${enzyme} seed ${seed} junction ${i}`).toBe(false)
        }
      }
      expect(junctions).toBeGreaterThan(0)
      expect(withBoth).toBeGreaterThan(0) // the case the rule is about does occur
    })
  }

  it('a plan on random parts has its overhang wholly in one part at every junction', () => {
    let junctions = 0
    let across = 0
    for (let seed = 1; seed <= 12; seed++) {
      const plan = planCloning([mk('P1', 900, seed), mk('P2', 700, seed + 1), mk('P3', 1100, seed + 2), mk('P4', 800, seed + 3)], { chemistry: 'typeIIS', typeIIS: { enzymes: ['SapI'] } })
      if (isFailure(plan)) continue
      for (const j of plan.junctions) {
        junctions++
        if (straddles(j.where)) across++
      }
    }
    expect(junctions).toBeGreaterThan(20)
    // two overhangs of one reaction have to differ in two places, so a chain of choices can force a window across the junction; that is rare
    expect(across / junctions).toBeLessThan(0.1)
  })

  it('a window that is not next to the junction is described as it is, not as "the last bases"', () => {
    const geo = enzymeGeometry('SapI')!
    for (let seed = 1; seed <= 6; seed++) {
      const prep = prepareParts([mk('A', 900, seed * 5), mk('B', 700, seed * 5 + 1)])
      if ('failed' in prep) throw new Error(prep.reason)
      const mols = prep.spans.map((x) => ({ id: x.id, name: x.name, start: x.start, length: x.length }))
      const set = junctionCandidates(prep.target, mols[0], partTpl(prep, 0), mols[1], partTpl(prep, 1), geo, DEFAULT_RULES)
      for (const c of set.candidates) {
        const rel = (c.start - mols[1].start + prep.target.length * 2) % prep.target.length
        const before = rel > prep.target.length / 2 ? prep.target.length - rel : 0
        if (before > geo.overhangLen) expect(c.where, c.seq).toMatch(/nt before the end of/)
        if (before === geo.overhangLen) expect(c.where, c.seq).toMatch(/^last \d+ bases of/)
      }
    }
  })
})
