// The list of the differences of a read from its construct, read off the columns of an alignment (the alignment itself is the app's).
import { describe, expect, it } from 'vitest'
import { variantsOfRead } from './headlessReadVariants'

const identity = (n: number) => Array.from({ length: n }, (_, i) => i)

describe('variantsOfRead', () => {
  it('lists a mismatch at the position on the reference, with the read index of its base', () => {
    const r = variantsOfRead('ACGTACGT', 'ACGAACGT', identity(8), undefined, 8)
    expect(r.variants).toEqual([{ type: 'mismatch', position: 4, endPosition: 4, referenceBases: 'T', readBases: 'A', readIndex: 3 }])
    expect([...r.covered].slice(1, 9)).toEqual([1, 1, 1, 1, 1, 1, 1, 1])
  })
  it('makes one entry of a run of inserted bases, behind the reference position they follow', () => {
    const r = variantsOfRead('ACG--TACGT', 'ACGGGTACGT', identity(8), undefined, 8)
    expect(r.variants).toEqual([{ type: 'insertion', position: 3, endPosition: 3, referenceBases: '', readBases: 'GG', readIndex: 3 }])
  })
  it('makes one entry of a run of deleted bases, from the first deleted position to the last', () => {
    const r = variantsOfRead('ACGTTACGT', 'ACG--ACGT', identity(7), undefined, 9)
    expect(r.variants).toEqual([{ type: 'deletion', position: 4, endPosition: 5, referenceBases: 'TT', readBases: '', readIndex: 3 }])
    expect(r.covered[4]).toBe(1) // a deleted base lies inside what the read spans: covered, not "not reached"
  })
  it('does not call the end of the construct a deletion where the read does not reach', () => {
    const r = variantsOfRead('ACGTACGT', '--GTAC--', identity(4), undefined, 8)
    expect(r.variants).toEqual([])
    expect([...r.covered].slice(1, 9)).toEqual([0, 0, 1, 1, 1, 1, 0, 0])
  })
  it('does not call the stretch between the two pieces of a read across the origin a deletion', () => {
    // a read cut at the origin: its first piece covers the end of the construct, its second the start; the columns between them are not reached
    const r = variantsOfRead('ACGTACGTAC', 'AC------AC', identity(4), 2, 10)
    expect(r.variants).toEqual([])
  })
  it('lists nothing for a read that matches', () => {
    expect(variantsOfRead('ACGT', 'ACGT', identity(4), undefined, 4).variants).toEqual([])
  })
  it('skips an N of the read and an N of the construct', () => {
    expect(variantsOfRead('ACGT', 'ACNT', identity(4), undefined, 4).variants).toEqual([])
    expect(variantsOfRead('ACNT', 'ACGT', identity(4), undefined, 4).variants).toEqual([])
  })
})
