// Golden Gate fragment index: the cuts kept for a record follow the DEFINITION of the enzyme, not its name. Whole-app review stage 2, gg-02 (= ggB-05): a custom enzyme
// can be made under the name of a shipped one (the dialog does not check the name, the store replaces by name), and the list kept the cuts of the old definition while
// the assembly beside it used the new one. The expected overhangs are derived from where the construct puts them, not read from the index.
import { describe, expect, it } from 'vitest'
import { buildEnzyme, getKnownEnzyme } from '../../enzymes/enzymeData'
import type { SearchRecord } from '../../search/librarySearch'
import { indexFragments, overhangsInFolder, siteFree, slotsCarrying } from './fragmentIndex'
import { OH, dest, entry, filler } from './syntheticParts'

const SHIPPED = getKnownEnzyme('BsaI')!
// the same name, the same site, the cut one base further from it on both strands: the overhang slides one base into the insert
const REDEFINED = buildEnzyme({ name: 'BsaI', site: 'ggtctc', topSnipOffset: SHIPPED.topSnipOffset + 1, bottomSnipOffset: SHIPPED.bottomSnipOffset + 1, isType2S: true })

const insProm = filler(120, 1)
const parts = [entry('pProm', OH.A, insProm, OH.B, 1), entry('pTag', OH.B, filler(120, 2), OH.C, 2), dest('pDest', OH.A, OH.D, 4).part]
const recordsOf = (): SearchRecord[] =>
  parts.map((p) => ({ folderIdx: 0, folderName: 'kit', rel: `${p.name}.gb`, displayName: `${p.name}.gb`, comments: [], circular: true, length: p.sequence.length, sequence: p.sequence, features: [], name: p.name }))
const show = (list: ReturnType<typeof indexFragments>) => siteFree(list).map((f) => `${f.partName}:${f.left}>${f.right}:${f.length}`).sort().join(' ')

describe('the fragment index of a record that was read before the enzyme was redefined', () => {
  it('is cut again under the new definition (control: it really cuts elsewhere)', () => {
    const records = recordsOf()
    const before = indexFragments(records, SHIPPED)
    // pProm: the left overhang under the shipped cut is A; one base further it is the last three bases of A and the first base of the insert
    expect(siteFree(before).find((f) => f.partName === 'pProm')?.left).toBe(OH.A)
    const after = indexFragments(records, REDEFINED) // the same record objects, as the window keeps them in the stored index
    expect(siteFree(after).find((f) => f.partName === 'pProm')?.left).toBe((OH.A + insProm).slice(1, 5))
    expect(show(after)).not.toBe(show(before))
  })

  it('equals what a fresh read of the same files gives under the new definition', () => {
    const records = recordsOf()
    indexFragments(records, SHIPPED)
    expect(show(indexFragments(records, REDEFINED))).toBe(show(indexFragments(recordsOf(), REDEFINED)))
  })

  it('goes back to the first listing when the first definition comes back', () => {
    const records = recordsOf()
    const first = show(indexFragments(records, SHIPPED))
    indexFragments(records, REDEFINED)
    expect(show(indexFragments(records, SHIPPED))).toBe(first)
  })

  it('also moves what the settings dialog reads from the folders: the overhangs found and the slots a gene would hide', () => {
    const records = recordsOf()
    overhangsInFolder(records, SHIPPED)
    expect(overhangsInFolder(records, REDEFINED)).toEqual(overhangsInFolder(recordsOf(), REDEFINED))
    expect(overhangsInFolder(records, REDEFINED)).not.toContain(OH.A)
    const marker = { name: 'x', protein: 'M'.repeat(30) }
    expect(slotsCarrying(records, REDEFINED, marker)).toBe(slotsCarrying(recordsOf(), REDEFINED, marker))
  })

  // The cut position of ONE strand moves, the other stays, and EVERYTHING else of the definition is the shipped one (a copy with the one field changed: a definition made with buildEnzyme differs in
  // other fields as well, and then the key differs whatever the offsets are). Found by the mutation test of the core: a key without the one offset or the other served the old cuts.
  it.each([
    ['top', { ...SHIPPED, topSnipOffset: SHIPPED.topSnipOffset + 1 }],
    ['bottom', { ...SHIPPED, bottomSnipOffset: SHIPPED.bottomSnipOffset + 1 }],
  ])('is cut again where only the cut of the %s strand moved', (_strand, moved) => {
    const records = recordsOf()
    const before = show(indexFragments(records, SHIPPED))
    const after = show(indexFragments(records, moved))
    expect(after).toBe(show(indexFragments(recordsOf(), moved)))
    expect(after).not.toBe(before)
  })

  it('stays one cut per definition: the same enzyme object asked again returns the very same list', () => {
    const records = recordsOf()
    expect(indexFragments(records, SHIPPED)[0]).toBe(indexFragments(records, SHIPPED)[0])
    // an equal definition in another object (the window resolves the enzyme again) is the same cut as well
    expect(indexFragments(records, { ...SHIPPED })[0]).toBe(indexFragments(records, SHIPPED)[0])
  })
})
