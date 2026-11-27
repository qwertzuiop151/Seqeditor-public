// Golden Gate window: plasmids that give the SAME fragment are one row with their number (12.11.2026: a folder of pGreenII
// vectors listed 151 times the one backbone of 2669 bp, "G to A"). Identical = same overhangs, same bases, same annotations a product
// would carry, primers aside. Nothing is left out: the group holds every member, and the window says how many there are.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { SearchRecord } from '../../search/librarySearch'
import { revComp } from '../../util/dna'
import { cutLayout, type SourceFeature, type SourcePart } from './assemble'
import { groupIdentical, groupMemberNames, indexFragments, siteFree, type IndexedFragment } from './fragmentIndex'
import { BSAI, OH, dest, filler } from './syntheticParts'

function record(part: SourcePart, sequence = part.sequence): SearchRecord {
  return { folderIdx: 0, folderName: 'kit', rel: `${part.name}.gb`, displayName: `${part.name}.gb`, comments: [], circular: part.circular, length: sequence.length, sequence, features: part.features.map((f) => ({ ...f })), name: part.name }
}

const feature = (name: string, start: number, end: number, type = 'misc_feature'): SourceFeature => ({ name, type, start, end, strand: 1, qualifiers: {} })

// A destination vector (backbone + cassette between two outward sites), as the pDC plasmids are: the cassette carries the sites and is
// discarded, what is left is the backbone, "G to A" here. `cassetteSeed` changes only the discarded cassette.
const SEED = 7
const base = dest('pBase', OH.G, OH.A, SEED)
const cassetteOf = (seed: number) => filler(120, seed + 2000)
function vector(name: string, cassetteSeed: number, features: SourceFeature[] = []): SourcePart {
  const sequence = base.part.sequence.replace(cassetteOf(SEED), cassetteOf(cassetteSeed))
  return { id: name, name, sequence, circular: true, features }
}
// where the backbone's first base (the overhang that begins it) lies, to put features onto the backbone
const BACKBONE_START = base.part.sequence.length - base.backboneRight.length - OH.A.length

const listed = (parts: SourcePart[], records = parts.map((p) => record(p))): IndexedFragment[] => siteFree(indexFragments(records, BSAI))

describe('plasmids that give the same fragment are one group', () => {
  it('two vectors that differ only in their (discarded) cassette are one group of two, the first in the order given', () => {
    const frags = listed([vector('pOne', 11), vector('pTwo', 12), vector('pThree', 13)])
    expect(frags).toHaveLength(3) // the backbone of each; the cassette carries the sites and is not listed
    const groups = groupIdentical(frags)
    expect(groups).toHaveLength(1)
    expect(groups[0].members.map((m) => m.partName)).toEqual(['pOne', 'pTwo', 'pThree'])
    expect(groups[0].first.partName).toBe('pOne')
  })

  it('one changed base in the backbone makes its own group', () => {
    const a = vector('pA', 11)
    const changed = a.sequence.slice(0, BACKBONE_START + 40) + (a.sequence[BACKBONE_START + 40] === 'A' ? 'C' : 'A') + a.sequence.slice(BACKBONE_START + 41)
    const mutant: SourcePart = { ...a, id: 'pMutant', name: 'pMutant', sequence: changed }
    const frags = listed([a, mutant, vector('pB', 12)])
    expect(frags).toHaveLength(3) // the change made no recognition site
    expect(groupIdentical(frags).map((g) => g.members.map((m) => m.partName))).toEqual([['pA', 'pB'], ['pMutant']])
  })

  it('a changed base at the very END of the fragment makes its own group: the hash reads the bases to their last one (finding ggt-09)', () => {
    // The backbone of a destination vector reads: the overhang that begins it, the right backbone, the left backbone (`bbL`), and there its top strand ends; the overhang at the far end is the bottom strand's,
    // so the last base of the top strand is the last base of `bbL`. Changing it moves no overhang and makes no site: only the bases differ.
    const a = vector('pA', 11)
    const span = cutLayout(a.sequence, true, BSAI).spans.find((s) => s.siteCount === 0)!
    const lastOfTop = base.backboneLeft.length - 1
    expect((span.topStart + span.topLen) % a.sequence.length, 'control: the top strand of the listed fragment ends at the end of the left backbone').toBe(lastOfTop + 1)
    let tried = 0
    for (const at of [lastOfTop, lastOfTop - 1, lastOfTop - 2, BACKBONE_START + OH.A.length]) {
      const changed = a.sequence.slice(0, at) + (a.sequence[at] === 'A' ? 'C' : 'A') + a.sequence.slice(at + 1)
      const mutant: SourcePart = { ...a, id: 'pEnd', name: 'pEnd', sequence: changed }
      const frags = listed([a, mutant, vector('pB', 12)])
      expect(frags, `the change at ${at} made or took a recognition site`).toHaveLength(3)
      expect(groupIdentical(frags).map((g) => g.members.map((m) => m.partName)), `a change at ${at} of ${a.sequence.length}`).toEqual([['pA', 'pB'], ['pEnd']])
      tried++
    }
    expect(tried).toBe(4)
  })

  it('the same bases with another annotation inside are two groups, and an annotation at another position as well', () => {
    const named = (name: string, at = 30) => vector(name, 11, [feature('aadA', BACKBONE_START + at, BACKBONE_START + at + 60, 'CDS')])
    expect(groupIdentical(listed([named('p1'), named('p2')])).map((g) => g.members.length)).toEqual([2])
    expect(groupIdentical(listed([named('p1'), vector('p2', 11, [feature('nptII', BACKBONE_START + 30, BACKBONE_START + 90, 'CDS')])])).map((g) => g.members.length)).toEqual([1, 1])
    expect(groupIdentical(listed([named('p1'), named('p2', 31)])).map((g) => g.members.length)).toEqual([1, 1])
    expect(groupIdentical(listed([named('p1'), vector('p2', 11)])).map((g) => g.members.length)).toEqual([1, 1])
  })

  it('a primer does not set a plasmid apart (it is no part of "Contains" either)', () => {
    const plain = vector('pPlain', 11, [feature('aadA', BACKBONE_START + 30, BACKBONE_START + 90, 'CDS')])
    const withPrimer = vector('pPrimer', 12, [feature('aadA', BACKBONE_START + 30, BACKBONE_START + 90, 'CDS'), feature('oJF062', BACKBONE_START + 100, BACKBONE_START + 120, 'PCR_primer'), feature('M13 fwd', BACKBONE_START + 130, BACKBONE_START + 150, 'primer_bind')])
    expect(groupIdentical(listed([plain, withPrimer])).map((g) => g.members.length)).toEqual([2])
  })

  it('a feature that the cut took a piece of is the same only when the whole feature is the same', () => {
    // both start before the fragment (in the discarded part) and end 10 bases inside it; the piece inside is equal, the whole feature is not
    const across = (name: string, before: number) => vector(name, 11, [feature('crossing', BACKBONE_START - before, BACKBONE_START + 9)])
    expect(groupIdentical(listed([across('p1', 10), across('p2', 10)])).map((g) => g.members.length)).toEqual([2])
    expect(groupIdentical(listed([across('p1', 10), across('p2', 20)])).map((g) => g.members.length)).toEqual([1, 1])
  })

  it('the same bases with another overhang at the far end are two groups (that end is what the next part has to fit)', () => {
    // identical backbone bases; the right overhang of the fragment is not among its bases, it is the four bases behind it
    const toG = dest('pToG', OH.G, OH.A, SEED).part
    const toH = dest('pToH', OH.H, OH.A, SEED).part
    const frags = listed([toG, toH])
    expect(frags).toHaveLength(2)
    expect(frags[0].left).toBe(frags[1].left)
    expect(frags[0].right).not.toBe(frags[1].right)
    expect(groupIdentical(frags).map((g) => g.members.length)).toEqual([1, 1])
  })

  it('the same plasmid stored the other way round is not the same row (it reads "A (rc) to G (rc)" there)', () => {
    const a = vector('pA', 11)
    const flipped = { ...a, name: 'pFlipped', id: 'pFlipped' }
    const frags = listed([a, flipped], [record(a), record(flipped, revComp(a.sequence))])
    expect(frags).toHaveLength(2)
    expect(frags[0].left).not.toBe(frags[1].left)
    expect(groupIdentical(frags).map((g) => g.members.length)).toEqual([1, 1])
  })

  it('the case of the bases does not matter (the files of this lab are lower case)', () => {
    const a = vector('pA', 11)
    const lower = { ...vector('pLower', 12), id: 'pLower' }
    const frags = listed([a, lower], [record(a), record(lower, lower.sequence.toLowerCase())])
    expect(groupIdentical(frags).map((g) => g.members.length)).toEqual([2])
  })

  it('a fragment that carries recognition sites has no identity and is never grouped, however alike two of them are', () => {
    const all = indexFragments([vector('pA', 11), vector('pB', 11)].map((p) => record(p)), BSAI)
    const withSites = all.filter((f) => f.siteCount > 0)
    expect(withSites).toHaveLength(2) // the cassette of each plasmid
    expect(withSites.every((f) => f.identity === undefined)).toBe(true)
    expect(groupIdentical(withSites).map((g) => g.members.length)).toEqual([1, 1])
    expect(siteFree(all).every((f) => typeof f.identity === 'string' && f.identity.length > 0)).toBe(true)
  })

  it('groups come in the order of their first member and keep every member, in order', () => {
    const [a, b, c] = ['pA', 'pB', 'pC']
    const f = (partName: string, identity: string | undefined): IndexedFragment => ({ partId: partName, partName, left: 'ACCT', right: 'GTAT', length: 10, siteCount: 0, contains: [], haystack: '', annotations: [], ...(identity ? { identity } : {}) })
    const groups = groupIdentical([f(a, 'x'), f(b, 'y'), f(c, 'x'), f('pD', undefined), f('pE', undefined), f('pF', 'y')])
    expect(groups.map((g) => g.members.map((m) => m.partName))).toEqual([['pA', 'pC'], ['pB', 'pF'], ['pD'], ['pE']])
  })
})

describe('the tooltip names the plasmids of a group', () => {
  const group = (names: string[]) => ({ first: { partName: names[0] } as IndexedFragment, members: names.map((n) => ({ partName: n }) as IndexedFragment) })

  it('lists them, and says where a name stands for two files', () => {
    expect(groupMemberNames(group(['pDC031', 'pDC032', 'pDC032']))).toBe('pDC031, pDC032 (2 files)')
  })

  it('stops at the limit and says how many more there are', () => {
    const names = Array.from({ length: 50 }, (_, i) => `p${i}`)
    expect(groupMemberNames(group(names), 3)).toBe('p0, p1, p2, and 47 more')
  })
})

describe('the window shows the groups', () => {
  const view = readFileSync(new URL('./GoldenGateView.tsx', import.meta.url), 'utf8')
  const derived = readFileSync(new URL('./useFragmentsAndAssembly.ts', import.meta.url), 'utf8') // the chain of memos the window takes its lists from

  it('groups the rows after filtering, shows a number on a row and a chip that stands for several plasmids, and counts the rows that are left', () => {
    expect(derived).toMatch(/groupIdentical\(rows\)/)
    expect(view).toMatch(/groupIdentical\(plasmids\)/)
    expect(view).toMatch(/groups\.length - MAX_ROWS/)
    expect(view).toMatch(/×\{formatNumber\(n\)\}/)
    expect(view).toMatch(/×\{formatNumber\(g\.members\.length\)\}/)
  })

  it('a row that stands for a group adds the plasmid that is chosen from it, or else its first', () => {
    expect(view).toMatch(/g\.members\.find\(\(m\) => selectedIds\.includes\(m\.partId\)\)/)
    expect(view).toMatch(/chosen \?\? g\.first/)
  })

  it('the wording of a row says what it is, impersonally and without a dash', () => {
    expect(view).toMatch(/Identical fragment in \$\{formatNumber\(n\)\} plasmids/)
    expect(view).not.toMatch(/Identical fragment in[^`]*[—–]/)
  })
})
