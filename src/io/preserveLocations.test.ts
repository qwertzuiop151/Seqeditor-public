// Location preservation (GenBank fidelity S2). The corpus number lives in the round-trip harness;
// these pin the two properties that decide whether this is safe: it must restore the SYNTAX of an
// unchanged feature, and it must keep its hands off a feature whose coordinates have moved.
import { describe, expect, it } from 'vitest'
import { applyOriginalLocations, collectOriginalLocations, wrapLocation } from './preserveLocations'

const SOURCE = `LOCUS       TEST                    5000 bp    DNA     circular SYN 31-JUL-2026
FEATURES             Location/Qualifiers
     CDS             join(100..200,300..400)
                     /gene="split"
     misc_feature    <1..500
                     /note="starts before the fragment"
     misc_feature    700..>900
                     /note="ends after"
     misc_RNA        order(1000..1100,1200..1300)
                     /note="order, not join"
     misc_binding    55^56
                     /note="between bases"
     promoter        2000..2100
                     /note="plain, nothing to remember"
ORIGIN
//
`

describe('collectOriginalLocations', () => {
  it('remembers exactly the locations the parser cannot reproduce', () => {
    const map = collectOriginalLocations(SOURCE)
    // lexicographic order: '7' (55) sorts before '<' (60), which sorts before 'j'
    expect(Object.values(map).flat().sort()).toEqual([
      '55^56',
      '700..>900',
      '<1..500',
      'join(100..200,300..400)',
      'order(1000..1100,1200..1300)',
    ])
  })

  it('does NOT remember a plain span or a plain complement', () => {
    const map = collectOriginalLocations(SOURCE)
    expect(Object.values(map)).not.toContain('2000..2100')
    expect(Object.values(collectOriginalLocations(
      'LOCUS x\nFEATURES\n     gene            complement(10..20)\n                     /note="n"\nORIGIN\n//\n',
    ))).toEqual([])
  })
})

describe('applyOriginalLocations', () => {
  const map = collectOriginalLocations(SOURCE)

  it('puts the syntax back on a feature the writer flattened', () => {
    // what a serializer without join support would emit for the same feature
    const flattened = `LOCUS       TEST                    5000 bp    DNA     circular SYN 31-JUL-2026
FEATURES             Location/Qualifiers
     CDS             100..400
                     /gene="split"
ORIGIN
//
`
    const out = applyOriginalLocations(flattened, map)
    expect(out).toContain('     CDS             join(100..200,300..400)')
    expect(out).toContain('/gene="split"')
  })

  it('restores the fuzzy and between-base forms', () => {
    const flat = `LOCUS x\nFEATURES\n     misc_feature    1..500\n                     /note="starts before the fragment"\n     misc_binding    55..56\n                     /note="between bases"\nORIGIN\n//\n`
    const out = applyOriginalLocations(flat, map)
    expect(out).toContain('<1..500')
    expect(out).toContain('55^56')
  })

  it('LEAVES A MOVED FEATURE ALONE — a wrong coordinate is worse than lost syntax', () => {
    // same feature, but the user shifted it: the key no longer matches, so nothing is pasted back
    const moved = `LOCUS x\nFEATURES\n     CDS             150..450\n                     /gene="split"\nORIGIN\n//\n`
    const out = applyOriginalLocations(moved, map)
    expect(out).toContain('     CDS             150..450')
    expect(out).not.toContain('join(')
  })

  it('is a no-op without a map', () => {
    const text = 'LOCUS x\nFEATURES\n     gene            1..10\nORIGIN\n//\n'
    expect(applyOriginalLocations(text, undefined)).toBe(text)
    expect(applyOriginalLocations(text, {})).toBe(text)
  })

  it('survives a round trip of its own: collect -> apply gives the source locations back', () => {
    const flattened = SOURCE
      .replace('join(100..200,300..400)', '100..400')
      .replace('<1..500', '1..500')
      .replace('700..>900', '700..900')
      .replace('order(1000..1100,1200..1300)', '1000..1300')
      .replace('55^56', '55..56')
    const out = applyOriginalLocations(flattened, map)
    for (const loc of ['join(100..200,300..400)', '<1..500', '700..>900', 'order(1000..1100,1200..1300)', '55^56'])
      expect(out).toContain(loc)
  })
})

describe('wrapLocation', () => {
  it('keeps a short location on the feature line', () => {
    expect(wrapLocation('CDS', 'join(1..2,3..4)')).toBe('     CDS             join(1..2,3..4)')
  })

  it('wraps a long one after a comma, indented to column 22', () => {
    const long = 'join(' + Array.from({ length: 12 }, (_, i) => `${i * 1000 + 1}..${i * 1000 + 500}`).join(',') + ')'
    const lines = wrapLocation('CDS', long).split('\n')
    expect(lines.length).toBeGreaterThan(1)
    expect(lines[0].length).toBeLessThanOrEqual(80)
    for (const l of lines.slice(1)) {
      expect(l.startsWith(' '.repeat(21))).toBe(true)
      expect(l.length).toBeLessThanOrEqual(80)
    }
    // nothing lost in the wrapping
    expect(lines.join('').replace(/\s+/g, '')).toBe('CDS' + long)
  })
})
