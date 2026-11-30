// UI prototype F6/N5/R61: the blue moves with the state of the Align reads window.
import { describe, expect, it } from 'vitest'
import { alignNextStep, alignUnavailableReason } from './alignNextStep'

const s = (o: Partial<Parameters<typeof alignNextStep>[0]>) => ({ readCount: 0, chosenCount: 0, phase: 'idle' as const, stale: false, busy: false, ...o })

describe('the one next step of Align reads', () => {
  it('empty: Add reads', () => expect(alignNextStep(s({}))).toBe('add'))
  it('reads listed: Align', () => expect(alignNextStep(s({ readCount: 6, chosenCount: 6 }))).toBe('align'))
  it('result shown: Export', () => expect(alignNextStep(s({ readCount: 6, chosenCount: 6, phase: 'done' }))).toBe('export'))
  it('result no longer current: Align again', () => expect(alignNextStep(s({ readCount: 6, chosenCount: 5, phase: 'done', stale: true }))).toBe('align'))
  it('while aligning or reading: nothing blue', () => {
    expect(alignNextStep(s({ readCount: 6, chosenCount: 6, phase: 'aligning' }))).toBeNull()
    expect(alignNextStep(s({ busy: true }))).toBeNull()
  })
})

describe('why Align is grey (N5)', () => {
  it('names the missing step', () => {
    expect(alignUnavailableReason({ readCount: 0, chosenCount: 0, busy: false })).toBe('Add at least one read')
    expect(alignUnavailableReason({ readCount: 3, chosenCount: 0, busy: false })).toBe('Select at least one read')
    expect(alignUnavailableReason({ readCount: 3, chosenCount: 2, busy: false })).toBeNull()
  })
})
