// A feature query searches what describes a feature (name, gene, note, product …), never its protein SEQUENCE: "gfp" met every CDS whose
// /translation holds the residues G-F-P and buried the real GFP among 567 rows (28.11.2026). And the list puts the feature NAMED like the
// query first, before one that only mentions it in a note.
import { describe, it, expect } from 'vitest'
import { featureHaystack, featureHitRank, flattenHits, searchLibrary, type SearchFeature, type SearchRecord } from './librarySearch'

const feat = (over: Partial<SearchFeature> = {}): SearchFeature => ({ name: 'f', type: 'CDS', start: 0, end: 9, strand: 1, qualifiers: {}, ...over })
const rec = (displayName: string, features: SearchFeature[]): SearchRecord => ({
  folderIdx: 0, folderName: 'Plasmide', rel: displayName, displayName, comments: [], circular: true, length: 1000, sequence: '', features,
})

describe('the protein translation is not searched as text', () => {
  it('leaves /translation out of the haystack and keeps the other qualifiers', () => {
    const f = feat({ name: 'ABC transporter', qualifiers: { translation: ['MKGFPLLR'], note: ['membrane'] } })
    expect(featureHaystack(f)).toEqual(['ABC transporter', 'membrane'])
  })

  it('leaves out every value that IS a sequence, in whatever field (primer bases in /primer or /label), and keeps short names', () => {
    const f = feat({ name: 'oDC101', type: 'primer_bind', qualifiers: { primer: ['GATCGGTACCATGGCTAGCAAAG'], label: ['ACGTACGTACGTACGTAC'], note: ['GATA box', 'fwd'] } })
    expect(featureHaystack(f)).toEqual(['oDC101', 'GATA box', 'fwd'])
    const records = [rec('pDC010.gb', [f])]
    expect(searchLibrary(records, { mode: 'feature', text: 'ggtacc' }).length).toBe(0)
    expect(searchLibrary(records, { mode: 'feature', text: 'gata' }).length).toBe(1)
  })

  it('a name query does not match a CDS only because its protein holds the residues', () => {
    const records = [rec('genome.gb', [feat({ name: '16S rRNA methyltransferase', qualifiers: { translation: ['MRPPGFPWLRI'] } })])]
    expect(searchLibrary(records, { mode: 'feature', text: 'gfp' }).length).toBe(0)
  })
})

describe('the named feature comes first', () => {
  it('ranks name equal < word start < contained < other field', () => {
    expect(featureHitRank('GFP', 'gfp')).toBe(0)
    expect(featureHitRank('GFP-NLS', 'gfp')).toBe(1)
    expect(featureHitRank('sGFP', 'gfp')).toBe(2)
    expect(featureHitRank('reporter', 'gfp')).toBe(3)
  })

  it('the result list puts GFP above an alphabetically earlier feature that only mentions it', () => {
    const records = [
      rec('pDC001.gb', [feat({ name: 'AAA reporter', qualifiers: { note: ['fused to gfp'] } })]),
      rec('pDC002.gb', [feat({ name: 'eGFP', type: 'CDS' }), feat({ name: 'GFP', type: 'CDS', start: 100, end: 819 })]),
    ]
    const labels = flattenHits(searchLibrary(records, { mode: 'feature', text: 'gfp' })).map((h) => h.label)
    expect(labels).toEqual(['GFP', 'eGFP', 'AAA reporter'])
  })
})
