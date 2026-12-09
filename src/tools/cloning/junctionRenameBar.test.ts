// A primer bar of a junction line is renamed in the line itself, by double-click, like an annotation in a map. The embedded view is read-only, so
// OVE's own "Edit Feature" dialog opened there with every field greyed out (measured in the packaged 2.16.30: the name input is disabled) and the name
// could not be changed. The view hands the double-click to its host; the host decides what a bar stands for (`renamableOligoOfBar`) and renames the
// plan through the same path as the name field of the oligo list (the Name field of the dialog is made live by the fork, see renameOnlyAnnotation.test.ts). The view is a React component the node environment cannot mount: the wiring of
// the view is read from the sources, the double-click is measured in the packaged build, and what the junction lines answer for a bar is run in
// aPrimerBarOfAJunctionLineIsCopiedAndRenamedAsTheOligoItWasDrawnFromWhateverOtherOligosCarryItsName.test.tsx.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { revComp } from '../../util/dna'
import { junctionLine, renamableOligoOfBar } from './junctionLine'
import { bindingLengths } from './cloningViewModel'
import { planCloning } from './planCloning'
import { planTemplates } from './planTemplates'
import { isFailure } from './cloningTypes'
import { part } from './cloningTestSequences'

describe('which oligo a double-clicked bar of a junction line stands for', () => {
  const parts = [part('A', 900, 3), part('B', 700, 4), part('C', 800, 5)]
  const plan = planCloning(parts, { chemistry: 'typeIIS', typeIIS: { enzymes: ['SapI'] } })
  if (isFailure(plan)) throw new Error(plan.reason)
  const binding = bindingLengths(plan, planTemplates(plan, parts))

  it('every primer bar is its oligo, and no other bar (site, overhang, annealed) is any', () => {
    let primers = 0
    let others = 0
    for (const j of plan.junctions) {
      const r = junctionLine(plan, j, binding)
      if (!r.ok) throw new Error(r.reason)
      for (const f of Object.values(r.line.features)) {
        const oligo = renamableOligoOfBar(r.line, f, () => false)
        if (f.type === 'PCR_primer') {
          primers++
          expect(oligo?.name).toBe(f.name)
          // it is the oligo of the bar: the direction of the bar, and the bases drawn are the oligo whole
          expect(oligo!.direction).toBe(f.strand === 1 ? 'forward' : 'reverse')
          const drawn = r.line.sequence.slice(f.start, f.end + 1)
          expect(oligo!.sequence.toUpperCase()).toBe(f.strand === 1 ? drawn : revComp(drawn))
        } else {
          others++
          expect(oligo).toBeNull()
        }
      }
    }
    expect(primers).toBeGreaterThanOrEqual(2 * plan.junctions.length)
    expect(others).toBeGreaterThan(0)
  })

  it('an oligo of the lab keeps the name of its table, and a bar that is none of the line is no oligo', () => {
    const j = plan.junctions[0]
    const line = junctionLine(plan, j, binding)
    if (!line.ok) throw new Error(line.reason)
    const bars = Object.values(line.line.features).filter((f) => f.type === 'PCR_primer')
    expect(bars).toHaveLength(2)
    // the line drawn again from a plan in which the oligo of the first bar is one of the lab's tables
    const existing = renamableOligoOfBar(line.line, bars[0], () => false)!
    const withExisting = { ...plan, primers: plan.primers.map((p) => (p === existing ? { ...p, existing: true } : p)) }
    const again = junctionLine(withExisting, j, binding)
    if (!again.ok) throw new Error(again.reason)
    expect(renamableOligoOfBar(again.line, bars[0], () => false)).toBeNull()
    expect(renamableOligoOfBar(again.line, bars[1], () => false)?.name).toBe(bars[1].name)
    expect(renamableOligoOfBar(line.line, { id: 'not a bar of this line', type: 'PCR_primer' }, () => false)).toBeNull()
  })

  it('an oligo that the chosen list holds keeps the name of the list: its bar is no place to rename it, the other bar of the line stays renamable', () => {
    const line = junctionLine(plan, plan.junctions[0], binding)
    if (!line.ok) throw new Error(line.reason)
    const bars = Object.values(line.line.features).filter((f) => f.type === 'PCR_primer')
    const held = renamableOligoOfBar(line.line, bars[0], () => false)!
    // the list is asked by the bases of the oligo of the bar (sequence as the plan writes it), whatever the case of the list's cell
    const heldByList = (sequence: string) => sequence.toUpperCase() === held.sequence.toUpperCase()
    expect(renamableOligoOfBar(line.line, bars[0], heldByList)).toBeNull()
    expect(renamableOligoOfBar(line.line, bars[1], heldByList)?.name).toBe(bars[1].name)
  })
})

describe('the double-click is wired to the junction lines only', () => {
  const root = resolve(__dirname, '../../..')
  const lines = readFileSync(resolve(root, 'src/tools/cloning/JunctionLines.tsx'), 'utf8')
  const result = readFileSync(resolve(root, 'src/tools/cloning/PlanResult.tsx'), 'utf8')
  const selection = readFileSync(resolve(root, 'src/enzymes/SelectionSequenceView.tsx'), 'utf8')

  // that the view offers the rename for the double-clicked bar and leaves the dialog to OVE (the double-click is never taken over) is run on the mounted view in
  // theEmbeddedViewCopiesWhatItsHostSaysBlanksTheNOfAGapOnlyWhenAskedAndOffersTheRenameOfADoubleClickedBar.test.tsx
  it('no box of our own comes in front of the dialog of OVE', () => {
    expect(lines).not.toMatch(/usePrompt/)
  })

  // which oligo the lines rename for a bar is run in aPrimerBarOfAJunctionLineIsCopiedAndRenamedAsTheOligoItWasDrawnFromWhateverOtherOligosCarryItsName.test.tsx
  it("the plan result hands the junction lines the oligo list's own way to rename, and the dialog never asks", () => {
    // (the parts are handed over too, since 30.11.2026: the row of a part made by overlap extension carries the annotations of its source, as the assembly map does)
    // the props that follow (the side of an overlap, issue #241) are free: the pin is the four that make the rename of an oligo work
    expect(result).toMatch(/<JunctionLines plan=\{plan\} binding=\{binding\} listNames=\{listNames\} onRenamePrimer=\{onRenamePrimer\} parts=\{parts\}/)
    expect(selection).not.toMatch(/renameFeature/)
  })
})
