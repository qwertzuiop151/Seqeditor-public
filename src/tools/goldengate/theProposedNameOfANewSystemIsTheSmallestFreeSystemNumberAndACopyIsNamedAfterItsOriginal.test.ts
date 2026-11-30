// The names a system starts with: a new system carries the proposed name "System <n>" (the smallest number no system of the list has), a copy carries "<name> (copy)", and neither is built in
// or stored. The editor opens on that name in rename mode (aNewSystemAndTheCopyOfOneStartInRenameModeWithTheProposedNameSelected.test.tsx); this file holds the names themselves.
import { describe, expect, it } from 'vitest'
import { COUNTER_SELECTION_MARKERS } from './counterSelection'
import { GOLDEN_GATE_SYSTEM, GREENGATE_SYSTEM, copyOfSystem, newSystemDraft, nextSystemName } from './overhangSystems'

const named = (...names: string[]) => names.map((name) => ({ name }))

describe('the name proposed for a new system', () => {
  it('is "System 1" where no system carries it, whatever the shipped ones are called', () => {
    expect(nextSystemName([])).toBe('System 1')
    expect(nextSystemName([GREENGATE_SYSTEM, GOLDEN_GATE_SYSTEM])).toBe('System 1')
  })

  it('is the smallest number that is free: a gap is filled before the list is counted past its end', () => {
    expect(nextSystemName(named('System 1'))).toBe('System 2')
    expect(nextSystemName(named('System 1', 'System 2', 'System 4'))).toBe('System 3')
    expect(nextSystemName(named('System 2', 'System 3'))).toBe('System 1')
  })

  it('reads a name as the user would: its case and the white space around it do not make a free name of a taken one', () => {
    expect(nextSystemName(named('system 1'))).toBe('System 2')
    expect(nextSystemName(named('  System 1  ', 'SYSTEM 2'))).toBe('System 3')
  })

  it('does not take a name that only contains the proposal', () => {
    expect(nextSystemName(named('System 1 (copy)', 'My System 1'))).toBe('System 1')
  })
})

describe('the draft of a new system', () => {
  it('carries the proposed name, the enzyme of the system on screen, no overhang and the usual placeholder genes, and is not built in', () => {
    const draft = newSystemDraft([GREENGATE_SYSTEM, GOLDEN_GATE_SYSTEM], 'BsmBI')
    expect(draft.name).toBe('System 1')
    expect(draft.enzyme).toBe('BsmBI')
    expect(draft.overhangs).toEqual([])
    expect(draft.placeholders).toEqual([...COUNTER_SELECTION_MARKERS])
    expect(draft.builtIn).toBeUndefined()
  })

  it('takes BsaI where no system is on screen, and an id no other system has', () => {
    const a = newSystemDraft([], undefined)
    const b = newSystemDraft([], undefined)
    expect(a.enzyme).toBe('BsaI')
    expect(a.id).not.toBe(b.id)
    expect(a.id).not.toBe(GREENGATE_SYSTEM.id)
  })
})

describe('the copy of a system', () => {
  it('is another system: a new id, the name followed by (copy), never built in, with the enzyme, the overhangs and the placeholder genes of the original', () => {
    const copy = copyOfSystem(GREENGATE_SYSTEM)
    expect(copy.id).not.toBe(GREENGATE_SYSTEM.id)
    expect(copy.name).toBe('GreenGate (copy)')
    expect(copy.builtIn).toBe(false)
    expect(copy.enzyme).toBe(GREENGATE_SYSTEM.enzyme)
    expect(copy.overhangs).toEqual(GREENGATE_SYSTEM.overhangs)
    expect(copy.placeholders).toEqual(GREENGATE_SYSTEM.placeholders)
  })

  it('leaves the original as it was', () => {
    const before = JSON.stringify(GREENGATE_SYSTEM)
    copyOfSystem(GREENGATE_SYSTEM)
    expect(JSON.stringify(GREENGATE_SYSTEM)).toBe(before)
  })
})
