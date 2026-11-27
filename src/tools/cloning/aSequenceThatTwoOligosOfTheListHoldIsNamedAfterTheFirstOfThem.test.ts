// An oligo whose sequence the list already holds keeps the name it has there (oligoNumbering.ts namesForNew); where the list holds that sequence twice under two names, the FIRST of them is the name.
// Found by the mutation test of the Custom cloning core (stage 2, level D): letting the last one give the name was seen by no unit test.
import { describe, expect, it } from 'vitest'
import { namesForNew } from './oligoNumbering'

describe('namesForNew', () => {
  const A = 'ACGTTGCAAGGCTTAACCGTACGTTAGC'
  it('names an oligo that the list holds twice after the first of the two rows', () => {
    const r = namesForNew([{ name: 'oDC002', sequence: A }, { name: 'oDC003', sequence: A }, { name: 'oDC004', sequence: 'GGGGGGGGGGCCCCCCCCCC' }], [{ sequence: A }], [])
    expect(r).toEqual({ names: ['oDC002'], reused: 1 })
  })
})
