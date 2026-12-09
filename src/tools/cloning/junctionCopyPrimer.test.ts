// Ctrl+C on a primer of a junction line copies the oligo as it is ordered. A line draws each oligo over its whole length since 09.12.2026 (issue #237; before, only its 5' part, the tail and the first bases of the
// annealing part, so that the editor's own copy of the clicked stretch handed over 25 of 37 nt, measured in the packaged build), but it draws a reverse oligo as its reverse complement, on the top strand, so the
// editor's own copy of a clicked reverse primer is still not the oligo to paste into an order or the oligo list. A selection that is exactly a primer's drawing is found
// by `primerAtRange`, which hands back the oligo the bar was drawn from; anything else is left to the editor. What the junction lines hand over for a bar is run on the mounted lines in
// aPrimerBarOfAJunctionLineIsCopiedAndRenamedAsTheOligoItWasDrawnFromWhateverOtherOligosCarryItsName.test.tsx and what the view does with a copy event on the mounted view; the clipboard itself is measured in the packaged build.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { revComp } from '../../util/dna'
import { junctionLine, primerAtRange } from './junctionLine'
import { bindingLengths } from './cloningViewModel'
import { planCloning } from './planCloning'
import { planTemplates } from './planTemplates'
import { isFailure } from './cloningTypes'
import { part } from './cloningTestSequences'

describe('which oligo a selection on a junction line is', () => {
  it('the range of a primer is that primer, forward and reverse; a part of it, or another stretch, is none', () => {
    const parts = [part('A', 900, 3), part('B', 700, 4), part('C', 800, 5)]
    const plan = planCloning(parts, { chemistry: 'typeIIS', typeIIS: { enzymes: ['SapI'] } })
    if (isFailure(plan)) throw new Error(plan.reason)
    const binding = bindingLengths(plan, planTemplates(plan, parts))
    let strands = new Set<number>()
    let checked = 0
    for (const j of plan.junctions) {
      const r = junctionLine(plan, j, binding)
      if (!r.ok) throw new Error(r.reason)
      const feats = Object.values(r.line.features)
      for (const f of feats.filter((x) => x.type === 'PCR_primer')) {
        strands.add(f.strand)
        const oligo = primerAtRange(r.line, { start: f.start, end: f.end })
        expect(oligo?.name).toBe(f.name)
        // it is the oligo of the bar: its direction is the strand of the bar, and the bases drawn are the oligo whole (a reverse oligo is drawn as its reverse complement)
        expect(oligo!.direction).toBe(f.strand === 1 ? 'forward' : 'reverse')
        const drawn = r.line.sequence.slice(f.start, f.end + 1)
        expect(oligo!.sequence.toUpperCase()).toBe(f.strand === 1 ? drawn : revComp(drawn))
        // the bar is as long as the oligo; what is copied is the oligo as ordered, 5' to 3', which for a reverse oligo is not what the top strand under its bar reads
        expect(oligo!.sequence.length).toBe(f.end - f.start + 1)
        expect(primerAtRange(r.line, { start: f.start + 1, end: f.end })).toBeNull()
        checked++
      }
      for (const f of feats.filter((x) => x.type !== 'PCR_primer')) {
        const prim = feats.some((p) => p.type === 'PCR_primer' && p.start === f.start && p.end === f.end)
        if (!prim) expect(primerAtRange(r.line, { start: f.start, end: f.end })).toBeNull()
      }
    }
    expect([...strands].sort()).toEqual([-1, 1])
    expect(checked).toBe(2 * plan.junctions.length)
  })
})

describe('the copy of a primer is wired to the junction lines only', () => {
  const root = resolve(__dirname, '../../..')
  const selection = readFileSync(resolve(root, 'src/enzymes/SelectionSequenceView.tsx'), 'utf8')

  // what the view does with a copy event (capture phase, only where the host asks, the text the host names, the default copy kept off) is run on the mounted view in
  // theEmbeddedViewCopiesWhatItsHostSaysBlanksTheNOfAGapOnlyWhenAskedAndOffersTheRenameOfADoubleClickedBar.test.tsx; what the junction lines hand over for a bar is run in
  // aPrimerBarOfAJunctionLineIsCopiedAndRenamedAsTheOligoItWasDrawnFromWhateverOtherOligosCarryItsName.test.tsx
  it('the dialog of the enzymes cutting here never asks for a copy of its own', () => {
    expect(selection).not.toMatch(/copyOverride/)
  })
})
