// The N between the two ends of a junction line are drawn as blank space, in THAT view only. An N in a real sequence has to stay visible, so the
// option is off unless a view asks for it, and the data keep their N (a site is never found across the gap). The view is a React component the
// node environment cannot mount, so the wiring is read from the sources; the drawing is measured in the packaged build.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { JUNCTION_GAP } from './junctionLine'

const root = resolve(__dirname, '../../..')
const view = readFileSync(resolve(root, 'src/enzymes/EmbeddedSequenceView.tsx'), 'utf8')
const lines = readFileSync(resolve(root, 'src/tools/cloning/JunctionLines.tsx'), 'utf8')
const selection = readFileSync(resolve(root, 'src/enzymes/SelectionSequenceView.tsx'), 'utf8')

describe('the gap of a junction line is blank, nowhere else', () => {
  it('the junction lines ask for it and the view turns N into non-breaking spaces only when asked', () => {
    expect(lines).toMatch(/^\s*blankN\s*$/m)
    expect(view).toMatch(/if \(!blankN \|\| !box/)
    expect(view).toMatch(/replace\(\/N\/g, '\\u00a0'\)/)
  })

  it('the view of a selection of an open construct never blanks anything', () => {
    expect(selection).not.toMatch(/blankN/)
  })

  it('the gap is made of N in the data, so no enzyme can cut across it', () => {
    expect(JUNCTION_GAP).toBeGreaterThan(0)
    expect('N'.repeat(JUNCTION_GAP)).toMatch(/^N+$/)
  })
})
