// Golden Gate window: what the assembly panel says where nothing can be assembled names the condition that holds. Whole-app review stage 2, ggB-07: the panel said "No parts selected."
// whenever the assembly could not be made, which is also so with four parts chosen and a system whose enzyme is unknown (the Clear button stood beside the sentence).
// The window cannot be mounted in the node test environment: this is the part of it that decides, and a source guard that the window uses it.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { noAssemblyMessage } from './assemblyState'

describe('the assembly panel while there is nothing to assemble', () => {
  // REVISED in the UI prototype P11: where none is chosen the panel says what to do (the sentence still stands for 0 parts only), not the state "No parts selected."
  it('says what to do only where no part is chosen', () => {
    expect(noAssemblyMessage(0)).toBe('Select a fragment to start the assembly.')
  })

  it('says how many are chosen otherwise', () => {
    expect(noAssemblyMessage(1)).toBe('One part selected.')
    expect(noAssemblyMessage(4)).toBe('4 parts selected.')
  })
})

describe('the window', () => {
  const view = readFileSync(new URL('./GoldenGateView.tsx', import.meta.url), 'utf8')

  it('prints the sentence from the number of parts chosen, not a fixed one', () => {
    expect(view).toMatch(/\{noAssemblyMessage\(selectedParts\.length\)\}/)
    expect(view).not.toMatch(/>No parts selected\.</)
    expect(view).not.toMatch(/>Select a fragment to start the assembly\.</)
  })

  it('shows the Clear button for the same count that the sentence reports', () => {
    expect(view).toMatch(/selectedParts\.length > 0 && \(/)
  })
})
