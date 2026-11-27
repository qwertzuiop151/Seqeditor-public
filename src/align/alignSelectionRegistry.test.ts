// The bases selected in an alignment window, as the top bar finds them (alignSelectionRegistry.ts).
import { describe, expect, it } from 'vitest'
import { alignSelectionOf, setAlignSelection, subscribeAlignSelection } from './alignSelectionRegistry'

describe('the alignment selection registry', () => {
  it('holds a selection per window payload and tells listeners when it changes', () => {
    const a = {}, b = {}
    let calls = 0
    const off = subscribeAlignSelection(() => calls++)
    setAlignSelection(a, { query: 'ACGT', bases: 4, title: 'pDK590 1-4 (read)' })
    expect(alignSelectionOf(a)?.query).toBe('ACGT')
    expect(alignSelectionOf(b)).toBeNull()
    expect(calls).toBe(1)
    setAlignSelection(b, null) // nothing there: nobody is told
    expect(calls).toBe(1)
    setAlignSelection(a, null)
    expect(alignSelectionOf(a)).toBeNull()
    expect(calls).toBe(2)
    off()
    setAlignSelection(a, { query: 'A', bases: 1, title: 't' })
    expect(calls).toBe(2)
  })
  it('answers null for anything that is not a payload object', () => {
    expect(alignSelectionOf(undefined)).toBeNull()
    expect(alignSelectionOf('x')).toBeNull()
  })
})
