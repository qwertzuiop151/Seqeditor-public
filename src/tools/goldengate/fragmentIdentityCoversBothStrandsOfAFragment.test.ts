// Golden Gate window, plasmids that give the SAME fragment are one row (identicalFragments.test.ts): "the same" must hold for what a product takes from the fragment in EITHER direction.
// Whole-app review stage 2, ggB-06. A fragment reads from its left overhang to the base before its right overhang on the top strand, and from the first base after its left overhang to
// its right overhang on the bottom strand. A part placed the right way round brings the top strand's annotations, a part placed REVERSED brings the bottom strand's, so an annotation
// that lies on the right overhang (bottom strand only) makes a difference that the identity of the top strand alone did not see: two plasmids that differed only there were one row,
// and which of the two went into the product depended on how the row was reached. The positions are derived from the layout of `entry` (backbone, site, pad, overhang, insert, overhang, pad, site, backbone).
import { describe, expect, it } from 'vitest'
import type { SearchRecord } from '../../search/librarySearch'
import type { SourceFeature, SourcePart } from './assemble'
import { groupIdentical, indexFragments, siteFree } from './fragmentIndex'
import { BSAI, OH, entry, filler } from './syntheticParts'

const INSERT = 100
const insert = filler(INSERT, 31)
// entry layout, 0-based: backbone 300, site 6, pad 1, then the left overhang (4), the insert, the right overhang (4)
const LEFT_OH = 300 + 6 + 1
const RIGHT_OH = LEFT_OH + 4 + INSERT
// BsaI cuts 7 and 11 bases from the forward site: the top strand of the fragment is bases 307 to 410, the bottom strand 311 to 414
const mark = (name: string, start: number, end: number): SourceFeature => ({ name, type: 'misc_feature', start, end, strand: 1, qualifiers: {} })
const plasmid = (name: string, features: SourceFeature[] = []): SourcePart => entry(name, OH.B, insert, OH.C, 31, BSAI, features)
const record = (p: SourcePart): SearchRecord => ({ folderIdx: 0, folderName: 'kit', rel: `${p.name}.gb`, displayName: `${p.name}.gb`, comments: [], circular: true, length: p.sequence.length, sequence: p.sequence, features: p.features.map((f) => ({ ...f })), name: p.name })
const groupsOf = (parts: SourcePart[]) =>
  groupIdentical(siteFree(indexFragments(parts.map(record), BSAI)).filter((f) => f.left === OH.B)).map((g) => g.members.map((m) => m.partName))

describe('identical fragments', () => {
  it('are told apart by an annotation on the right overhang, which only a reversed part carries (control: the left overhang and the insert already told them apart)', () => {
    const plain = plasmid('plain')
    expect(groupsOf([plain, plasmid('onLeft', [mark('m', LEFT_OH, LEFT_OH + 3)])])).toEqual([['plain'], ['onLeft']])
    expect(groupsOf([plain, plasmid('inside', [mark('m', LEFT_OH + 10, LEFT_OH + 30)])])).toEqual([['plain'], ['inside']])
    expect(groupsOf([plain, plasmid('onRight', [mark('m', RIGHT_OH, RIGHT_OH + 3)])])).toEqual([['plain'], ['onRight']])
  })

  it('stay one row when the annotations they carry are the same on both strands', () => {
    const feats = [mark('onRight', RIGHT_OH, RIGHT_OH + 3), mark('inside', LEFT_OH + 10, LEFT_OH + 30)]
    expect(groupsOf([plasmid('a', feats), plasmid('b', feats.map((f) => ({ ...f })))])).toEqual([['a', 'b']])
    expect(groupsOf([plasmid('a'), plasmid('b'), plasmid('c')])).toEqual([['a', 'b', 'c']])
  })

  it('are told apart by an annotation that lies on the right overhang in one plasmid and on the left overhang in the other', () => {
    expect(groupsOf([plasmid('left', [mark('m', LEFT_OH, LEFT_OH + 3)]), plasmid('right', [mark('m', RIGHT_OH, RIGHT_OH + 3)])])).toEqual([['left'], ['right']])
  })

  it('are told apart by an annotation on the right overhang that differs in strand, name or length', () => {
    const on = (name: string, extra: Partial<SourceFeature> = {}, len = 3) => plasmid(name, [{ ...mark('m', RIGHT_OH, RIGHT_OH + len), ...extra }])
    expect(groupsOf([on('a'), on('b', { strand: -1 })])).toEqual([['a'], ['b']])
    expect(groupsOf([on('a'), on('b', { name: 'other' })])).toEqual([['a'], ['b']])
    expect(groupsOf([on('a'), on('b', {}, 2)])).toEqual([['a'], ['b']])
  })
})
