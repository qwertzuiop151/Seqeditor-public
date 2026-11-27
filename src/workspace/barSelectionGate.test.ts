// Guards for issue #128: a module gated on a selection was grey with a selection sitting there.
//
// The defect was not in the predicate, it was in WHERE the answer came from: `barHasSelection` was
// computed during render, while Workspace subscribes to the OVE store for the undo/redo history
// signature ALONE. A selection changes `selectionLayer` and nothing else, so nothing re-rendered
// the bar and the answer stayed at whatever it was when the window opened - false.
//
// Two halves, because a unit test cannot mount Workspace (vitest runs `environment: 'node'`):
// the predicate is tested directly, and the WIRING is tested by reading the source, which is the
// only place the render-vs-subscribe distinction is visible at all.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { hasSelectionRange } from '../ove/selectionShape'

const workspaceSrc = readFileSync(new URL('./Workspace.tsx', import.meta.url), 'utf8')

describe('what counts as a selection', () => {
  it('is a range with both bounds set', () => {
    expect(hasSelectionRange({ start: 10, end: 40 })).toBe(true)
  })

  it('accepts an origin-spanning range, where start > end', () => {
    expect(hasSelectionRange({ start: 4300, end: 120 })).toBe(true)
  })

  it('rejects OVE’s "no range" and a missing slice alike', () => {
    expect(hasSelectionRange({ start: -1, end: -1 })).toBe(false)
    expect(hasSelectionRange(undefined)).toBe(false)
  })

  it('is the SAME expression selectors.ts uses for both of its answers, not a second copy', () => {
    // Reading the source rather than calling it: importing selectors.ts pulls in OVE's store, and
    // with it ui.css, which the node environment cannot parse.
    const src = readFileSync(new URL('../ove/selectors.ts', import.meta.url), 'utf8')
    expect(src).toContain("import { hasSelectionRange } from './selectionShape'")
    expect(src).toMatch(/getSelectionRange[\s\S]{0,240}hasSelectionRange\(sl\)/)
    expect(src).toMatch(/sliceHasSelectionRange[\s\S]{0,240}hasSelectionRange\(slice\?\.selectionLayer\)/)
    // and nobody re-inlines the bounds check beside them
    expect(src).not.toMatch(/sl\.start >= 0 && sl\.end >= 0/)
  })
})

describe('the top bar SUBSCRIBES to it', () => {
  it('reads the selection through useOveSelector, not during render', () => {
    const line = workspaceSrc.split('\n').find((l) => l.includes('const barHasSelection'))
    expect(line, 'barHasSelection must still exist').toBeTruthy()
    expect(line).toContain('useOveSelector')
  })

  it('never goes back to calling getSelectionRange for the bar state', () => {
    // The old expression, pinned negatively so the regression cannot return as someone's cleanup
    // (the requirement turned round, so the assertion did too).
    expect(workspaceSrc).not.toMatch(/barHasSelection\s*=\s*!!focusedId/)
    expect(workspaceSrc).not.toMatch(/barHasSelection[^\n]*getSelectionRange/)
  })
})
