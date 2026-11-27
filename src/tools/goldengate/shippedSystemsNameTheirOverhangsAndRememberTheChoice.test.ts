// Golden Gate systems: how an overhang is named in the window (the name of the system, "(rc)" where only its reverse complement is named, else the bases), where the order of the overhangs comes
// from, and which system the window starts with. Found by the mutation test of the core (dev/golden-gate/golden-gate-core-mutation-test.mjs): an unnamed overhang shown as an empty label and the
// system chosen at the start were held by the end-to-end gate alone, and the number an overhang is given in the order of its system by nothing.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { revComp } from '../../util/dna'
import { GOLDEN_GATE_SYSTEM, GREENGATE_SYSTEM, getSelectedSystemId, overhangLabel, overhangOrder, setSelectedSystemId } from './overhangSystems'

describe('the name of an overhang in the window', () => {
  it('is the name of the system for GreenGate, "(rc)" after it for the reverse complement, the bases where the system does not have it', () => {
    expect(overhangLabel(GREENGATE_SYSTEM, 'ACCT')).toBe('A')
    expect(overhangLabel(GREENGATE_SYSTEM, 'TAGG')).toBe('H')
    expect(overhangLabel(GREENGATE_SYSTEM, revComp('ACCT'))).toBe('A (rc)')
    expect(overhangLabel(GREENGATE_SYSTEM, 'AAAA')).toBe('AAAA')
  })

  it('is the bases for the common syntax, which has no names of its own, and the bases with "(rc)" for the reverse complement', () => {
    expect(overhangLabel(GOLDEN_GATE_SYSTEM, 'GGAG')).toBe('GGAG')
    expect(overhangLabel(GOLDEN_GATE_SYSTEM, revComp('GGAG'))).toBe('GGAG (rc)')
  })

  it('is the bases where there is no system', () => {
    expect(overhangLabel(undefined, 'ACCT')).toBe('ACCT')
  })
})

describe('the order of the overhangs of a system', () => {
  it('is the place each has in the list of the system, from 0: A is the first of GreenGate', () => {
    expect([...overhangOrder(GREENGATE_SYSTEM).entries()]).toEqual(GREENGATE_SYSTEM.overhangs.map((o, i) => [o.seq, i]))
    expect(overhangOrder(GREENGATE_SYSTEM).get('ACCT')).toBe(0)
    expect(overhangOrder(undefined).size).toBe(0)
  })
})

describe('the system the window starts with', () => {
  const store = new Map<string, string>()
  beforeEach(() => {
    store.clear()
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('is GreenGate until another one is chosen, and then the one that was chosen', () => {
    expect(getSelectedSystemId()).toBe(GREENGATE_SYSTEM.id)
    setSelectedSystemId(GOLDEN_GATE_SYSTEM.id)
    expect(getSelectedSystemId()).toBe(GOLDEN_GATE_SYSTEM.id)
  })
})
