import { describe, it, expect, beforeEach } from 'vitest'
import { installLocalStorageMock } from './localStorageMock'
import { parseInstituteList, loadInstituteEnzymes } from './instituteList'
import { getCustomEnzymes, getEnzymeGroups, INSTITUTE_GROUP_NAME } from './enzymeStorage'

beforeEach(() => installLocalStorageMock())

describe('parseInstituteList — flexible input formats (BL-06)', () => {
  it('resolves known names from a name-per-line list', () => {
    const { enzymes, resolvedNames, unresolved } = parseInstituteList('BsaI\nBbsI\nEcoRI')
    expect(resolvedNames).toEqual(expect.arrayContaining(['BsaI', 'BbsI', 'EcoRI']))
    expect(enzymes['bsai'].site).toContain('ggtctc')
    expect(unresolved).toEqual([])
  })

  it('skips comments/blank lines and reports unresolved names', () => {
    const { resolvedNames, unresolved } = parseInstituteList('# my lab list\n\nBsaI\nNotARealEnzyme123')
    expect(resolvedNames).toEqual(['BsaI'])
    expect(unresolved).toEqual(['NotARealEnzyme123'])
  })

  it('builds a custom enzyme from name + site + cut offsets (TSV)', () => {
    const { enzymes, resolvedNames } = parseInstituteList('MyEnz\tGGTCTC\t1\t5')
    expect(resolvedNames).toEqual(['MyEnz'])
    expect(enzymes['myenz'].forwardRegex).toBe('ggtctc')
    expect(enzymes['myenz'].reverseRegex).toBe('gagacc')
    expect(enzymes['myenz'].topSnipOffset).toBe(1)
    expect(enzymes['myenz'].bottomSnipOffset).toBe(5)
  })

  it('parses a CSV row (comma separated)', () => {
    const { enzymes } = parseInstituteList('CommaEnz,GAATTC,1,5')
    expect(enzymes['commaenz'].site).toBe('gaattc')
  })

  it('parses a JSON array of names', () => {
    const { resolvedNames } = parseInstituteList('["BsaI","BbsI"]')
    expect(resolvedNames).toEqual(expect.arrayContaining(['BsaI', 'BbsI']))
  })

  it('parses a JSON array of full enzyme objects', () => {
    const json = JSON.stringify([
      {
        name: 'FullEnz',
        site: 'gaattc',
        forwardRegex: 'gaattc',
        reverseRegex: 'gaattc',
        topSnipOffset: 1,
        bottomSnipOffset: 5,
      },
    ])
    const { enzymes, resolvedNames } = parseInstituteList(json)
    expect(resolvedNames).toEqual(['FullEnz'])
    expect(enzymes['fullenz'].site).toBe('gaattc')
  })

  it('parses a JSON object map { name: {...} }', () => {
    const json = JSON.stringify({ MapEnz: { site: 'ggatcc', topSnipOffset: 1, bottomSnipOffset: 5 } })
    const { enzymes } = parseInstituteList(json)
    expect(enzymes['mapenz'].site).toBe('ggatcc')
    expect(enzymes['mapenz'].forwardRegex).toBe('ggatcc')
  })
})

describe('loadInstituteEnzymes — merges into storage (BL-06)', () => {
  it('persists to customEnzymes and registers the Institute group', () => {
    const res = loadInstituteEnzymes('BsaI\nBbsI\nMyEnz\tGGTCTC\t1\t5')
    expect(res.added).toBe(3)
    const custom = getCustomEnzymes()
    expect(custom['bsai']).toBeTruthy()
    expect(custom['bbsi']).toBeTruthy()
    expect(custom['myenz']).toBeTruthy()
    const groups = getEnzymeGroups()
    expect(groups[INSTITUTE_GROUP_NAME]).toEqual(expect.arrayContaining(['BsaI', 'BbsI', 'MyEnz']))
  })

  it('merging a second list is additive (does not drop the first)', () => {
    loadInstituteEnzymes('BsaI')
    loadInstituteEnzymes('EcoRI')
    const custom = getCustomEnzymes()
    expect(custom['bsai']).toBeTruthy()
    expect(custom['ecori']).toBeTruthy()
  })
})
