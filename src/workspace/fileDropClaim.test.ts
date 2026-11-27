// The workspace swallows file drops in the capture phase; a window that handles files itself has
// to be able to stop that, and only for itself (issue #113).
import { describe, it, expect } from 'vitest'
import { claimsFileDrop, isFileDrag, FILE_DROP_CLAIM } from './fileDropClaim'

/** Minimal stand-in for the one DOM call the predicate makes. */
const node = (claimed: boolean) => ({ closest: (sel: string) => (claimed && sel === `[${FILE_DROP_CLAIM}]` ? {} : null) })

describe('claimsFileDrop', () => {
  it('is true inside a claiming window and false outside one', () => {
    expect(claimsFileDrop(node(true) as unknown as EventTarget)).toBe(true)
    expect(claimsFileDrop(node(false) as unknown as EventTarget)).toBe(false)
  })

  it('survives a target that is not an element at all', () => {
    // A drop can land on the document, and this runs inside a drag handler where a throw is
    // invisible — it must answer false, not blow up.
    expect(claimsFileDrop(null)).toBe(false)
    expect(claimsFileDrop({} as EventTarget)).toBe(false)
  })
})

describe('isFileDrag', () => {
  it('separates a file drag from a drag inside the app', () => {
    expect(isFileDrag({ dataTransfer: { types: ['Files'] } as unknown as DataTransfer })).toBe(true)
    expect(isFileDrag({ dataTransfer: { types: ['text/plain'] } as unknown as DataTransfer })).toBe(false)
    expect(isFileDrag({ dataTransfer: null })).toBe(false)
  })
})
