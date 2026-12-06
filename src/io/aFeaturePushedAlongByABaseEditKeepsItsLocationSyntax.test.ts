// A feature pushed along by a base edit in front of it keeps its location syntax (whole-app review level C, finding c1-10, a project rule).
//
// The remembered location string of a feature (`<`, `>`, order(), a^b) was found by type + first + last number at open time. A feature
// behind an insertion or deletion has new numbers, so it was taken for a new annotation and written with a plain location, while the
// features in front of the edit kept theirs: one file, half and half, and nothing said so.
//
// Real chain: parseSequenceFile (open), the base edit as OVE's editor makes it (sequence-utils), genbankTextOf (what a save writes).
// Expected strings are the source locations moved by hand by the length of the edit (GenBank location syntax: `<` and `>` mark an end
// beyond the stated base, `order()` a set of spans in no stated order, `a^b` a site between two adjacent bases).
import { describe, expect, it } from 'vitest'
import { deleteSequenceDataAtRange, insertSequenceDataAtPositionOrRange } from '@teselagen/sequence-utils'
import { parseSequenceFile } from './parseSequenceFile'
import { genbankTextOf, type ExportableSequence } from './exportSequence'

// 1200 synthetic bases; no run of one letter, so the place of an insertion is never ambiguous
const BASES = 'acgttgcaagtc'.repeat(100)
const origin = (seq: string) => {
  const out: string[] = []
  for (let i = 0; i < seq.length; i += 60) out.push(`${String(i + 1).padStart(9)} ${seq.slice(i, i + 60).match(/.{1,10}/g)!.join(' ')}`)
  return out
}
const SOURCE = [
  'LOCUS       pSYN3                   1200 bp    DNA     linear   SYN 01-JAN-2026',
  'DEFINITION  Synthetic record with location syntax.',
  'ACCESSION   .',
  'FEATURES             Location/Qualifiers',
  '     gene            <101..>300',
  '                     /label="g1"',
  '     misc_feature    500^501',
  '                     /label="between"',
  '     misc_feature    order(601..650,701..750)',
  '                     /label="order"',
  '     misc_feature    801..>900',
  '                     /label="rightOpen"',
  '     misc_feature    <901..950',
  '                     /label="leftOpen"',
  '     misc_feature    complement(<1001..1050)',
  '                     /label="reverseOpen"',
  'ORIGIN',
  ...origin(BASES),
  '//',
  '',
].join('\n')

type Doc = ExportableSequence & { sequence: string }
const open = async (text: string) => (await parseSequenceFile(new File([text], 'pSYN3.gb'), { statedTopology: true })) as Doc

/** label -> location string, read from the feature table of a GenBank text (continuation lines of a location joined). */
function locations(text: string): Record<string, string> {
  const table = text.slice(text.search(/^FEATURES/m), text.search(/^ORIGIN/m)).split(/\r?\n/).slice(1)
  const out: Record<string, string> = {}
  let location = ''
  let inLocation = false
  for (const line of table) {
    if (/^ {5}\S/.test(line)) {
      location = line.slice(21).trim()
      inLocation = true
    } else if (/^ {21}\//.test(line)) {
      inLocation = false
      const label = /^ {21}\/label="?([^"]*)"?$/.exec(line)?.[1]
      if (label) out[label] = location
    } else if (inLocation) location += line.trim()
  }
  return out
}

const ALL = ['g1', 'between', 'order', 'rightOpen', 'leftOpen', 'reverseOpen']
const SOURCE_LOCATIONS: Record<string, string> = {
  g1: '<101..>300',
  between: '500^501',
  order: 'order(601..650,701..750)',
  rightOpen: '801..>900',
  leftOpen: '<901..950',
  reverseOpen: 'complement(<1001..1050)',
}

describe('the location syntax of a feature moved by a base edit', () => {
  it('control: the source locations are read as written, and an edit behind every feature keeps them all', async () => {
    const sd = await open(SOURCE)
    expect(locations(SOURCE)).toEqual(SOURCE_LOCATIONS)
    const edited = { ...sd, ...insertSequenceDataAtPositionOrRange({ sequence: 'ggatcca' }, sd, 1100) } as Doc
    expect(locations(genbankTextOf(edited))).toEqual(SOURCE_LOCATIONS)
  })

  it('7 bases inserted in front of every feature: every location moves by 7 and keeps its form', async () => {
    const sd = await open(SOURCE)
    const edited = { ...sd, ...insertSequenceDataAtPositionOrRange({ sequence: 'ggatcca' }, sd, 0) } as Doc
    expect(locations(genbankTextOf(edited))).toEqual({
      g1: '<108..>307',
      between: '507^508',
      order: 'order(608..657,708..757)',
      rightOpen: '808..>907',
      leftOpen: '<908..957',
      reverseOpen: 'complement(<1008..1057)',
    })
  })

  it('7 bases inserted between the features: the ones in front keep their numbers, the ones behind move, all keep their form', async () => {
    const sd = await open(SOURCE)
    // 0-based 560 = between base 560 and base 561
    const edited = { ...sd, ...insertSequenceDataAtPositionOrRange({ sequence: 'ggatcca' }, sd, 560) } as Doc
    expect(locations(genbankTextOf(edited))).toEqual({
      g1: '<101..>300',
      between: '500^501',
      order: 'order(608..657,708..757)',
      rightOpen: '808..>907',
      leftOpen: '<908..957',
      reverseOpen: 'complement(<1008..1057)',
    })
  })

  it('10 bases deleted between the features: the ones behind move back by 10 and keep their form', async () => {
    const sd = await open(SOURCE)
    // bases 401..410 (1-based), 0-based inclusive 400..409
    const edited = { ...sd, ...deleteSequenceDataAtRange(sd, { start: 400, end: 409 }) } as Doc
    const got = locations(genbankTextOf(edited))
    expect(Object.keys(got).sort()).toEqual([...ALL].sort())
    expect(got).toEqual({
      g1: '<101..>300',
      between: '490^491',
      order: 'order(591..640,691..740)',
      rightOpen: '791..>890',
      leftOpen: '<891..940',
      reverseOpen: 'complement(<991..1040)',
    })
  })
})
