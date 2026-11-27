// /gene restore (GenBank fidelity S3b). The corpus number lives in the round-trip harness; these pin
// the property that matters most — it may only ever put back a /gene the FILE states, never invent one.
import { describe, expect, it } from 'vitest'
import { geneQualifiersInText, restoreGeneQualifier, type FeatureLike } from './restoreGeneQualifier'

const TEXT = `LOCUS       TEST                     100 bp    DNA     circular SYN 31-JUL-2026
FEATURES             Location/Qualifiers
     CDS             1..30
                     /gene="nad2"
                     /product="NADH dehydrogenase subunit 2"
     exon            1..10
                     /gene="nad2"
     misc_feature    40..50
                     /note="no gene here"
ORIGIN
        1 atgcatgcat
//
`

describe('geneQualifiersInText', () => {
  it('collects the key+gene pairs the file states', () => {
    expect(geneQualifiersInText(TEXT)).toEqual(new Set(['cds	nad2', 'exon	nad2']))
  })

  it('returns nothing for a file with no feature table', () => {
    expect(geneQualifiersInText('LOCUS x\n//\n').size).toBe(0)
  })
})

describe('restoreGeneQualifier', () => {
  it('restores /gene on the features that had it', () => {
    const features: FeatureLike[] = [
      { type: 'CDS', name: 'nad2', notes: { product: ['NADH dehydrogenase subunit 2'] } },
      { type: 'exon', name: 'nad2', notes: {} },
    ]
    expect(restoreGeneQualifier(TEXT, features)).toBe(2)
    expect(features[0].notes!.gene).toEqual(['nad2'])
    expect(features[1].notes!.gene).toEqual(['nad2'])
    // untouched
    expect(features[0].notes!.product).toEqual(['NADH dehydrogenase subunit 2'])
  })

  it('NEVER invents a /gene for a feature the file did not give one', () => {
    const features: FeatureLike[] = [{ type: 'misc_feature', name: 'no gene here', notes: {} }]
    expect(restoreGeneQualifier(TEXT, features)).toBe(0)
    expect(features[0].notes!.gene).toBeUndefined()
  })

  it('does not match on the name alone — the feature KEY has to agree too', () => {
    // "nad2" is a gene on CDS and exon in this file, but not on a promoter.
    const features: FeatureLike[] = [{ type: 'promoter', name: 'nad2', notes: {} }]
    expect(restoreGeneQualifier(TEXT, features)).toBe(0)
  })

  it('leaves a feature that already carries /gene alone', () => {
    const features: FeatureLike[] = [{ type: 'CDS', name: 'nad2', notes: { gene: ['something else'] } }]
    expect(restoreGeneQualifier(TEXT, features)).toBe(0)
    expect(features[0].notes!.gene).toEqual(['something else'])
  })

  it('handles an unquoted /gene value', () => {
    const t = TEXT.replace('/gene="nad2"', '/gene=nad2')
    expect(geneQualifiersInText(t).has('cds	nad2')).toBe(true)
  })
})
