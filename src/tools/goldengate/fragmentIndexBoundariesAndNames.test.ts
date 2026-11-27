// The fragment index at its boundaries: the name of a plasmid (which extensions go), the number of names in the tooltip of a group (where "and N more" starts), what a fragment CONTAINS (the first
// base after its left overhang is in, the base after its last is not), which fragments are site-free (none that holds one site), the keys of the rows of a list, what still fits beside a chosen part
// (each of the three clauses), the overhangs found in a folder (only the ends of fragments without a site) and the slots a placeholder gene would hide (only site-free ones). Found by the mutation test
// of the core (dev/golden-gate/golden-gate-core-mutation-test.mjs): each of these boundaries could be moved by one base or one name without a failure of any test of the module; `siteFree` and the
// overhangs found were held by the end-to-end gate alone. Every expected value follows from the arrangement written here, never from the code under test.
import { describe, expect, it } from 'vitest'
import type { SearchRecord } from '../../search/librarySearch'
import { revComp } from '../../util/dna'
import { synonymousCodons } from '../codon/geneticCode'
import type { SourceFeature } from './assemble'
import { COUNTER_SELECTION_MARKERS } from './counterSelection'
import { fitsBeside, fragmentKeys, groupMemberNames, indexFragments, overhangsInFolder, recordName, siteFree, slotsCarrying, type FragmentGroup, type IndexedFragment } from './fragmentIndex'
import { BSAI, OH, entry, filler } from './syntheticParts'

describe('the name of a plasmid', () => {
  const nameOf = (displayName: string) => recordName({ displayName } as SearchRecord)

  it('is the file name without its extension, an extension of up to five letters or digits', () => {
    expect(nameOf('pTag.gb')).toBe('pTag')
    expect(nameOf('pTag.gbk')).toBe('pTag')
    expect(nameOf('pTag.fasta')).toBe('pTag') // five letters
    expect(nameOf('pTag.dna2')).toBe('pTag')
  })

  it('keeps what is no extension: more than five letters, or a dot inside the name', () => {
    expect(nameOf('pTag.fastaa')).toBe('pTag.fastaa') // six letters
    expect(nameOf('pTag.v2.gb')).toBe('pTag.v2') // only the last extension goes
    expect(nameOf('pTag')).toBe('pTag')
  })
})

describe('the names of a group in its tooltip', () => {
  const group = (names: string[]): FragmentGroup => {
    const members = names.map((partName) => ({ partName }) as IndexedFragment)
    return { first: members[0], members }
  }

  it('are all there while there are no more than the limit: no "and 0 more"', () => {
    expect(groupMemberNames(group(['pA', 'pB', 'pC']), 3)).toBe('pA, pB, pC')
    expect(groupMemberNames(group(['pA', 'pB']), 3)).toBe('pA, pB')
  })

  it('stop at the limit and say how many more there are', () => {
    expect(groupMemberNames(group(['pA', 'pB', 'pC', 'pD']), 3)).toBe('pA, pB, pC, and 1 more')
    expect(groupMemberNames(group(['pA', 'pB', 'pC', 'pD', 'pE']), 3)).toBe('pA, pB, pC, and 2 more')
  })

  it('count a name that stands for two files once and say so', () => {
    expect(groupMemberNames(group(['pA', 'pB', 'pA']), 40)).toBe('pA (2 files), pB')
  })
})

describe('what a fragment contains', () => {
  // an entry plasmid: the left overhang is bases 307 to 310, the insert 311 to 370, the top strand of the fragment ends at 370; base 371 is the first base of the right overhang, which the top
  // strand does not hold. The annotations are one base each, named at length so that none is taken for the mark of an overhang.
  const one = (name: string, at: number): SourceFeature => ({ name, type: 'misc_feature', start: at, end: at, strand: 1, qualifiers: {} })
  const features = [one('inTheLeftOverhang', 310), one('firstBaseOfTheInsert', 311), one('lastBaseOfTheFragment', 370), one('firstBaseBeyondTheFragment', 371)]
  const plasmid = entry('pInsert', OH.A, filler(60, 11), OH.B, 12, BSAI, features)
  const record: SearchRecord = { folderIdx: 0, folderName: 'kit', rel: 'pInsert.gb', displayName: 'pInsert.gb', comments: [], circular: true, length: plasmid.sequence.length, sequence: plasmid.sequence, features: features.map((f) => ({ ...f })), name: 'pInsert' }
  const [insert] = siteFree(indexFragments([record], BSAI))

  it('is the arrangement that was built (control): the fragment from the left cut at 307 holds the overhang and the insert', () => {
    expect(insert.left).toBe(OH.A)
    expect(insert.length).toBe(4 + 60)
    expect(plasmid.sequence.slice(307, 311)).toBe(OH.A)
  })

  it('begins after the left overhang and ends with the top strand', () => {
    expect(insert.contains).toEqual(['firstBaseOfTheInsert', 'lastBaseOfTheFragment'])
  })
})

describe('the fragments that are listed', () => {
  const withSites = (counts: number[]) => counts.map((siteCount) => ({ siteCount }) as IndexedFragment)

  it('are those that hold no recognition site: a fragment with one site is not among them', () => {
    expect(siteFree(withSites([0, 1, 2, 0])).map((f) => f.siteCount)).toEqual([0, 0])
  })
})

describe('the overhangs found in a folder', () => {
  // an entry plasmid (overhangs A and B at the two cuts of its module) with a third site in its backbone, whose cut makes a third overhang: only the module is a fragment without a site, so only
  // the overhangs at its two ends are the ones a reaction joins; the third one belongs to fragments that carry sites and is not offered
  const base = entry('pThree', OH.A, filler(120, 41), OH.B, 42)
  const THIRD = 'TTCG'
  const sequence = base.sequence.slice(0, base.sequence.length - 300) + filler(100, 43) + 'GGTCTC' + 'T' + THIRD + filler(189, 44)
  const record: SearchRecord = { folderIdx: 0, folderName: 'kit', rel: 'pThree.gb', displayName: 'pThree.gb', comments: [], circular: true, length: sequence.length, sequence, features: [], name: 'pThree' }

  it('are the ends of the fragments without a site, commonest first and by their bases where they are equally common', () => {
    expect(overhangsInFolder([record], BSAI)).toEqual([OH.B, OH.A].sort())
    expect(overhangsInFolder([record], BSAI)).not.toContain(THIRD)
  })

  it('are in the order of their number first: an overhang that two modules share comes before one that only one carries', () => {
    const second = entry('pNext', OH.B, filler(120, 45), OH.C, 46)
    const other: SearchRecord = { ...record, rel: 'pNext.gb', displayName: 'pNext.gb', sequence: second.sequence, length: second.sequence.length, name: 'pNext' }
    expect(overhangsInFolder([record, other], BSAI)).toEqual([OH.B, ...[OH.A, OH.C].sort()])
  })
})

describe('the slots a placeholder gene would hide', () => {
  const ccdB = COUNTER_SELECTION_MARKERS.find((m) => m.name === 'ccdB')!
  const gene = [...ccdB.protein].map((aa) => synonymousCodons(aa)[0]).join('')
  const recordOf = (name: string, sequence: string): SearchRecord => ({ folderIdx: 0, folderName: 'kit', rel: `${name}.gb`, displayName: `${name}.gb`, comments: [], circular: true, length: sequence.length, sequence, features: [], name })
  const inSlot = recordOf('pGeneInSlot', entry('pGeneInSlot', OH.A, gene, OH.B, 31).sequence)
  // the same gene in the backbone, which carries the sites: that fragment is no slot of the list
  const inBackbone = recordOf('pGeneInBackbone', gene + entry('pGeneInBackbone', OH.A, filler(120, 32), OH.B, 33).sequence)

  it('are the site-free slots that carry it: the gene in the module counts, the gene in the backbone does not', () => {
    expect(slotsCarrying([inSlot], BSAI, ccdB)).toBe(1)
    expect(slotsCarrying([inBackbone], BSAI, ccdB)).toBe(0)
    expect(slotsCarrying([inSlot, inBackbone], BSAI, ccdB)).toBe(1)
  })
})

describe('the keys of the rows of a list', () => {
  const frag = (partId: string, left: string, right: string) => ({ partId, left, right }) as IndexedFragment

  it('are the plasmid and the overhang pair, with a running number only for a second fragment of one pair', () => {
    expect(fragmentKeys([frag('p1', OH.A, OH.B), frag('p1', OH.A, OH.B), frag('p2', OH.A, OH.B), frag('p1', OH.A, OH.B)])).toEqual([`p1|${OH.A}|${OH.B}`, `p1|${OH.A}|${OH.B}#1`, `p2|${OH.A}|${OH.B}`, `p1|${OH.A}|${OH.B}#2`])
  })

  it('stay with their row where the list is filtered', () => {
    const rows = [frag('p1', OH.A, OH.B), frag('p2', OH.B, OH.C), frag('p3', OH.C, OH.D)]
    expect(fragmentKeys(rows.slice(1))).toEqual(fragmentKeys(rows).slice(1))
  })
})

describe('what still fits beside a chosen part', () => {
  const chosen = [{ partId: 'chosen', left: OH.A, right: OH.B }]
  const frag = (partId: string, left: string, right: string) => ({ partId, left, right }) as IndexedFragment

  it('is no fragment that starts where the chosen part starts', () => {
    expect(fitsBeside(frag('x', OH.A, OH.C), chosen)).toBe(false)
  })

  it('is no fragment that ends where the chosen part ends', () => {
    expect(fitsBeside(frag('x', OH.C, OH.B), chosen)).toBe(false)
  })

  it('is not the slot of the chosen part read the other way round', () => {
    expect(fitsBeside(frag('x', revComp(OH.B), revComp(OH.A)), chosen)).toBe(false)
  })

  it('is a fragment that takes the next slot, and one that only begins at the reverse complement of the chosen end (overhangs that pair up are legitimate neighbours)', () => {
    expect(fitsBeside(frag('x', OH.B, OH.C), chosen)).toBe(true)
    expect(fitsBeside(frag('x', revComp(OH.B), OH.C), chosen)).toBe(true)
  })

  it('is always a fragment of the chosen plasmid itself', () => {
    expect(fitsBeside(frag('chosen', OH.A, OH.B), chosen)).toBe(true)
  })
})
