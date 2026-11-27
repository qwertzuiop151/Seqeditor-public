// issue #53 — the pure parts of "BLAST this selection at NCBI": the URL we hand the browser and the job
// title that labels the run on NCBI's results page.
import { describe, it, expect } from 'vitest'
import { ncbiBlastUrl, blastJobTitle } from './blastAtNcbi'

describe('ncbiBlastUrl', () => {
  it('targets the nucleotide BLAST form with the query in it', () => {
    const url = new URL(ncbiBlastUrl('ATGCGTACGT'))
    expect(url.origin + url.pathname).toBe('https://blast.ncbi.nlm.nih.gov/Blast.cgi')
    expect(url.searchParams.get('PAGE_TYPE')).toBe('BlastSearch')
    expect(url.searchParams.get('PROGRAM')).toBe('blastn')
    // issue #117 wants core_nt; issue #143 measured that sending DATABASE=core_nt makes NCBI mark
    // core_nt AND nt as selected, and the browser opens on nt. No parameter = core_nt (first option).
    expect(url.searchParams.has('DATABASE')).toBe(false)
    expect(url.searchParams.get('QUERY')).toBe('ATGCGTACGT')
  })

  it('omits the job title when there is none, and carries it when there is', () => {
    expect(new URL(ncbiBlastUrl('ATGC')).searchParams.has('JOB_TITLE')).toBe(false)
    expect(new URL(ncbiBlastUrl('ATGC', 'pDC128 1-4')).searchParams.get('JOB_TITLE')).toBe('pDC128 1-4')
  })
})

describe('blastJobTitle', () => {
  it('reports 1-based inclusive coordinates, matching what the editor shows', () => {
    expect(blastJobTitle('pDC128', 0, 19)).toBe('pDC128 1-20')
  })

  it('drops the file extension so the title reads as the construct name', () => {
    expect(blastJobTitle('pDC128.gb', 99, 199)).toBe('pDC128 100-200')
  })

  it('falls back to a generic name for an untitled document', () => {
    expect(blastJobTitle('', 0, 0)).toBe('sequence 1-1')
  })
})
