// An N in a read is no difference from the construct, in the panel as in the aligner's statistics (review finding align-view-09).
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { countUnanimousDifferences } from './readAgreement'
import { overviewMarks } from './overviewMarks'

const ref = 'ACGTACGTACGTACGTACGT'
const withN = 'ACGTACGTANGTACGTACGT'
const withSub = 'ACGTACGTAAGTACGTACGT'

describe('N calls', () => {
  it('one read with an N: the reference row counts no difference and the Overview marks no substitution', () => {
    expect(countUnanimousDifferences(ref, [withN])).toBe(0)
    expect(overviewMarks(ref, [{ name: 'r', alignedSeq: withN }]).mismatches).toEqual([])
  })

  it('a real substitution still counts and is marked (control)', () => {
    expect(countUnanimousDifferences(ref, [withSub])).toBe(1)
    expect(overviewMarks(ref, [{ name: 'r', alignedSeq: withSub }]).mismatches).toEqual([9])
  })

  it('an N in one read does not make a substitution in another read unanimous or not: the N read is simply not evidence', () => {
    expect(countUnanimousDifferences(ref, [withN, withSub])).toBe(1)
  })

  it('the aligner statistics use the same predicate', () => {
    const src = readFileSync(new URL('../alignReads.ts', import.meta.url), 'utf8')
    expect(src).toMatch(/isNoCall\(r\)[\s\S]{0,40}isNoCall\(q\)/)
  })
})
