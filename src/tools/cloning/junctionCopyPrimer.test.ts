// Ctrl+C on a primer of a junction line copies the WHOLE oligo. A line draws only the 5' part of each oligo (the tail and the first bases of the
// annealing part), so the editor's own copy of the clicked stretch would hand over a truncated oligo, 25 of 37 nt measured in the packaged build, and
// whoever pastes it into an order or the oligo list would order a primer that is too short. A selection that is exactly a primer's drawing is found
// by `primerAtRange`; anything else is left to the editor. The view is a React component the node environment cannot mount: the wiring is read from the
// sources, the clipboard is measured in the packaged build.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { junctionLine, primerAtRange } from './junctionLine'
import { bindingLengths } from './cloningViewModel'
import { planCloning } from './planCloning'
import { planTemplates } from './planTemplates'
import { isFailure, type CloningPart } from './cloningTypes'
import { ALL_SITES, randomDna } from './cloningTestSequences'

const mk = (n: string, len: number, s: number): CloningPart => ({ id: n, name: n, sequence: randomDna(len, s, ALL_SITES) })

describe('which oligo a selection on a junction line is', () => {
  it('the range of a primer is that primer, forward and reverse; a part of it, or another stretch, is none', () => {
    const parts = [mk('A', 900, 3), mk('B', 700, 4), mk('C', 800, 5)]
    const plan = planCloning(parts, { chemistry: 'typeIIS', typeIIS: { enzymes: ['SapI'] } })
    if (isFailure(plan)) throw new Error(plan.reason)
    const binding = bindingLengths(plan, planTemplates(plan, parts))
    let strands = new Set<number>()
    for (const j of plan.junctions) {
      const r = junctionLine(plan, j, binding)
      if (!r.ok) throw new Error(r.reason)
      const feats = Object.values(r.line.features)
      for (const f of feats.filter((x) => x.type === 'PCR_primer')) {
        strands.add(f.strand)
        expect(primerAtRange(r.line, { start: f.start, end: f.end })).toBe(f.name)
        // the oligo of the plan is longer than what is drawn: that is the point of copying it whole
        expect(plan.primers.find((p) => p.name === f.name)!.sequence.length).toBeGreaterThan(f.end - f.start + 1)
        expect(primerAtRange(r.line, { start: f.start + 1, end: f.end })).toBeNull()
      }
      for (const f of feats.filter((x) => x.type !== 'PCR_primer')) {
        const prim = feats.some((p) => p.type === 'PCR_primer' && p.start === f.start && p.end === f.end)
        if (!prim) expect(primerAtRange(r.line, { start: f.start, end: f.end })).toBeNull()
      }
    }
    expect([...strands].sort()).toEqual([-1, 1])
  })
})

describe('the copy of a primer is wired to the junction lines only', () => {
  const root = resolve(__dirname, '../../..')
  const view = readFileSync(resolve(root, 'src/enzymes/EmbeddedSequenceView.tsx'), 'utf8')
  const lines = readFileSync(resolve(root, 'src/tools/cloning/JunctionLines.tsx'), 'utf8')
  const selection = readFileSync(resolve(root, 'src/enzymes/SelectionSequenceView.tsx'), 'utf8')

  it('the view listens for copy in the capture phase and only where the host asks', () => {
    expect(view).toMatch(/if \(!hasCopyOverride \|\| !box\) return/)
    expect(view).toMatch(/const text = copyRef\.current\?\.\(sel\)/)
    expect(view).toMatch(/box\.addEventListener\('copy', onCopy, true\)/)
    expect(view).toMatch(/e\.clipboardData\?\.setData\('text\/plain', text\)/)
    expect(view).toMatch(/if \(text == null\) return/)
  })

  it('the junction lines hand over the whole oligo of the plan, and the dialog never asks', () => {
    expect(lines).toMatch(/copyOverride=\{/)
    expect(lines).toMatch(/primerAtRange\(r\.line, sel\)/)
    expect(lines).toMatch(/plan\.primers\.find\(\(p\) => p\.name === name\)\?\.sequence\.toUpperCase\(\)/)
    expect(selection).not.toMatch(/copyOverride/)
  })
})
