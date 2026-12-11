// Unit tests for FDA CoCoPUTs codon-usage search, CSV parsing, custom-table persistence, and CodonView integration.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ALL_CODONS } from './geneticCode'
import { fetchCocoputsTable, mergeAndRankSpeciesHits, parseCocoputsCodonCsv, parseCocoputsSearchCsv, searchCocoputsSpecies } from './cocoputsFetch'
import { CUSTOM_CODON_TABLES_KEY, loadCustomCodonTables, removeCustomCodonTable, saveCustomCodonTable } from './customCodonTables'
import { payloadOf, render } from './codonWindowForTests'

vi.mock('../../ove/selectors', () => ({ getSeqData: () => ({}) }))
vi.mock('./AvoidSitesPicker', () => ({ default: () => null }))

afterEach(() => {
  vi.unstubAllGlobals()
})

const sampleCodonCsv = () => {
  const lines = ['id,value', 'taxid,3702', 'collapse,1', '"#codon",10456', '"#CDS",33', '"GC%",42.42', '"GC3%",37.76']
  ALL_CODONS.forEach((c, i) => lines.push(`${c},${100 + i}`))
  return lines.join('\n')
}

describe('FDA CoCoPUTs search and codon-table parsing', () => {
  it('parses species rows, drops 0,0,0 sentinels, deduplicates by TaxID, and prefers RefSeq over GenBank', () => {
    const refCsv = 'taxid,assembly,name\n3702,0,Arabidopsis thaliana\n0,0,0\n'
    const gbCsv = 'taxid,assembly,name\n3702,0,Arabidopsis thaliana\n81972,0,Arabidopsis lyrata\n'
    const refHits = parseCocoputsSearchCsv(refCsv, 'RefSeq', 'mitochondrion')
    const gbHits = parseCocoputsSearchCsv(gbCsv, 'GenBank', 'mitochondrion')
    expect(refHits).toEqual([{ taxid: '3702', name: 'Arabidopsis thaliana', compartment: 'mitochondrion', source: 'RefSeq' }])
    const merged = mergeAndRankSpeciesHits('Arabidopsis', refHits, gbHits)
    expect(merged).toHaveLength(2)
    expect(merged[0]).toEqual({ taxid: '3702', name: 'Arabidopsis thaliana', compartment: 'mitochondrion', source: 'RefSeq' })
    expect(merged[1].taxid).toBe('81972')
    expect(merged[1].source).toBe('GenBank')
  })

  it('rejects non-numeric queries shorter than 3 characters with an explanatory message, while allowing numeric TaxIDs', async () => {
    await expect(searchCocoputsSpecies('ab', 'genomic', async () => '')).rejects.toThrow(/at least 3 characters/)
    const urls: string[] = []
    const hits = await searchCocoputsSpecies('3702', 'mitochondrion', async (url) => {
      urls.push(url)
      if (url.includes('objQry')) return '537'
      if (url.includes('type=tRM')) return 'taxid,assembly,name\n3702,0,Arabidopsis thaliana\n'
      return 'taxid,assembly,name\n0,0,0\n'
    })
    expect(hits).toEqual([{ taxid: '3702', name: 'Arabidopsis thaliana', compartment: 'mitochondrion', source: 'RefSeq' }])
    expect(urls.some((u) => u.includes('taxid=3702') && u.includes('type=tRM'))).toBe(true)
  })

  it('parses all 64 codons and metrics from ionTaxidCollapseExt CSV and refuses incomplete tables', () => {
    const parsed = parseCocoputsCodonCsv(sampleCodonCsv())
    expect(Object.keys(parsed.counts)).toHaveLength(64)
    expect(parsed.nCds).toBe(33)
    expect(parsed.nCodons).toBe(10456)
    expect(parsed.gc).toBeCloseTo(42.42, 2)
    expect(parsed.gc3).toBeCloseTo(37.76, 2)
    expect(() => parseCocoputsCodonCsv('id,value\nTTT,10\n')).toThrow(/Incomplete codon table/)
  })

  it('fetches and persists a custom organelle table across load/save/remove roundtrip', async () => {
    const mem = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => { mem.set(k, v) },
      removeItem: (k: string) => { mem.delete(k) },
    })
    const downloaded = await fetchCocoputsTable(
      { taxid: '3702', name: 'Arabidopsis thaliana', compartment: 'mitochondrion', source: 'RefSeq' },
      async (url) => (url.includes('objQry') ? '537' : sampleCodonCsv()),
    )
    expect(downloaded.id).toBe('custom:3702:mitochondrion')
    expect(downloaded.label).toBe('Arabidopsis thaliana (mitochondrion)')
    expect(downloaded.table.tableId).toBe(1)
    saveCustomCodonTable(downloaded)
    const loaded = loadCustomCodonTables()
    expect(loaded).toHaveLength(1)
    expect(loaded[0].id).toBe('custom:3702:mitochondrion')
    expect(loaded[0].table.counts.TTT).toBe(100)
    expect(mem.has(CUSTOM_CODON_TABLES_KEY)).toBe(true)
    removeCustomCodonTable(downloaded.id)
    expect(loadCustomCodonTables()).toEqual([])
  })

  it('CodonView offers Porphyridium purpureum nuclear as a built-in host and a neutral Fetch table button', () => {
    const html = render(payloadOf('ATGGCTAAACCCGGGTTTAAGGATGAACTGTAA', null))
    expect(html).toContain('Porphyridium purpureum nuclear (table 1)')
    expect(html).toContain('Fetch table…')
  })
})
