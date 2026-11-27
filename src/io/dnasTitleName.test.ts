// Issue #132: the names DNASTAR states in `/dnas_title` were dropped by the parser, so twelve of
// GUS5tel.gbk's twenty-six annotations reached the app — and then a rebuilt .sbd — as "Untitled
// Feature". These pin what may be renamed and, just as important, what may NOT.
import { describe, it, expect } from 'vitest'
import { applyDnasTitleNames, dnasTitleOf, isUnnamed, type NamableAnnotation } from './dnasTitleName'

const ann = (name: string | undefined, notes?: Record<string, unknown>): NamableAnnotation => ({ name, notes })

describe('isUnnamed', () => {
  it('recognises the parser placeholders and an empty name', () => {
    for (const n of ['Untitled Feature', 'untitled feature', 'Untitled Part', 'Untitled Primer', '', '   '])
      expect(isUnnamed(ann(n))).toBe(true)
    expect(isUnnamed(ann(undefined))).toBe(true)
  })

  it('leaves a real name alone, including one that merely contains the word', () => {
    for (const n of ['oDC130', 'Untitled Feature v2', 'my untitled construct region'])
      expect(isUnnamed(ann(n))).toBe(false)
  })
})

describe('dnasTitleOf', () => {
  it('reads the qualifier as a string or as a folded one-element array', () => {
    expect(dnasTitleOf(ann('', { dnas_title: 'oDC130' }))).toBe('oDC130')
    expect(dnasTitleOf(ann('', { dnas_title: ['oDC151'] }))).toBe('oDC151')
  })

  it('treats an EMPTY qualifier as no name — the real files carry blank ones', () => {
    // `/pair=""` sits beside `/dnas_title` in every DNASTAR primer block, so a blank value is a
    // measured case, not a hypothetical: naming a feature '' would replace one placeholder with a
    // worse one.
    expect(dnasTitleOf(ann('', { dnas_title: '' }))).toBeNull()
    expect(dnasTitleOf(ann('', { dnas_title: '   ' }))).toBeNull()
    expect(dnasTitleOf(ann('', { dnas_title: 42 }))).toBeNull()
    expect(dnasTitleOf(ann('', {}))).toBeNull()
    expect(dnasTitleOf(ann(''))).toBeNull()
  })
})

describe('applyDnasTitleNames', () => {
  it('names exactly the annotations the parser left unnamed', () => {
    const anns = [
      ann('Untitled Feature', { dnas_title: 'oDC130', primer: 'AAATGC' }),
      ann('oJF1533', { note: 'oJF1533' }),
      ann('Untitled Feature', { note: 'something' }),
    ]
    expect(applyDnasTitleNames(anns)).toBe(1)
    expect(anns.map((a) => a.name)).toEqual(['oDC130', 'oJF1533', 'Untitled Feature'])
  })

  it('never overrules a name the parser already found', () => {
    const anns = [ann('oDC050', { dnas_title: 'something else' })]
    expect(applyDnasTitleNames(anns)).toBe(0)
    expect(anns[0].name).toBe('oDC050')
  })

  it('KEEPS the qualifier in the notes — it is what the file says, and saving writes the file back', () => {
    const a = ann('Untitled Feature', { dnas_title: 'oDC131' })
    applyDnasTitleNames([a])
    expect(a.notes?.dnas_title).toBe('oDC131')
  })
})
