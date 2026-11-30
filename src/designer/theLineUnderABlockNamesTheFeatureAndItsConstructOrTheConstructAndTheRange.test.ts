// The line under the name of a block that holds a sequence (look variant S2, chosen 29.11.2026): the feature and its construct, or for a plain selection the construct and the range.
import { describe, expect, it } from 'vitest'
import { blockSourceLine } from './blockPart'
describe('the line under a block that holds a sequence (look variant S2, 29.11.2026)', () => {
  const base = { sequence: 'ACGT', source: 'pDC070.sbd: 120-980' }
  it('names the feature and its construct where the sequence was taken from a feature', () => {
    expect(blockSourceLine({ ...base, feature: 'CaMV 35S promoter' })).toBe('CaMV 35S promoter, pDC070.sbd')
  })
  it('names the construct and the range where it was a plain selection', () => {
    expect(blockSourceLine(base)).toBe('pDC070.sbd: 120-980')
  })
  it('keeps a construct name that holds a colon and a range with thousands separators', () => {
    expect(blockSourceLine({ sequence: 'ACGT', source: 'plan: v2.sbd: 1,120-2,980', feature: 'x' })).toBe('x, plan: v2.sbd')
  })
})
