// The general qualifier restore (GenBank fidelity S3c). Two properties decide whether it is safe:
// it may only add what the FILE states, and its location key must stay identical to the one
// preserveLocations uses — a silent drift there would simply match nothing and look like "no losses".
import { describe, expect, it } from 'vitest'
import { qualifiersInText, restoreDroppedQualifiers, type QualifierBearer } from './restoreDroppedQualifiers'
import { locationKeyOf } from './preserveLocations'

const TEXT = `LOCUS       TEST                    5000 bp    DNA     circular SYN 31-JUL-2026
FEATURES             Location/Qualifiers
     rep_origin      complement(4253..4841)
                     /label="ori"
                     /direction=LEFT
                     /note="high-copy-number origin"
     CDS             join(100..200,300..400)
                     /gene="split"
                     /pseudo
                     /db_xref="GeneID:1"
                     /db_xref="GOA:X"
ORIGIN
//
`

describe('the location key matches preserveLocations exactly', () => {
  it('produces the same string for the same input', () => {
    // The inline copy is only safe while this holds.
    const keys = qualifiersInText(TEXT)
    expect(keys.has(locationKeyOf('rep_origin', 4253, 4841))).toBe(true)
    expect(keys.has(locationKeyOf('CDS', 100, 400))).toBe(true)
  })
})

describe('qualifiersInText', () => {
  it('reads quoted, bare and value-less qualifiers', () => {
    const q = qualifiersInText(TEXT).get(locationKeyOf('CDS', 100, 400))!
    expect(q.gene).toEqual(['split'])
    expect(q.pseudo).toEqual([''])
    expect(q.db_xref).toEqual(['GeneID:1', 'GOA:X'])
  })
})

describe('restoreDroppedQualifiers', () => {
  it('restores /direction, which the parser drops entirely', () => {
    const f: QualifierBearer[] = [{ type: 'rep_origin', name: 'ori', start: 4252, end: 4840, notes: { note: ['high-copy-number origin'] } }]
    expect(restoreDroppedQualifiers(TEXT, f)).toBe(1)
    expect(f[0].notes!.direction).toEqual(['LEFT'])
  })

  it('does NOT restore /label — the writer already emits it from the name', () => {
    const f: QualifierBearer[] = [{ type: 'rep_origin', name: 'ori', start: 4252, end: 4840, notes: {} }]
    restoreDroppedQualifiers(TEXT, f)
    expect(f[0].notes!.label).toBeUndefined()
  })

  it('never overwrites a qualifier the feature already carries', () => {
    const f: QualifierBearer[] = [{ type: 'rep_origin', name: 'ori', start: 4252, end: 4840, notes: { direction: ['RIGHT'] } }]
    restoreDroppedQualifiers(TEXT, f)
    expect(f[0].notes!.direction).toEqual(['RIGHT'])
  })

  it('matches a multi-segment feature on its first and last coordinate', () => {
    const f: QualifierBearer[] = [{ type: 'CDS', name: 'split', locations: [{ start: 99, end: 199 }, { start: 299, end: 399 }], notes: {} }]
    restoreDroppedQualifiers(TEXT, f)
    expect(f[0].notes!.gene).toEqual(['split'])
    expect(f[0].notes!.db_xref).toEqual(['GeneID:1', 'GOA:X'])
  })

  it('adds nothing to a feature the file does not describe', () => {
    const f: QualifierBearer[] = [{ type: 'CDS', name: 'elsewhere', start: 9000, end: 9100, notes: {} }]
    expect(restoreDroppedQualifiers(TEXT, f)).toBe(0)
  })
})

describe('/direction and arrowheadType must not both write the qualifier', () => {
  const TEXT2 = `LOCUS x 100 bp DNA circular SYN 31-JUL-2026
FEATURES             Location/Qualifiers
     misc_feature    40..60
                     /label="both"
                     /direction=BOTH
     rep_origin      10..30
                     /label="left"
                     /direction=LEFT
ORIGIN
//
`
  it('skips /direction when the parser already moved it into arrowheadType', () => {
    // Restoring it as well emits /direction TWICE — measured before this guard existed.
    const f: QualifierBearer[] = [{ type: 'misc_feature', name: 'both', start: 39, end: 59, arrowheadType: 'BOTH', notes: {} }]
    restoreDroppedQualifiers(TEXT2, f)
    expect(f[0].notes!.direction).toBeUndefined()
  })

  it('still restores it for LEFT and RIGHT, which leave arrowheadType undefined', () => {
    const f: QualifierBearer[] = [{ type: 'rep_origin', name: 'left', start: 9, end: 29, notes: {} }]
    restoreDroppedQualifiers(TEXT2, f)
    expect(f[0].notes!.direction).toEqual(['LEFT'])
  })
})
