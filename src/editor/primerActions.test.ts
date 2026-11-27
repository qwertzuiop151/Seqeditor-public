// The "primer created (N nt)" toast states the length of the primer it made, also when the selection
// wraps the origin of a circular construct (whole-app review packet 3, seqview-and-editor-05/06:
// start 4990, end 9 on 5000 bp gave "11 nt" for a 20 nt primer).
import { describe, it, expect, vi, beforeEach } from 'vitest'

const seqData = { sequence: 'ACGT'.repeat(1250), circular: true, features: {}, primers: {} as Record<string, unknown> }
vi.mock('../ove/selectors', () => ({ getSeqData: () => seqData }))
vi.mock('./annotationEdits', () => ({
  mutateBucket: (_ed: string, _bucket: string, fn: (cur: Record<string, unknown>) => Record<string, unknown>) => {
    seqData.primers = fn(seqData.primers)
  },
}))

import { createPrimerFromSelection } from './primerActions'

const toasts: string[] = []
beforeEach(() => {
  toasts.length = 0
  ;(globalThis as unknown as { window: unknown }).window = { toastr: { success: (m: string) => toasts.push(m), warning: (m: string) => toasts.push(m) } }
})

describe('createPrimerFromSelection toast length', () => {
  it('plain selection 100..119 reports 20 nt', () => {
    createPrimerFromSelection(100, 119, true, 'ed')
    expect(toasts[0]).toBe('Forward primer created (20 nt).')
  })
  it('origin-spanning selection 4990..9 on 5000 bp reports 20 nt', () => {
    createPrimerFromSelection(4990, 9, true, 'ed')
    expect(toasts[0]).toBe('Forward primer created (20 nt).')
  })
})
