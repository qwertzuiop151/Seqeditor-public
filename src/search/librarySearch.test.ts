// Unit tests for the issue #46 library-search core. Covers the three chosen dimensions (features,
// DNA motif with revcomp/IUPAC/origin-spanning, 6-frame protein motif), the length filter and
// the GenBank→record mapping.
import { describe, it, expect } from 'vitest'
import {
  revComp,
  cleanSequenceInput,
  nonNucleotideChars,
  isNucleotideQuery,
  featureHaystack,
  isRunnableQuery,
  searchRecord,
  searchLibrary,
  collectFeatureTypes,
  groupHits,
  matchedBases,
  hitLength,
  flattenHits,
  featureTerms,
  isCombinedFeatureQuery,
  toSearchRecord,
  type SearchRecord,
  type SearchFeature,
} from './librarySearch'

const feat = (over: Partial<SearchFeature> = {}): SearchFeature => ({
  name: 'f',
  type: 'misc_feature',
  start: 0,
  end: 9,
  strand: 1,
  qualifiers: {},
  ...over,
})

const rec = (over: Partial<SearchRecord> = {}): SearchRecord => ({
  folderIdx: 0,
  folderName: 'Plasmide',
  rel: 'x.gb',
  displayName: 'x.gb',
  comments: [],
  circular: false,
  length: 0,
  sequence: '',
  features: [],
  ...over,
})

describe('revComp', () => {
  it('complements and reverses, IUPAC included', () => {
    expect(revComp('ATGC')).toBe('GCAT')
    expect(revComp('AARYN')).toBe('NRYTT')
  })
  it('passes unknown characters through', () => {
    expect(revComp('AT-GC')).toBe('GC-AT')
  })
})

describe('input hygiene', () => {
  it('strips whitespace and digits from a pasted block', () => {
    expect(cleanSequenceInput('  1 atgc\n61 gg ')).toBe('ATGCGG')
  })

  // NOT issue #58. These were written believing the FASTA header explained that report; it does
  // not — the user pastes plain text. The header case is a genuine gap found while probing, so the
  // handling stays, but it must not be read as evidence that #58 is fixed. It is not.
  it('ignores a FASTA header, which a pasted sequence can carry', () => {
    expect(cleanSequenceInput('>pDC128 fragment\nATGC\nGGTT')).toBe('ATGCGGTT')
    expect(isNucleotideQuery('>seq1 some description\nacgtacgt')).toBe(true)
  })

  it('ignores a FASTA comment line too, and several records at once', () => {
    expect(cleanSequenceInput('; a comment\n>one\nAC\n>two\nGT')).toBe('ACGT')
  })

  it('does not treat a ">" inside the sequence as a header', () => {
    // Only a line START marks a header; anything else stays visible so it can be reported.
    expect(cleanSequenceInput('AC>GT')).toBe('AC>GT')
    expect(isNucleotideQuery('AC>GT')).toBe(false)
  })

  it('names the characters that are not nucleotide codes rather than deleting them', () => {
    // Silently dropping what we do not recognise is how a degenerate base once vanished from a
    // query while the remainder was reported as a full match.
    expect(nonNucleotideChars('ACGT')).toEqual([])
    expect(nonNucleotideChars('AC?GT!')).toEqual(['?', '!'])
    expect(nonNucleotideChars('>hdr\nACQQGT')).toEqual(['Q'])
  })
  it('accepts plain and ambiguous nucleotide input', () => {
    expect(isNucleotideQuery('atgcn')).toBe(true)
    expect(isNucleotideQuery('ryswkm')).toBe(true)
    expect(isNucleotideQuery('')).toBe(false)
  })

  it('rejects characters that are no nucleotide code at all', () => {
    expect(isNucleotideQuery('GFP')).toBe(false) // F and P are not IUPAC
    expect(isNucleotideQuery('MEQK')).toBe(false)
  })

  // Deliberate: H/D/V/B ARE IUPAC codes, so a His-tag query is also a legal DNA string. The
  // search mode is therefore chosen explicitly by the user — this helper is only a soft hint,
  // never an auto-switch, because "HHHHHH" is genuinely ambiguous between the two readings.
  it('treats a His-tag motif as valid nucleotide input too (H = A/C/T)', () => {
    expect(isNucleotideQuery('HHHHHH')).toBe(true)
  })
})

describe('feature search', () => {
  const r = rec({
    features: [
      feat({ name: 'NOS terminator', type: 'terminator', start: 100, end: 199 }),
      feat({ name: 'GFP', type: 'CDS', start: 200, end: 899, qualifiers: { product: ['green fluorescent protein'] } }),
      feat({ name: 'AmpR', type: 'CDS', start: 900, end: 1700, strand: -1 }),
    ],
  })

  it('finds by feature name, case-insensitively', () => {
    const hits = searchRecord(r, { mode: 'feature', text: 'nos' })!.hits
    expect(hits).toHaveLength(1)
    expect(hits[0].label).toBe('NOS terminator')
  })

  it('reports 1-based inclusive coordinates', () => {
    const h = searchRecord(r, { mode: 'feature', text: 'nos' })!.hits[0]
    expect([h.start, h.end]).toEqual([101, 200])
  })

  it('also matches qualifier values, not just the name', () => {
    const hits = searchRecord(r, { mode: 'feature', text: 'fluorescent' })!.hits
    expect(hits[0].label).toBe('GFP')
  })

  it('restricts to a feature type', () => {
    expect(searchRecord(r, { mode: 'feature', text: '', featureType: 'CDS' })!.hits).toHaveLength(2)
    expect(searchRecord(r, { mode: 'feature', text: 'ampr', featureType: 'terminator' })).toBeNull()
  })

  it('carries the strand through', () => {
    expect(searchRecord(r, { mode: 'feature', text: 'ampr' })!.hits[0].forward).toBe(false)
  })

  it('featureHaystack exposes name + all qualifier values', () => {
    expect(featureHaystack(r.features[1])).toEqual(['GFP', 'green fluorescent protein'])
  })
})

describe('sequence search', () => {
  it('finds a motif on the plus strand', () => {
    const r = rec({ sequence: 'AAAGGATCCTTT', length: 12 })
    const h = searchRecord(r, { mode: 'sequence', text: 'ggatcc' })!.hits
    expect(h).toHaveLength(1)
    expect([h[0].start, h[0].end]).toEqual([4, 9])
  })

  it('finds a motif on the minus strand and marks it', () => {
    const r = rec({ sequence: 'AAACATTTTTT', length: 11 }) // revcomp of ATG = CAT
    const h = searchRecord(r, { mode: 'sequence', text: 'ATG' })!.hits
    expect(h).toHaveLength(1)
    expect(h[0].forward).toBe(false)
    expect([h[0].start, h[0].end]).toEqual([4, 6])
  })

  it('does not double-report a palindromic site', () => {
    const r = rec({ sequence: 'AAAGAATTCTTT', length: 12 }) // EcoRI is its own revcomp
    expect(searchRecord(r, { mode: 'sequence', text: 'GAATTC' })!.hits).toHaveLength(1)
  })

  it('honours IUPAC ambiguity in the query', () => {
    const r = rec({ sequence: 'AAACATGCTTT', length: 11 })
    expect(searchRecord(r, { mode: 'sequence', text: 'CANGC' })!.hits).toHaveLength(1)
    expect(searchRecord(r, { mode: 'sequence', text: 'CAYGC' })!.hits).toHaveLength(1) // Y = C/T
    expect(searchRecord(r, { mode: 'sequence', text: 'CARGC' })).toBeNull() // R = A/G, no match
  })

  it('reports overlapping repeats individually (oligo-dT decision)', () => {
    const r = rec({ sequence: 'AAAAAA', length: 6 })
    expect(searchRecord(r, { mode: 'sequence', text: 'AAA' })!.hits).toHaveLength(4)
  })

  it('finds a site spanning the origin on a circular molecule', () => {
    const r = rec({ sequence: 'TCCAAAAAGGA', length: 11, circular: true }) // GGATCC across the origin
    const h = searchRecord(r, { mode: 'sequence', text: 'GGATCC' })!.hits
    expect(h).toHaveLength(1)
    expect([h[0].start, h[0].end]).toEqual([9, 3])
  })

  it('does NOT wrap on a linear molecule', () => {
    const r = rec({ sequence: 'TCCAAAAAGGA', length: 11, circular: false })
    expect(searchRecord(r, { mode: 'sequence', text: 'GGATCC' })).toBeNull()
  })

  it('tolerates a pasted, formatted sequence', () => {
    const r = rec({ sequence: 'AAAGGATCCTTT', length: 12 })
    expect(searchRecord(r, { mode: 'sequence', text: ' 1 gga tcc\n' })!.hits).toHaveLength(1)
  })
})

describe('protein search', () => {
  // CACCATCACCATCACCAT = His6 in frame +1
  const his6 = 'CACCATCACCATCACCAT'

  it('finds a peptide motif regardless of codon choice', () => {
    const r = rec({ sequence: 'ATG' + his6 + 'TAA', length: 24 })
    const h = searchRecord(r, { mode: 'protein', text: 'HHHHHH' })!.hits
    expect(h.length).toBeGreaterThanOrEqual(1)
    expect(h[0].forward).toBe(true)
    expect([h[0].start, h[0].end]).toEqual([4, 21])
  })

  it('finds the motif encoded on the reverse strand', () => {
    const r = rec({ sequence: 'ATG' + revComp(his6) + 'TAA', length: 24 })
    const h = searchRecord(r, { mode: 'protein', text: 'HHHHHH' })!.hits
    expect(h.some((x) => !x.forward)).toBe(true)
  })

  it('supports X as a wildcard residue', () => {
    const r = rec({ sequence: 'ATGGATTACAAGTAA', length: 15 }) // M D Y K
    expect(searchRecord(r, { mode: 'protein', text: 'DXK' })!.hits.length).toBeGreaterThanOrEqual(1)
    expect(searchRecord(r, { mode: 'protein', text: 'DWK' })).toBeNull()
  })

  it('names the feature the hit falls into', () => {
    const r = rec({
      sequence: 'ATG' + his6 + 'TAA',
      length: 24,
      features: [feat({ name: 'tagged CDS', type: 'CDS', start: 0, end: 23 })],
    })
    expect(searchRecord(r, { mode: 'protein', text: 'HHHHHH' })!.hits[0].detail).toContain('tagged CDS')
  })
})

describe('length filter', () => {
  const r = rec({ sequence: 'GGATCC'.padEnd(5000, 'A'), length: 5000, features: [feat({ name: 'GFP' })] })

  it('excludes a file outside the range', () => {
    expect(searchRecord(r, { mode: 'feature', text: 'gfp', maxLength: 4000 })).toBeNull()
    expect(searchRecord(r, { mode: 'feature', text: 'gfp', minLength: 6000 })).toBeNull()
  })

  it('keeps a file inside the range', () => {
    expect(searchRecord(r, { mode: 'feature', text: 'gfp', minLength: 1000, maxLength: 6000 })).not.toBeNull()
  })
})

describe('query guards', () => {
  it('an empty query never matches everything', () => {
    expect(isRunnableQuery({ mode: 'feature', text: '' })).toBe(false)
    expect(isRunnableQuery({ mode: 'sequence', text: '   ' })).toBe(false)
    expect(isRunnableQuery({ mode: 'feature', text: '', featureType: 'CDS' })).toBe(true)
  })
})

describe('searchLibrary', () => {
  const a = rec({ displayName: 'a.gb', rel: 'a.gb', features: [feat({ name: 'GFP' })] })
  const b = rec({ displayName: 'b.gb', rel: 'b.gb', features: [feat({ name: 'GFP' }), feat({ name: 'GFP tag' })] })
  const c = rec({ displayName: 'c.gb', rel: 'c.gb', features: [feat({ name: 'AmpR' })] })

  it('returns only matching files, most hits first', () => {
    const res = searchLibrary([a, b, c], { mode: 'feature', text: 'gfp' })
    expect(res.map((r) => r.record.displayName)).toEqual(['b.gb', 'a.gb'])
  })

  it('collects the distinct feature types for the dropdown', () => {
    expect(collectFeatureTypes([a, rec({ features: [feat({ type: 'CDS' })] })])).toEqual(['CDS', 'misc_feature'])
  })
})

describe('toSearchRecord (GenBank-grade mapping)', () => {
  const origin = { folderIdx: 1, folderName: 'Share', rel: 'sub/p1.gb', displayName: 'p1.gb' }

  it('maps metadata, features and primers', () => {
    const r = toSearchRecord(
      {
        name: 'pDC128',
        definition: 'a test plasmid',
        accession: '.',
        date: '10-JUL-2026',
        circular: true,
        sequence: 'ATGC',
        extraLines: ['KEYWORDS    .', '  ORGANISM  synthetic DNA construct'],
        features: [{ name: 'bla', type: 'promoter', start: 95, end: 199, strand: 1, notes: { note: ['color: #8080ff'] } }],
        primers: [{ name: 'oJF1', start: 5, end: 25, forward: false }],
      },
      origin,
    )
    expect(r.name).toBe('pDC128')
    expect(r.definition).toBe('a test plasmid')
    expect(r.accession).toBeUndefined() // GenBank's bare "." means absent
    expect(r.organism).toBe('synthetic DNA construct')
    expect(r.circular).toBe(true)
    expect(r.length).toBe(4)
    expect(r.features).toHaveLength(2)
    expect(r.features[0].qualifiers.note).toEqual(['color: #8080ff'])
    expect(r.features[1]).toMatchObject({ name: 'oJF1', type: 'primer', strand: -1 })
    expect(r.folderName).toBe('Share')
  })

  it('accepts id-keyed feature objects (live OVE shape) as well as arrays', () => {
    const r = toSearchRecord({ sequence: 'AT', features: { x1: { name: 'a', type: 'CDS', start: 0, end: 1 } } }, origin)
    expect(r.features).toHaveLength(1)
  })

  it('survives a junk/empty parse without throwing', () => {
    const r = toSearchRecord(null, origin)
    expect(r.features).toEqual([])
    expect(r.length).toBe(0)
  })
})

// The live search re-runs on EVERY keystroke, so per-record work that doesn't depend on the query
// (upper-casing, the six translated frames) is cached in a WeakMap. These guard that the cache is
// a pure speed-up: repeated and interleaved searches must return exactly the same results.
describe('frame cache (live-search performance) stays correct', () => {
  const r = rec({ sequence: 'ATGCACCATCACCATCACCATTAA', length: 24, features: [feat({ name: 'CDS1', type: 'CDS', start: 0, end: 23 })] })

  it('gives identical results when the same record is searched repeatedly', () => {
    const a = searchRecord(r, { mode: 'protein', text: 'HHHHHH' })
    const b = searchRecord(r, { mode: 'protein', text: 'HHHHHH' })
    expect(b).toEqual(a)
    expect(a!.hits.length).toBeGreaterThan(0)
  })

  it('is not confused by interleaving different queries and modes on one record', () => {
    const first = searchRecord(r, { mode: 'protein', text: 'HHH' })!.hits.length
    searchRecord(r, { mode: 'sequence', text: 'ATGCAC' })
    searchRecord(r, { mode: 'protein', text: 'MHH' })
    searchRecord(r, { mode: 'feature', text: 'CDS1' })
    expect(searchRecord(r, { mode: 'protein', text: 'HHH' })!.hits.length).toBe(first)
  })

  it('keeps records independent (cache is per record, not global)', () => {
    const other = rec({ sequence: 'ATGGATTACAAGTAA', length: 15 })
    expect(searchRecord(other, { mode: 'protein', text: 'HHHHHH' })).toBeNull()
    expect(searchRecord(r, { mode: 'protein', text: 'HHHHHH' })!.hits.length).toBeGreaterThan(0)
  })

  it('a rebuilt record with changed content is searched fresh, not from a stale cache', () => {
    const v1 = rec({ sequence: 'ATGCACCATCACCATCACCATTAA', length: 24 })
    expect(searchRecord(v1, { mode: 'protein', text: 'HHHHHH' })).not.toBeNull()
    // Same identity-shaped record, different sequence → a NEW object, so a new cache entry.
    const v2 = rec({ sequence: 'ATGGATTACAAGTAA', length: 15 })
    expect(searchRecord(v2, { mode: 'protein', text: 'HHHHHH' })).toBeNull()
  })
})

// A project rule: the result list must be a list of THE THING SEARCHED FOR, with the file as
// secondary info — and each row must show the ACTUAL find, not the query echoed back.
describe('flat hit list (what you searched for is the row unit)', () => {
  it('flattens per-file results into one list carrying its file', () => {
    const a = rec({ displayName: 'a.gb', features: [feat({ name: 'NOS terminator', type: 'terminator' })] })
    const b = rec({ displayName: 'b.gb', features: [feat({ name: 'NOS terminator', type: 'terminator' })] })
    const flat = flattenHits(searchLibrary([a, b], { mode: 'feature', text: 'nos' }))
    expect(flat).toHaveLength(2)
    expect(flat.map((h) => h.label)).toEqual(['NOS terminator', 'NOS terminator'])
    expect(flat.map((h) => h.record.displayName)).toEqual(['a.gb', 'b.gb'])
  })

  it('clusters identical findings together, then by file, then by position', () => {
    const a = rec({ displayName: 'b.gb', features: [feat({ name: 'Zeta', start: 50, end: 60 }), feat({ name: 'Alpha' })] })
    const b = rec({ displayName: 'a.gb', features: [feat({ name: 'Zeta', start: 10, end: 20 })] })
    const flat = flattenHits(searchLibrary([a, b], { mode: 'feature', text: '' , featureType: 'misc_feature' }))
    expect(flat.map((h) => `${h.label}/${h.record.displayName}`)).toEqual(['Alpha/b.gb', 'Zeta/a.gb', 'Zeta/b.gb'])
  })

  it('sequence rows show the REAL matched bases, not the query — ambiguous query, differing hits', () => {
    // CNTGC matches both CATGC (N=A) and CGTGC (N=G) — the ambiguity sits exactly where the two
    // real hits differ, so the rows must show those two different stretches.
    const r = rec({ sequence: 'GGCATGCCCCGGCGTGCCC', length: 19 })
    const flat = flattenHits(searchLibrary([r], { mode: 'sequence', text: 'CNTGC' }))
    const labels = flat.filter((h) => h.forward).map((h) => h.label)
    expect(labels).toContain('CATGC')
    expect(labels).toContain('CGTGC')
    expect(labels).not.toContain('CNTGC') // never the input echoed back
  })

  it('a minus-strand row reads 5→3 on its own strand', () => {
    const r = rec({ sequence: 'AAACATTTT', length: 9 }) // CAT on the plus strand = ATG read on the minus
    const h = flattenHits(searchLibrary([r], { mode: 'sequence', text: 'ATG' }))
    expect(h).toHaveLength(1)
    expect(h[0].forward).toBe(false)
    expect(h[0].label).toBe('ATG')
  })

  it('protein rows show the residues actually found when a wildcard was used', () => {
    const r = rec({ sequence: 'ATGGATTACAAGTAA', length: 15 }) // M D Y K
    const flat = flattenHits(searchLibrary([r], { mode: 'protein', text: 'DXK' }))
    expect(flat.some((h) => h.label === 'DYK')).toBe(true)
    expect(flat.some((h) => h.label === 'DXK')).toBe(false)
  })
})

// the project rules-adjacent (user 2026-07-23): identical finds across files collapse into ONE group so the
// same "Ubiquitin 10 promoter" isn't listed ten times; expandable to see every file.
describe('groupHits — collapse identical finds across files', () => {
  const promoter = 'TTGACGGCTAGCTCAGTCCTAGGTACAATGCTAGC'
  const mk = (name: string, seq: string, type = 'promoter') =>
    rec({ displayName: name, rel: name, sequence: seq, length: seq.length, features: [feat({ name: 'UBQ10', type, start: 0, end: seq.length - 1 })] })

  it('groups same name + type + bases into one, counting the files', () => {
    const files = [mk('c.gb', promoter), mk('a.gb', promoter), mk('b.gb', promoter)]
    const groups = groupHits(flattenHits(searchLibrary(files, { mode: 'feature', text: 'UBQ10' })))
    expect(groups).toHaveLength(1)
    expect(groups[0].count).toBe(3)
    expect(groups[0].representative.record.displayName).toBe('a.gb') // alphabetically first
    expect(groups[0].members.map((m) => m.record.displayName)).toEqual(['a.gb', 'b.gb', 'c.gb'])
  })

  // UX review 09.10.2026: the pill printed `count` as "N files" and read "7 files" in a folder of 5,
  // because a file holding the find twice is two members of the group.
  it('counts FILES apart from matches when one file holds the find twice', () => {
    const twice = rec({ displayName: 'a.gb', rel: 'a.gb', sequence: 'GAATTCAAAAGAATTC', length: 16 })
    const once = rec({ displayName: 'b.gb', rel: 'b.gb', sequence: 'CCGAATTCCC', length: 10 })
    const groups = groupHits(flattenHits(searchLibrary([twice, once], { mode: 'sequence', text: 'GAATTC' })))
    const g = groups.find((x) => x.count > 1)!
    expect(g.count).toBe(3)
    expect(g.files).toBe(2)
  })

  it('does NOT merge a same-named feature with a different sequence', () => {
    const files = [mk('a.gb', promoter), mk('b.gb', promoter.replace('TTGACG', 'TTGACA'))]
    const groups = groupHits(flattenHits(searchLibrary(files, { mode: 'feature', text: 'UBQ10' })))
    expect(groups).toHaveLength(2) // same name, different bases → stay separate
  })

  it('keeps distinct feature names as separate groups', () => {
    const files = [mk('a.gb', promoter), rec({ displayName: 'b.gb', rel: 'b.gb', sequence: promoter, length: promoter.length, features: [feat({ name: 'NOS', type: 'terminator', start: 0, end: promoter.length - 1 })] })]
    const g2 = groupHits([...flattenHits(searchLibrary(files, { mode: 'feature', text: 'UBQ10' })), ...flattenHits(searchLibrary(files, { mode: 'feature', text: 'NOS' }))])
    expect(g2.length).toBe(2) // different names → two groups
  })

  it('matchedBases reads the reverse strand 5→3', () => {
    const r = rec({ sequence: 'AAACATTTT', length: 9 }) // CAT on plus = ATG on minus
    const h = flattenHits(searchLibrary([r], { mode: 'sequence', text: 'ATG' }))[0]
    expect(matchedBases(h, r.sequence)).toBe('ATG')
  })
})

describe('hitLength — the distinguishing characteristic for same-name features', () => {
  it('is the inclusive span length', () => {
    expect(hitLength({ start: 101, end: 200 }, 4400)).toBe(100)
    expect(hitLength({ start: 1, end: 1 }, 4400)).toBe(1)
  })
  it('handles an origin-spanning feature on a circular molecule', () => {
    // starts at 4390, wraps to 10 on a 4400 bp circle → 11 + 10 = 21
    expect(hitLength({ start: 4390, end: 10 }, 4400)).toBe(21)
  })
  it('explains why two same-named terminators do not group: different lengths', () => {
    const a = rec({ displayName: 'a.gb', sequence: 'ATATATATATAT', length: 12, features: [feat({ name: 'T', type: 'terminator', start: 0, end: 9 })] })
    const b = rec({ displayName: 'b.gb', sequence: 'GCGCGCGCGCGC', length: 12, features: [feat({ name: 'T', type: 'terminator', start: 0, end: 7 })] })
    const groups = groupHits(flattenHits(searchLibrary([a, b], { mode: 'feature', text: 'T' })))
    expect(groups).toHaveLength(2)
    const lengths = groups.map((g) => hitLength(g.representative, g.representative.record.length)).sort((x, y) => x - y)
    expect(lengths).toEqual([8, 10]) // visibly different lengths → the reason they stayed apart
  })
})

// Performance guards (user 2026-07-23: a 1-base query froze the app for 30 s). Short sequence /
// protein queries must not run, and a common query must stop collecting at a bounded cap.
describe('query guards prevent the freeze', () => {
  it('an ultra-short sequence query does not run (single/double base)', () => {
    expect(isRunnableQuery({ mode: 'sequence', text: 'A' })).toBe(false)
    expect(isRunnableQuery({ mode: 'sequence', text: 'AT' })).toBe(false) // 2 < 3
    expect(isRunnableQuery({ mode: 'sequence', text: 'ATG' })).toBe(true) // 3 = min
  })
  it('a single-residue protein query does not run', () => {
    expect(isRunnableQuery({ mode: 'protein', text: 'H' })).toBe(false)
    expect(isRunnableQuery({ mode: 'protein', text: 'HH' })).toBe(true)
  })
  it('feature search still runs from the first character', () => {
    expect(isRunnableQuery({ mode: 'feature', text: 'a' })).toBe(true)
  })
  it('stops collecting at the hit cap and reports truncation', () => {
    // A record full of "A"; query "AAAA" matches at almost every offset → far more than the cap.
    const r = rec({ sequence: 'A'.repeat(5000), length: 5000 })
    const res = searchLibrary([r], { mode: 'sequence', text: 'AAAA' }, 100)
    const total = res.reduce((n, f) => n + f.hits.length, 0)
    expect(total).toBeLessThanOrEqual(100)
    expect(res.truncated).toBe(true)
  })
  it('a normal query is not marked truncated', () => {
    const r = rec({ sequence: 'AAAGGATCCTTT', length: 12 })
    const res = searchLibrary([r], { mode: 'sequence', text: 'GGATCC' })
    expect(res.truncated).toBe(false)
  })
})

describe('a "+" between features: constructs that have all of them', () => {
  const gfp = feat({ name: 'GFP', type: 'CDS', start: 100, end: 400, qualifiers: { note: ['green fluorescent protein'] } })
  const nos = feat({ name: 'NOS terminator', type: 'terminator', start: 500, end: 700, strand: -1 })
  const t35 = feat({ name: 'CaMV 35S terminator', type: 'terminator', start: 800, end: 900 })
  const withBoth = rec({ displayName: 'both.gb', length: 1000, features: [nos, gfp, t35] })
  const gfpOnly = rec({ displayName: 'gfp.gb', length: 1000, features: [gfp, t35] })
  const nosOnly = rec({ displayName: 'nos.gb', length: 1000, features: [nos] })
  const records = [withBoth, gfpOnly, nosOnly]
  const q = (text: string, featureType?: string) => ({ mode: 'feature' as const, text, featureType })

  it('splits the terms and ignores empty ones', () => {
    expect(featureTerms('GFP + NOS terminator')).toEqual(['GFP', 'NOS terminator'])
    expect(featureTerms(' GFP +  ')).toEqual(['GFP'])
    expect(featureTerms('+')).toEqual([])
    expect(isCombinedFeatureQuery('GFP + NOS')).toBe(true)
    expect(isCombinedFeatureQuery('GFP NOS')).toBe(false)
    expect(isCombinedFeatureQuery('GFP +')).toBe(false)
  })
  it('lists only the constructs that have a feature for every term', () => {
    const r = searchLibrary(records, q('GFP + NOS terminator'))
    expect(r.map((f) => f.record.displayName)).toEqual(['both.gb'])
  })
  it('lists every feature that met a term, in map order, each with its own position and strand', () => {
    const hits = searchLibrary(records, q('GFP + NOS terminator'))[0].hits
    expect(hits.map((h) => [h.label, h.start, h.end, h.forward])).toEqual([['GFP', 101, 401, true], ['NOS terminator', 501, 701, false]])
  })
  it('one term may be met by a feature that a second term also names', () => {
    const hits = searchLibrary(records, q('terminator + NOS'))
    expect(hits.map((f) => f.record.displayName)).toEqual(['both.gb', 'nos.gb'])
    expect(hits[0].hits.map((h) => h.label).sort()).toEqual(['CaMV 35S terminator', 'NOS terminator'])
  })
  it('words inside one term still belong to one feature', () => {
    expect(searchLibrary(records, q('GFP terminator')).length).toBe(0)
    expect(searchLibrary(records, q('GFP + terminator')).map((f) => f.record.displayName).sort()).toEqual(['both.gb', 'gfp.gb'])
  })
  it('a trailing "+" while typing is a plain query, and "+" alone finds nothing', () => {
    expect(searchLibrary(records, q('GFP +')).map((f) => f.record.displayName).sort()).toEqual(['both.gb', 'gfp.gb'])
    expect(searchLibrary(records, q('+')).length).toBe(0)
  })
  it('the type filter applies to every term', () => {
    expect(searchLibrary(records, q('GFP + NOS', 'terminator')).length).toBe(0)
    expect(searchLibrary(records, q('NOS + CaMV', 'terminator')).map((f) => f.record.displayName)).toEqual(['both.gb'])
  })
  it('the rows of one construct stand together, and identical finds of different constructs are not merged', () => {
    const both2 = rec({ displayName: 'both2.gb', length: 1000, features: [nos, gfp] })
    const files = searchLibrary([withBoth, both2], q('GFP + NOS'))
    const flat = flattenHits(files, { byFile: true })
    expect(flat.map((h) => `${h.record.displayName}:${h.label}`)).toEqual(['both.gb:GFP', 'both.gb:NOS terminator', 'both2.gb:GFP', 'both2.gb:NOS terminator'])
    expect(groupHits(flat, { ungrouped: true })).toHaveLength(4)
    expect(groupHits(flat).length).toBeLessThan(4)
  })
})
