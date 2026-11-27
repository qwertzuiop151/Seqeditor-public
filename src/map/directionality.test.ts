// Issue #88 — the three orientation states. The property that decides whether this is safe is the
// DEFAULT: most features in a normal GenBank record carry no /direction, and they must keep their
// arrow. Getting that wrong would strip the arrowhead off every feature of every NCBI file.
import { describe, expect, it } from 'vitest'
import { directionalityOf, directionQualifierValue } from './directionality'
import { annotationPath } from './shapes'

describe('directionalityOf', () => {
  it('defaults to uni for a feature that says nothing', () => {
    expect(directionalityOf({})).toBe('uni')
    expect(directionalityOf({ notes: {} })).toBe('uni')
    expect(directionalityOf(null)).toBe('uni')
    expect(directionalityOf({ notes: { note: ['just a note'] } })).toBe('uni')
  })

  it('reads the INSDC qualifier', () => {
    expect(directionalityOf({ notes: { direction: ['LEFT'] } })).toBe('uni')
    expect(directionalityOf({ notes: { direction: ['RIGHT'] } })).toBe('uni')
    expect(directionalityOf({ notes: { direction: ['BOTH'] } })).toBe('bi')
    expect(directionalityOf({ notes: { direction: ['NONE'] } })).toBe('none')
  })

  it("reads SnapGene's note convention", () => {
    expect(directionalityOf({ notes: { note: ['color: #ff8080; direction: BOTH'] } })).toBe('bi')
    expect(directionalityOf({ notes: { note: ['color: #ff8080; direction: LEFT'] } })).toBe('uni')
    // a colour-only note is NOT a statement about direction
    expect(directionalityOf({ notes: { note: ['color: #ff8080'] } })).toBe('uni')
  })

  it('is case- and whitespace-tolerant, and ignores a value it does not know', () => {
    expect(directionalityOf({ notes: { direction: [' both '] } })).toBe('bi')
    expect(directionalityOf({ notes: { direction: ['sideways'] } })).toBe('uni')
  })

  it('writes a qualifier only where the file needs one', () => {
    expect(directionQualifierValue('bi', true)).toBe('BOTH')
    expect(directionQualifierValue('none', true)).toBe('NONE')
    // uni writes nothing: the strand already says which way it points
    expect(directionQualifierValue('uni', true)).toBeNull()
    expect(directionQualifierValue('uni', false)).toBeNull()
  })
})

describe('annotationPath', () => {
  const corners = (d: string) => d.match(/-?\d+(\.\d+)?/g)!.map(Number)

  it('draws a plain rectangle for none — square at BOTH ends', () => {
    const d = annotationPath(0, 100, 0, 18, true, 7, 'none')
    // four corners, no mid-height point anywhere
    expect(d).toBe('M 0 0 L 100 0 L 100 18 L 0 18 Z')
  })

  it('draws one arrowhead for uni, pointing with the strand', () => {
    expect(annotationPath(0, 100, 0, 18, true, 7, 'uni')).toBe(annotationPath(0, 100, 0, 18, true, 7))
    const fwd = annotationPath(0, 100, 0, 18, true, 7, 'uni')
    const rev = annotationPath(0, 100, 0, 18, false, 7, 'uni')
    expect(fwd).not.toBe(rev)
    expect(fwd).toContain('L 100 9') // tip on the right
    expect(rev).toContain('L 0 9') // tip on the left
  })

  it('draws an arrowhead at both ends for bi', () => {
    const d = annotationPath(0, 100, 0, 18, true, 7, 'bi')
    expect(d).toContain('M 0 9') // tip on the left
    expect(d).toContain('L 100 9') // tip on the right
    // and it does not depend on the strand — both ends point out either way
    expect(annotationPath(0, 100, 0, 18, false, 7, 'bi')).toBe(d)
  })

  it('never lets two heads cross on a very short block', () => {
    const d = annotationPath(0, 6, 0, 18, true, 7, 'bi')
    const xs = corners(d).filter((_, i) => i % 2 === 0)
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(0)
    expect(Math.max(...xs)).toBeLessThanOrEqual(6)
  })
})

describe('arrowheadType — where the parser actually puts it', () => {
  it('reads BOTH and NONE off arrowheadType, because the parser deletes the note', () => {
    // bio-parsers converts /direction=BOTH|NONE into arrowheadType and removes notes.direction.
    // Reading only the note would report `uni` for every bidirectional feature ever opened.
    expect(directionalityOf({ arrowheadType: 'BOTH' })).toBe('bi')
    expect(directionalityOf({ arrowheadType: 'NONE' })).toBe('none')
  })

  it('ignores the strand values OVE also stores there', () => {
    expect(directionalityOf({ arrowheadType: 'TOP' })).toBe('uni')
    expect(directionalityOf({ arrowheadType: 'BOTTOM' })).toBe('uni')
  })

  it('lets arrowheadType win over a stale note', () => {
    expect(directionalityOf({ arrowheadType: 'NONE', notes: { direction: ['LEFT'] } })).toBe('none')
  })
})
