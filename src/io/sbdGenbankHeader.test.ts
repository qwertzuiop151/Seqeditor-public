// A GenBank file written from a .sbd must carry the header the format expects.
//
// Measured against SnapGene's export of pDC071f: its header is 397 characters, ours was 80 — we
// went straight from LOCUS to FEATURES. A `.sbd` states none of those fields, so they are filled
// with the same placeholders SnapGene and SeqBuilder use for a construct with no database entry.
//
// The column positions are part of the contract, not decoration: GenBank keyword fields are twelve
// columns wide and the value starts at column 13. bio-parsers wrote ACCESSION with eleven and
// VERSION with nine, so every file we produced had two mis-aligned header lines (patched).
import { describe, expect, it } from 'vitest'
import { genbankTextOfRebuilt } from './exportSequence'

const BASES = 'atgcatgcatgcatgcatgcatgcatgcatgcatgcatgcatgcatgcatgcatgcatgcatgc'

/** What openSbd attaches; kept here as data so the test does not need a .sbd binary. */
function sbdLike(circular: boolean) {
  return {
    name: 'pTEST',
    circular,
    sequence: BASES.repeat(4),
    definition: circular ? 'synthetic circular DNA' : 'synthetic DNA',
    accession: '.',
    version: '.',
    extraLines: ['KEYWORDS    .', 'SOURCE      synthetic DNA construct', '  ORGANISM  synthetic DNA construct'],
    features: [{ id: 'f1', name: 'x', type: 'misc_feature', start: 10, end: 40, strand: 1 }],
  }
}

/** The value of a header line, and the column it starts in (1-based). */
function headerField(text: string, keyword: string) {
  const line = text.split(/\r?\n/).find((l) => l.startsWith(keyword))
  if (!line) return null
  const m = new RegExp(`^${keyword}(\\s+)(.*)$`).exec(line)
  return m ? { value: m[2].trim(), column: keyword.length + m[1].length + 1 } : null
}

describe('GenBank header for a document that came from a .sbd', () => {
  const text = genbankTextOfRebuilt(sbdLike(true))

  it('carries every field the format expects', () => {
    for (const kw of ['LOCUS', 'DEFINITION', 'ACCESSION', 'VERSION', 'KEYWORDS', 'SOURCE']) {
      expect(headerField(text, kw), `${kw} is missing`).not.toBeNull()
    }
    expect(text).toContain('  ORGANISM  synthetic DNA construct')
  })

  it('starts every header value in column 13', () => {
    const wrong: string[] = []
    for (const kw of ['LOCUS', 'DEFINITION', 'ACCESSION', 'VERSION', 'KEYWORDS', 'SOURCE']) {
      const f = headerField(text, kw)
      if (f && f.column !== 13) wrong.push(`${kw} at column ${f.column}`)
    }
    expect(wrong).toEqual([])
  })

  it('says circular DNA for a plasmid and plain DNA otherwise', () => {
    expect(headerField(genbankTextOfRebuilt(sbdLike(true)), 'DEFINITION')?.value).toBe('synthetic circular DNA')
    expect(headerField(genbankTextOfRebuilt(sbdLike(false)), 'DEFINITION')?.value).toBe('synthetic DNA')
  })

  it('puts the header BEFORE the feature table', () => {
    const lines = text.split(/\r?\n/)
    expect(lines.findIndex((l) => l.startsWith('SOURCE'))).toBeLessThan(lines.findIndex((l) => l.startsWith('FEATURES')))
  })
})
