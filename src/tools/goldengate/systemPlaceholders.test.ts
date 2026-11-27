// The placeholder genes are a setting of the overhang system: which gene marks an empty vector, picked
// from an annotated CDS of the folders, stored with the system, and used by the fragment index. A shipped
// system can be edited and reset.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SearchRecord } from '../../search/librarySearch'
import { synonymousCodons } from '../codon/geneticCode'
import { revComp } from '../../util/dna'
import { COUNTER_SELECTION_MARKERS, LACZ_ALPHA_MARKER, cdsNamesIn, counterSelectionIn, markerFromFolder, normalizeMarker, proteinOfCds } from './counterSelection'
import { indexFragments, overhangsInFolder, siteFree, slotsCarrying, withoutEmptyVectors } from './fragmentIndex'
import { GOLDEN_GATE_SYSTEM, GREENGATE_SYSTEM, deleteUserSystem, getAllSystems, isEditedBuiltIn, normalizeSystem, placeholdersOf, saveUserSystem } from './overhangSystems'
import { resolveEnzyme } from './systemEnzyme'
import { BSAI, OH, SAPI, entry, filler } from './syntheticParts'

// the first 63 residues of a GFP: stands in for "a gene of another kit's empty vectors"
const GFP_N = 'MSKGEELFTGVVPILVELDGDVNGHKFSVSGEGEGDATYGKLTLKFICTTGKLPVPWPTLVTTF'
const backTranslate = (p: string, pick: 'first' | 'last' = 'first'): string =>
  [...p].map((aa) => synonymousCodons(aa)[pick === 'first' ? 0 : synonymousCodons(aa).length - 1]).join('')

function recordOf(name: string, sequence: string, features: SearchRecord['features'] = []): SearchRecord {
  return { folderIdx: 0, folderName: 'kit', rel: `${name}.gb`, displayName: `${name}.gb`, comments: [], circular: true, length: sequence.length, sequence, features }
}

/** A plasmid with one annotated CDS, on the forward or the reverse strand. */
function withCds(name: string, gene: string, strand: 1 | -1, cdsName = 'amilCP'): SearchRecord {
  const cds = gene + 'TAA'
  const lead = filler(50, 5)
  const seq = lead + (strand === 1 ? cds : revComp(cds)) + filler(50, 6)
  return recordOf(name, seq, [{ name: cdsName, type: 'CDS', start: 50, end: 50 + cds.length - 1, strand, qualifiers: {} }])
}

describe('a marker as the store may hold it', () => {
  it('keeps a name and a protein of at least one window, upper-cased, letters only', () => {
    expect(normalizeMarker({ name: ' amilCP ', protein: 'msk gee lft gvv pil vel dgd vng' })).toEqual({ name: 'amilCP', protein: 'MSKGEELFTGVVPILVELDGDVNG' })
    expect(normalizeMarker({ name: 'short', protein: 'MSKGEE' })).toBeNull()
    expect(normalizeMarker({ name: '', protein: GFP_N })).toBeNull()
    expect(normalizeMarker(null)).toBeNull()
  })
})

describe('placeholder genes of a system', () => {
  it('a system that names none uses ccdB and sacB; an empty list means none; the stored list survives normalising', () => {
    const base = { id: 'x', name: 'X', enzyme: 'BsaI', overhangs: [{ seq: 'ACCT', name: 'A' }] }
    expect(placeholdersOf(normalizeSystem(base)!)).toEqual(COUNTER_SELECTION_MARKERS)
    expect(placeholdersOf(normalizeSystem({ ...base, placeholders: [] })!)).toEqual([])
    const own = normalizeSystem({ ...base, placeholders: [{ name: 'GFPN', protein: GFP_N }, { name: 'gfpn', protein: GFP_N }, { name: 'bad', protein: 'MK' }] })!
    expect(own.placeholders).toEqual([{ name: 'GFPN', protein: GFP_N }])
  })

  it('a gene chosen for the system marks its empty vectors; the default genes do not see it, an empty list sees nothing', () => {
    const gene = backTranslate(GFP_N)
    const dna = filler(90, 1) + gene + filler(90, 2)
    expect(counterSelectionIn(dna)).toEqual([])
    expect(counterSelectionIn(dna, [{ name: 'GFPN', protein: GFP_N }])).toEqual(['GFPN'])
    expect(counterSelectionIn(revComp(dna), [{ name: 'GFPN', protein: GFP_N }])).toEqual(['GFPN'])
    expect(counterSelectionIn(dna, [])).toEqual([])
    expect(counterSelectionIn(backTranslate(COUNTER_SELECTION_MARKERS[0].protein), [])).toEqual([])
  })

  it('the fragment index follows the markers: the same record is re-cut when they change', () => {
    const empty = recordOf('pOther', entry('pOther', OH.B, backTranslate(GFP_N), OH.C, 70).sequence)
    const recs = [empty]
    const marked = (m: Parameters<typeof indexFragments>[2]) => siteFree(indexFragments(recs, BSAI, m)).filter((f) => f.marker).map((f) => f.marker)
    expect(marked(undefined)).toEqual([])
    expect(marked([{ name: 'GFPN', protein: GFP_N }])).toEqual(['GFPN'])
    expect(marked([])).toEqual([])
    expect(withoutEmptyVectors(siteFree(indexFragments(recs, BSAI, [{ name: 'GFPN', protein: GFP_N }]))).map((f) => f.partName)).not.toContain('pOther')
    expect(withoutEmptyVectors(siteFree(indexFragments(recs, BSAI, []))).map((f) => f.partName)).toContain('pOther')
  })
})

describe('what a gene would hide', () => {
  it('counts the site-free slots that carry it, and leaves the index of the folders untouched', () => {
    const marker = { name: 'GFPN', protein: GFP_N }
    const recs = [recordOf('pOther', entry('pOther', OH.B, backTranslate(GFP_N), OH.C, 70).sequence), recordOf('pPlain', entry('pPlain', OH.B, filler(120, 8), OH.C, 71).sequence)]
    const before = indexFragments(recs, BSAI, [marker])
    expect(slotsCarrying(recs, BSAI, marker)).toBe(1)
    expect(slotsCarrying(recs, BSAI, { name: 'other', protein: COUNTER_SELECTION_MARKERS[0].protein })).toBe(0)
    // the same fragment objects come back: counting did not re-cut anything
    expect(indexFragments(recs, BSAI, [marker])[0]).toBe(before[0])
  })
})

describe('picking a gene from the folders', () => {
  const gene = backTranslate(GFP_N)

  it('lists the CDS names with the number of plasmids that carry each, most widespread first', () => {
    const recs = [withCds('p1', gene, 1), withCds('p2', gene, -1), withCds('p3', gene, 1, 'rare'), recordOf('p4', filler(200, 9))]
    expect(cdsNamesIn(recs)).toEqual([{ name: 'amilCP', plasmids: 2 }, { name: 'rare', plasmids: 1 }])
  })

  it('reads the protein from either strand, without the stop codon', () => {
    for (const strand of [1, -1] as const) {
      const rec = withCds('p', gene, strand)
      expect(proteinOfCds(rec, rec.features[0])).toBe(GFP_N)
    }
    expect(markerFromFolder([withCds('p', gene, -1)], 'amilCP')).toEqual({ name: 'amilCP', protein: GFP_N })
  })

  it('takes the protein most plasmids share, the longest on a tie, and refuses a CDS that does not translate cleanly', () => {
    const tagged = backTranslate(GFP_N + 'GSGSGSGSGS')
    expect(markerFromFolder([withCds('a', gene, 1), withCds('b', gene, 1), withCds('c', tagged, 1)], 'amilCP')?.protein).toBe(GFP_N)
    expect(markerFromFolder([withCds('a', gene, 1), withCds('c', tagged, 1)], 'amilCP')?.protein).toBe(GFP_N + 'GSGSGSGSGS')
    // an internal stop codon: not a coding sequence
    const broken = backTranslate(GFP_N.slice(0, 30)) + 'TAA' + backTranslate(GFP_N.slice(30))
    expect(markerFromFolder([withCds('d', broken, 1)], 'amilCP')).toBeNull()
    expect(markerFromFolder([withCds('d', gene, 1)], 'nothing')).toBeNull()
  })

  it('an annotation of another type counts when it is a clean ORF from a start codon (a kit may call the gene a Reporter)', () => {
    const rec = withCds('p', gene, 1, 'sfGFP')
    rec.features[0].type = 'Reporter'
    expect(markerFromFolder([rec], 'sfGFP')).toEqual({ name: 'sfGFP', protein: GFP_N })
    // not a start codon: refused for a non-CDS type, accepted as a CDS
    const noStart = backTranslate('K' + GFP_N.slice(1))
    const other = withCds('q', noStart, 1, 'odd')
    other.features[0].type = 'misc_feature'
    expect(markerFromFolder([other], 'odd')).toBeNull()
    other.features[0].type = 'CDS'
    expect(markerFromFolder([other], 'odd')?.protein).toBe('K' + GFP_N.slice(1))
  })

  it('a gene picked from the folders finds the empty vector it came from, though the slot was re-coded', () => {
    const marker = markerFromFolder([withCds('p', gene, 1)], 'amilCP')!
    const recoded = backTranslate(GFP_N, 'last')
    expect(counterSelectionIn(filler(80, 3) + recoded + filler(80, 4), [marker])).toEqual(['amilCP'])
  })
})

describe('a shipped system can be edited and reset', () => {
  const store = new Map<string, string>()
  beforeEach(() => {
    store.clear()
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('shows the shipped system until it is edited; the edit replaces it in place and stays marked as shipped', () => {
    expect(getAllSystems().map((s) => s.id)).toEqual([GREENGATE_SYSTEM.id, GOLDEN_GATE_SYSTEM.id])
    expect(isEditedBuiltIn(GREENGATE_SYSTEM.id)).toBe(false)
    saveUserSystem({ ...GREENGATE_SYSTEM, overhangs: [...GREENGATE_SYSTEM.overhangs, { seq: 'TGAC', name: 'X1' }], placeholders: [{ name: 'GFPN', protein: GFP_N }] })
    saveUserSystem({ id: 'mine', name: 'Mine', enzyme: 'BsaI', overhangs: [{ seq: 'ACCT', name: 'A' }] })
    const all = getAllSystems()
    expect(all.map((s) => s.id)).toEqual([GREENGATE_SYSTEM.id, GOLDEN_GATE_SYSTEM.id, 'mine'])
    expect(all[0].builtIn).toBe(true)
    expect(all[0].overhangs).toHaveLength(GREENGATE_SYSTEM.overhangs.length + 1)
    expect(placeholdersOf(all[0]).map((m) => m.name)).toEqual(['GFPN'])
    expect(isEditedBuiltIn(GREENGATE_SYSTEM.id)).toBe(true)
    expect(all[1].builtIn).toBe(true) // the second shipped system, untouched
    expect(all[2].builtIn).toBeUndefined()
  })

  it('resetting drops the edit and nothing else', () => {
    saveUserSystem({ ...GREENGATE_SYSTEM, enzyme: 'BpiI' })
    saveUserSystem({ id: 'mine', name: 'Mine', enzyme: 'BsaI', overhangs: [{ seq: 'ACCT', name: 'A' }] })
    deleteUserSystem(GREENGATE_SYSTEM.id)
    const all = getAllSystems()
    expect(all.map((s) => s.id)).toEqual([GREENGATE_SYSTEM.id, GOLDEN_GATE_SYSTEM.id, 'mine'])
    expect(all[0].enzyme).toBe('BsaI')
    expect(isEditedBuiltIn(GREENGATE_SYSTEM.id)).toBe(false)
  })
})

describe('the shipped Golden Gate system (common syntax, Patron et al. 2015, Fig. 3)', () => {
  it('holds the twelve fusion sites in the order of the paper, cut with BsaI, unnamed: the paper prints the bases', () => {
    expect(GOLDEN_GATE_SYSTEM.overhangs.map((o) => o.seq)).toEqual(['GGAG', 'TGAC', 'TCCC', 'TACT', 'CCAT', 'AATG', 'AGCC', 'AGGT', 'TTCG', 'GCTT', 'GGTA', 'CGCT'])
    expect(GOLDEN_GATE_SYSTEM.overhangs.every((o) => o.name === '')).toBe(true)
    expect(resolveEnzyme(GOLDEN_GATE_SYSTEM.enzyme)).toBeDefined()
    // every site is a 4-nt overhang BsaI can leave, no two the same
    expect(new Set(GOLDEN_GATE_SYSTEM.overhangs.map((o) => o.seq)).size).toBe(12)
  })

  it('hides the lacZ-alpha slot of an empty MoClo vector, whichever spelling of the gene it carries', () => {
    expect(placeholdersOf(GOLDEN_GATE_SYSTEM).map((m) => m.name)).toEqual(['lacZ alpha'])
    expect(LACZ_ALPHA_MARKER.protein).toHaveLength(78)
    const pick = (p: string, which: 'first' | 'last') => [...p].map((aa) => synonymousCodons(aa)[which === 'first' ? 0 : synonymousCodons(aa).length - 1]).join('')
    for (const which of ['first', 'last'] as const) {
      const slot = filler(60, 7) + pick(LACZ_ALPHA_MARKER.protein, which) + filler(60, 8)
      expect(counterSelectionIn(slot, placeholdersOf(GOLDEN_GATE_SYSTEM))).toEqual(['lacZ alpha'])
      expect(counterSelectionIn(revComp(slot), placeholdersOf(GOLDEN_GATE_SYSTEM))).toEqual(['lacZ alpha'])
    }
    // the lab kit's shorter lacZ-alpha (89 aa) shares the C-terminal windows
    const lab = 'MTMITDSLAVVLQRRDWENPGVTQLNRLAAHPPFASWRNSEEARTDRPSQQLRSLNGEWR'
    expect(counterSelectionIn(pick(lab, 'first'), placeholdersOf(GOLDEN_GATE_SYSTEM))).toEqual(['lacZ alpha'])
  })
})

describe('the enzyme of a system keeps the name the user gave it', () => {
  it('PaqCI stays PaqCI with the cut of AarI; a canonical name keeps its own spelling', () => {
    const paqci = resolveEnzyme('PaqCI')!
    const aari = resolveEnzyme('AarI')!
    expect(paqci.name).toBe('PaqCI')
    expect(aari.name).toBe('AarI')
    expect(resolveEnzyme('aari')!.name).toBe('AarI')
    expect(paqci.site).toBe(aari.site)
    expect([paqci.topSnipOffset, paqci.bottomSnipOffset]).toEqual([aari.topSnipOffset, aari.bottomSnipOffset])
    expect(resolveEnzyme('Eco31I')!.name).toBe('Eco31I')
    expect(resolveEnzyme('NoSuchEnzyme')).toBeUndefined()
  })
})

describe('the overhangs a folder carries, read under the enzyme a system is being given', () => {
  it('lists the ends of the site-free fragments under the enzyme asked for, commonest first, and keeps one layout per enzyme', () => {
    const recs = [
      recordOf('p1', entry('p1', OH.A, filler(120, 31), OH.B, 31).sequence),
      recordOf('p2', entry('p2', OH.B, filler(120, 32), OH.C, 32).sequence),
      recordOf('p3', entry('p3', OH.B, filler(120, 33), OH.D, 33).sequence),
    ]
    const bsaI = overhangsInFolder(recs, BSAI)
    expect(bsaI[0]).toBe(OH.B) // two plasmids carry B at one end
    expect(new Set(bsaI)).toEqual(new Set([OH.A, OH.B, OH.C, OH.D]))
    // an enzyme that cuts none of them finds nothing; asking again under BsaI gives the same answer (the second layout is kept, the first not replaced)
    expect(overhangsInFolder(recs, SAPI)).toEqual([])
    expect(overhangsInFolder(recs, BSAI)).toEqual(bsaI)
  })
})
