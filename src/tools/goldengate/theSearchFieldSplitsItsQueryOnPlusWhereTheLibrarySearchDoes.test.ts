// The search field of the Golden Gate window and the library search read "+" the same way, because they split their query in ONE place (`featureTerms` in librarySearch.ts); the
// matcher of the window had a split of its own (whole-app review, level G, A6). What the two have to agree on is which texts are a query of several features, and the example both
// fields show has to be one. Fragments are written out by hand; every expected verdict follows from them.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { COMBINED_FEATURE_EXAMPLE, isCombinedFeatureQuery } from '../../search/librarySearch'
import { fragmentMatcher, type IndexedFragment } from './fragmentIndex'

const frag = (annotations: string[]): IndexedFragment =>
  ({ partId: 'x', partName: 'pX', left: 'GGAG', right: 'TGAC', siteCount: 0, haystack: ['px', ...annotations].join('\n'), annotations }) as IndexedFragment

// the words "alpha" and "beta" stand in two annotations of this fragment, and "gamma" in a third: one term "alpha beta" finds no annotation that holds both, while the plain query
// "alpha beta gamma" finds all three words somewhere in the fragment
const spread = frag(['alpha', 'beta', 'gamma'])

describe('a text is a query of several features for the library search and for the Golden Gate window alike', () => {
  const TEXTS: [text: string, combined: boolean][] = [
    ['alpha beta gamma', false],
    ['alpha beta +', false], // a plus with nothing after it while typing
    ['+ alpha beta', false],
    ['  +  alpha beta  +  ', false],
    ['alpha beta + gamma', true],
    ['alpha beta ++ gamma', true], // an empty term between two plus signs is dropped
    ['alpha beta+gamma', true],
    ['alpha beta\t+ gamma', true], // other white space around the plus sign
    ['alpha beta\n+\ngamma', true],
  ]

  for (const [text, combined] of TEXTS) {
    it(`${JSON.stringify(text)} is ${combined ? '' : 'not '}a combination`, () => {
      expect(isCombinedFeatureQuery(text)).toBe(combined)
      // plain: its words may stand anywhere in the fragment; combined: the words of the term "alpha beta" have to stand in ONE annotation, and no annotation holds both
      expect(fragmentMatcher(text)(spread)).toBe(!combined)
    })
  }
})

describe('the example the two search fields show', () => {
  it('is a query of several features for both of them: found where each term has an annotation, not where one has none', () => {
    expect(isCombinedFeatureQuery(COMBINED_FEATURE_EXAMPLE)).toBe(true)
    expect(fragmentMatcher(COMBINED_FEATURE_EXAMPLE)(frag(['gfp\ncds', 'nos terminator\nterminator']))).toBe(true)
    expect(fragmentMatcher(COMBINED_FEATURE_EXAMPLE)(frag(['gfp\ncds', 'camv terminator\nterminator']))).toBe(false)
  })
})

describe('the split on "+"', () => {
  const read = (file: string) => readFileSync(new URL(file, import.meta.url), 'utf8')

  it('is written once: in librarySearch.ts, not again in fragmentIndex.ts', () => {
    expect(read('../../search/librarySearch.ts').match(/\.split\('\+'\)/g)?.length).toBe(1)
    expect(read('./fragmentIndex.ts')).not.toMatch(/\.split\('\+'\)/)
  })
})
