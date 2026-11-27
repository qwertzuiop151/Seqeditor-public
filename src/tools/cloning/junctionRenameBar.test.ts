// A primer bar of a junction line is renamed in the line itself, by double-click, like an annotation in a map. The embedded view is read-only, so
// OVE's own "Edit Feature" dialog opened there with every field greyed out (measured in the packaged 2.16.30: the name input is disabled) and the name
// could not be changed. The view hands the double-click to its host; the host decides what a bar stands for (`renamableOligoOfBar`) and renames the
// plan through the same path as the name field of the oligo list (the Name field of the dialog is made live by the fork, see renameOnlyAnnotation.test.ts). The view is a React component the node environment cannot mount: the wiring is
// read from the sources, the double-click is measured in the packaged build.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { junctionLine, renamableOligoOfBar } from './junctionLine'
import { bindingLengths } from './cloningViewModel'
import { planCloning } from './planCloning'
import { planTemplates } from './planTemplates'
import { isFailure, type CloningPart } from './cloningTypes'
import { ALL_SITES, randomDna } from './cloningTestSequences'

const mk = (n: string, len: number, s: number): CloningPart => ({ id: n, name: n, sequence: randomDna(len, s, ALL_SITES) })

describe('which oligo a double-clicked bar of a junction line stands for', () => {
  const parts = [mk('A', 900, 3), mk('B', 700, 4), mk('C', 800, 5)]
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
        const oligo = renamableOligoOfBar(plan, f)
        if (f.type === 'PCR_primer') {
          primers++
          expect(oligo?.name).toBe(f.name)
        } else {
          others++
          expect(oligo).toBeNull()
        }
      }
    }
    expect(primers).toBeGreaterThanOrEqual(2 * plan.junctions.length)
    expect(others).toBeGreaterThan(0)
  })

  it('an oligo of the lab keeps the name of its table, and a name that is no oligo of the plan is none', () => {
    const first = plan.primers[0]
    const withExisting = { ...plan, primers: plan.primers.map((p, i) => (i === 0 ? { ...p, existing: true } : p)) }
    expect(renamableOligoOfBar(withExisting, { name: first.name, type: 'PCR_primer' })).toBeNull()
    expect(renamableOligoOfBar(plan, { name: 'not an oligo of this plan', type: 'PCR_primer' })).toBeNull()
  })
})

describe('the double-click is wired to the junction lines only', () => {
  const root = resolve(__dirname, '../../..')
  const view = readFileSync(resolve(root, 'src/enzymes/EmbeddedSequenceView.tsx'), 'utf8')
  const lines = readFileSync(resolve(root, 'src/tools/cloning/JunctionLines.tsx'), 'utf8')
  const result = readFileSync(resolve(root, 'src/tools/cloning/PlanResult.tsx'), 'utf8')
  const selection = readFileSync(resolve(root, 'src/enzymes/SelectionSequenceView.tsx'), 'utf8')

  it('the view offers the rename for the double-clicked bar and leaves the dialog to OVE: the double-click is never taken over', () => {
    expect(view).toMatch(/doubleClickOverrides=\{doubleClickOverrides\}/)
    expect(view).toMatch(/featureDoubleClicked: \(\{ annotation \}/)
    expect(view).toMatch(/if \(onRename\) offerRename\(\{ id: bar\.id, name: bar\.name, onRename \}\)\s+else withdrawRename\(\)\s+return false/)
    expect(view).toMatch(/hasRename\s*\?/)
    // no box of our own in front of the dialog
    expect(lines).not.toMatch(/usePrompt/)
  })

  it("the junction lines offer the rename of an oligo through the oligo list's own path, and the dialog never asks", () => {
    expect(lines).toMatch(/renameFeature=\{/)
    expect(lines).toMatch(/renamableOligoOfBar\(plan, bar\)/)
    expect(lines).toMatch(/onRenamePrimer\(oligo\.sequence, name\)/)
    expect(result).toMatch(/<JunctionLines plan=\{plan\} binding=\{binding\} onRenamePrimer=\{onRenamePrimer\} \/>/)
    expect(selection).not.toMatch(/renameFeature/)
  })
})
