// The search field of the Golden Gate window at its boundaries: an overhang typed as 3 to 8 bases (at either end of a fragment, either strand), a pair "A-B" of the system read either way round, words that
// are all needed, features combined with "+", and what can precede the end of a chain. Found by the mutation test of the core (dev/golden-gate/golden-gate-core-mutation-test.mjs): the length of the
// overhang a search takes for bases, the strand of a pair, and `every` against `some` of words and terms could each be changed without a failure of any test of the module. Fragments are written out by
// hand (name, overhangs, the text a search reads); every expected verdict follows from them.
import { describe, expect, it } from 'vitest'
import { revComp } from '../../util/dna'
import { fragmentMatcher, fragmentsInto, type IndexedFragment } from './fragmentIndex'
import type { OverhangSystem } from './overhangSystems'

const frag = (over: Partial<IndexedFragment> = {}): IndexedFragment => ({ partId: 'x', partName: 'pX', left: 'GGAG', right: 'TGAC', haystack: 'px', annotations: [], siteCount: 0, ...over }) as IndexedFragment
const system: OverhangSystem = { id: 's', name: 's', enzyme: 'BsaI', overhangs: [{ seq: 'ACCT', name: 'A' }, { seq: 'AACA', name: 'B' }] }

describe('an overhang typed as bases', () => {
  it('is searched from 3 bases (an enzyme that leaves 3, SapI) to 8 bases, at the left end and at the right end', () => {
    expect(fragmentMatcher('ACC')(frag({ left: 'ACC', right: 'TTG' }))).toBe(true)
    expect(fragmentMatcher('ACC')(frag({ left: 'TTG', right: 'ACC' }))).toBe(true)
    expect(fragmentMatcher('ACGTACGT')(frag({ left: 'ACGTACGT', right: 'TTGTTGTT' }))).toBe(true)
    expect(fragmentMatcher('ACC')(frag({ left: 'TTG', right: 'TTT' }))).toBe(false)
  })

  it('is searched as it reads on the other strand too: the reverse complement of either end', () => {
    expect(fragmentMatcher('ACC')(frag({ left: revComp('ACC'), right: 'TTG' }))).toBe(true)
    expect(fragmentMatcher('ACC')(frag({ left: 'TTG', right: revComp('ACC') }))).toBe(true)
  })

  it('is no overhang where it is shorter than 3 bases or longer than 8: those words are searched in the text only', () => {
    expect(fragmentMatcher('AC')(frag({ left: 'AC', right: 'TT' }))).toBe(false)
    expect(fragmentMatcher('ACGTACGTA')(frag({ left: 'ACGTACGTA', right: 'TTGTTGTTG' }))).toBe(false)
    expect(fragmentMatcher('ac')(frag({ haystack: 'px\nacetyl' }))).toBe(true)
  })
})

describe('a pair of the system typed as A-B', () => {
  const ab = fragmentMatcher('A-B', system)

  it('is matched by a fragment from A to B, and by the same fragment stored the other way round (from the reverse complement of B to that of A)', () => {
    expect(ab(frag({ left: 'ACCT', right: 'AACA' }))).toBe(true)
    expect(ab(frag({ left: revComp('AACA'), right: revComp('ACCT') }))).toBe(true)
  })

  it('is not matched by a fragment from B to A, or by one that only begins at A', () => {
    expect(ab(frag({ left: 'AACA', right: 'ACCT' }))).toBe(false)
    expect(ab(frag({ left: 'ACCT', right: 'GGCT' }))).toBe(false)
  })
})

describe('the words of a search', () => {
  it('are ALL needed, and may stand in different annotations of the fragment where there is no "+"', () => {
    const f = frag({ haystack: 'px\ngfp\npromoter', annotations: ['gfp', 'promoter'] })
    expect(fragmentMatcher('gfp promoter')(f)).toBe(true)
    expect(fragmentMatcher('gfp terminator')(f)).toBe(false)
  })

  it('combined with "+" each have to be in an annotation of their own (or in the name), and the words of one term in the SAME annotation', () => {
    const f = frag({ haystack: 'px\ngfp\nnos terminator', annotations: ['gfp', 'nos terminator'] })
    expect(fragmentMatcher('gfp + nos terminator')(f)).toBe(true)
    expect(fragmentMatcher('gfp + camv terminator')(f)).toBe(false)
    expect(fragmentMatcher('gfp terminator + nos')(f)).toBe(false) // gfp and terminator are in two annotations: one term needs both in one
    expect(fragmentMatcher('gfp + nos')(frag({ haystack: 'px\ngfp', annotations: ['gfp'] }))).toBe(false)
  })
})

describe('what can precede the left end of a chain', () => {
  const list = [frag({ partId: 'a', partName: 'a', left: 'GGAG', right: 'ACCT' }), frag({ partId: 'b', partName: 'b', left: revComp('ACCT'), right: 'CCAT' }), frag({ partId: 'c', partName: 'c', left: 'TTTT', right: 'CCCC' })]

  it('is a fragment that ends there, and one stored the other way round that begins with its reverse complement', () => {
    expect(fragmentsInto(list, 'ACCT', new Set()).map((f) => f.partName)).toEqual(['a', 'b'])
  })

  it('leaves out the parts that are chosen already', () => {
    expect(fragmentsInto(list, 'ACCT', new Set(['a'])).map((f) => f.partName)).toEqual(['b'])
  })
})

describe('an overhang with an arrow, "G>" and ">G": the fragments that START at it and those that END at it', () => {
  // the slot the user clicked in the ring (G to H of the ring of GreenGate): what can fill it BEGINS at G, and a list of the fragments that only end at G is the wrong list
  const sys: OverhangSystem = { id: 's', name: 's', enzyme: 'BsaI', overhangs: [{ seq: 'ACCT', name: 'A' }, { seq: 'AACA', name: 'B' }, { seq: 'GTAT', name: 'G' }] }
  const startsAtG = fragmentMatcher('G>', sys)
  const endsAtG = fragmentMatcher('>G', sys)
  const gToA = frag({ partName: 'pZ', left: 'GTAT', right: 'ACCT' })
  const fToG = frag({ partName: 'pF', left: 'TTTT', right: 'GTAT' })

  it('lists a fragment that begins at G and not one that only ends at G (the bases GTAT, typed, find both)', () => {
    expect(startsAtG(gToA)).toBe(true)
    expect(startsAtG(fToG)).toBe(false)
    expect(fragmentMatcher('GTAT')(fToG)).toBe(true) // the bases are an overhang at either end: the search that listed "F to G" first
  })

  it('lists a fragment stored the other way round, which begins at G where the ring reads it (from the reverse complement of its right end)', () => {
    expect(startsAtG(frag({ left: revComp('ACCT'), right: revComp('GTAT') }))).toBe(true)
    expect(startsAtG(frag({ left: revComp('GTAT'), right: revComp('TTTT') }))).toBe(false) // it ENDS at G when read the other way
  })

  it('has the opposite for ">G": the fragments that end at G, either orientation, and not those that begin there', () => {
    expect(endsAtG(fToG)).toBe(true)
    expect(endsAtG(gToA)).toBe(false)
    expect(endsAtG(frag({ left: revComp('GTAT'), right: revComp('TTTT') }))).toBe(true)
  })

  it('reads the bases of an overhang as well as its name, and the arrow written as →', () => {
    expect(fragmentMatcher('GTAT>', sys)(gToA)).toBe(true)
    expect(fragmentMatcher('GTAT>', sys)(fToG)).toBe(false)
    expect(fragmentMatcher('G→', sys)(gToA)).toBe(true)
    expect(fragmentMatcher('→G', sys)(fToG)).toBe(true)
  })

  it('is no search of the text where the word names an overhang: "G>" does not find the letters in a note on a point mutation', () => {
    const note = frag({ partName: 'pN', left: 'TTTT', right: 'CCCC', haystack: 'pn\nsilent point mutation g>a', annotations: ['silent point mutation g>a'] })
    expect(startsAtG(note)).toBe(false)
    // a word that names no overhang of the system stays a word of the text: it is found where a note holds it
    expect(fragmentMatcher('X>', sys)(frag({ haystack: 'px\nx> marker' }))).toBe(true)
    expect(fragmentMatcher('X>', sys)(note)).toBe(false)
  })

  it('is ANDed with the other words of the search, as every word is', () => {
    const gfp = frag({ partName: 'pG', left: 'GTAT', right: 'ACCT', haystack: 'pg\ngfp', annotations: ['gfp'] })
    expect(fragmentMatcher('G> gfp', sys)(gfp)).toBe(true)
    expect(fragmentMatcher('G> gfp', sys)(gToA)).toBe(false)
    expect(fragmentMatcher('G> + gfp', sys)(gfp)).toBe(true)
  })
})
