// The N between the two ends of a junction line are drawn as blank space, in THAT view only. An N in a real sequence has to stay visible, so the
// option is off unless a view asks for it, and the data keep their N (a site is never found across the gap). That the lines ask for it is run on the mounted lines
// (theJunctionLinesAskTheViewFor...test.tsx), what the view then does with the rows it is given on the mounted view (theEmbeddedViewCopiesWhatItsHostSays...test.tsx); the drawing is measured in the packaged build.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { revComp } from '../../util/dna'
import { JUNCTION_GAP, junctionLine } from './junctionLine'
import { bindingLengths } from './cloningViewModel'
import { planCloning } from './planCloning'
import { planTemplates } from './planTemplates'
import { isFailure, type CloningPart } from './cloningTypes'
import { ALL_SITES, randomDna } from './cloningTestSequences'

const root = resolve(__dirname, '../../..')
const selection = readFileSync(resolve(root, 'src/enzymes/SelectionSequenceView.tsx'), 'utf8')

describe('the gap of a junction line is blank, nowhere else', () => {
  it('the view of a selection of an open construct never blanks anything', () => {
    expect(selection).not.toMatch(/blankN/)
  })

  it('the gap is made of N in the data, between the two ends and nowhere else, so no enzyme can cut across it', () => {
    const parts: CloningPart[] = [900, 700, 800].map((len, i) => ({ id: 'P' + i, name: 'P' + i, sequence: randomDna(len, 3 + i, ALL_SITES) }))
    const plan = planCloning(parts, { chemistry: 'typeIIS', typeIIS: { enzymes: ['SapI'] } })
    if (isFailure(plan)) throw new Error(plan.reason)
    const binding = bindingLengths(plan, planTemplates(plan, parts))
    let checked = 0
    for (const j of plan.junctions) {
      const r = junctionLine(plan, j, binding)
      if (!r.ok) throw new Error(r.reason)
      const seq = r.line.sequence
      const at = seq.indexOf('N')
      // the one block of N is JUNCTION_GAP long (a gap of none, or of other bases, would not be found here), and the ends on both sides of it are bases
      expect(JUNCTION_GAP).toBeGreaterThan(0)
      expect(at).toBeGreaterThan(0)
      expect(seq.slice(at, at + JUNCTION_GAP)).toBe('N'.repeat(JUNCTION_GAP))
      expect(seq.slice(0, at)).toMatch(/^[ACGT]+$/)
      expect(seq.slice(at + JUNCTION_GAP)).toMatch(/^[ACGT]+$/)
      // no recognition site of the five enzymes of the test parts lies over the gap, on either strand (a site is made of A, C, G and T only)
      for (const site of ALL_SITES) {
        for (const s of [site, revComp(site)]) {
          for (let i = seq.indexOf(s); i >= 0; i = seq.indexOf(s, i + 1)) expect(i + s.length <= at || i >= at + JUNCTION_GAP, `${site} at ${i}`).toBe(true)
        }
      }
      checked++
    }
    expect(checked).toBe(plan.junctions.length)
    expect(checked).toBeGreaterThan(0)
  })
})
