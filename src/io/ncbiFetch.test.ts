import { describe, expect, it } from 'vitest'
import { efetchUrl, ncbiFileName, parseAccession } from './ncbiFetch'

describe('parseAccession', () => {
  it('reads RefSeq, GenBank and WGS accessions, with or without a version', () => {
    expect(parseAccession('NC_001879.2')).toBe('NC_001879.2')
    expect(parseAccession('  nc_001879 ')).toBe('NC_001879')
    expect(parseAccession('NZ_CP012345.1')).toBe('NZ_CP012345.1')
    expect(parseAccession('KF718964.1')).toBe('KF718964.1')
    expect(parseAccession('X12345')).toBe('X12345')
    expect(parseAccession('MN908947')).toBe('MN908947')
    expect(parseAccession('ABCD01000001')).toBe('ABCD01000001')
  })

  it('does not read a construct name as an accession', () => {
    for (const name of ['pDC044', 'pMP116', 'pDC12_I', 'KFI556', 'GUS5tel', 'pUC19', 'M13', 'NC_', 'KF71896']) {
      expect(parseAccession(name)).toBeNull()
    }
  })
})

describe('efetch request and file name', () => {
  it('asks nuccore for the GenBank file with its parts', () => {
    const url = new URL(efetchUrl('NC_001879.2'))
    expect(url.searchParams.get('db')).toBe('nuccore')
    expect(url.searchParams.get('id')).toBe('NC_001879.2')
    expect(url.searchParams.get('rettype')).toBe('gbwithparts')
  })

  it('names the file after the VERSION line, so an unversioned request still says which version', () => {
    const text = 'LOCUS       NC_001879             155943 bp    DNA     circular PLN 03-APR-2023\nVERSION     NC_001879.2\n'
    expect(ncbiFileName('NC_001879', text)).toBe('NC_001879.2.gb')
    expect(ncbiFileName('X12345', 'LOCUS x\n')).toBe('X12345.gb')
  })
})
