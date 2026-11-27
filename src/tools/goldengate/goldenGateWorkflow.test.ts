// The window's logic without the window: the folder as fragments, the search field, the missing
// links offered from the folder, and the systems' naming.
import { describe, expect, it } from 'vitest'
import type { SearchRecord } from '../../search/librarySearch'
import { assemblyState } from './assemblyState'
import { fitsBeside, fragmentMatcher, fragmentsThatFit, fragmentsBetween, indexFragments, partOf, recordId, recordName, siteFree, withoutEmptyVectors, type IndexedFragment } from './fragmentIndex'
import { COUNTER_SELECTION_MARKERS } from './counterSelection'
import { synonymousCodons } from '../codon/geneticCode'
import { GREENGATE_SYSTEM, cleanOverhang, normalizeSystem, overhangLabel } from './overhangSystems'
import { BSAI, OH, dest, entry, filler } from './syntheticParts'
import { productFileName, type SourceFeature, type SourcePart } from './assemble'

const gfp: SourceFeature = { name: 'GFP', type: 'CDS', start: 300 + 6 + 1 + 4 + 20, end: 300 + 6 + 1 + 4 + 60, strand: 1, qualifiers: { product: ['green fluorescent protein'] } }

function record(part: SourcePart, i: number): SearchRecord {
  return {
    folderIdx: 0,
    folderName: 'kit',
    rel: `${part.name}.gb`,
    displayName: `${part.name}.gb`,
    comments: [],
    circular: part.circular,
    length: part.sequence.length,
    sequence: part.sequence,
    features: part.features.map((f) => ({ ...f })),
    name: String(i),
  }
}

// a small kit: promoter A>B, N-tag B>C (carries a GFP), terminator C>D, destination A..D
const kit = [
  entry('pProm', OH.A, filler(120, 1), OH.B, 1),
  entry('pTag', OH.B, filler(120, 2), OH.C, 2, BSAI, [gfp]),
  entry('pTerm', OH.C, filler(120, 3), OH.D, 3),
  dest('pDest', OH.A, OH.D, 4).part,
]
const records = kit.map(record)
const fragments = indexFragments(records, BSAI)

describe('the folder as fragments', () => {
  it('cuts every plasmid into its fragments and names the plasmid without its extension', () => {
    expect(recordName(records[0])).toBe('pProm')
    expect(fragments.filter((f) => f.partName === 'pProm').map((f) => f.siteCount).sort()).toEqual([0, 2])
    const tag = fragments.find((f) => f.partName === 'pTag' && f.siteCount === 0)!
    expect(tag.left).toBe(OH.B)
    expect(tag.right).toBe(OH.C)
    expect(tag.contains).toEqual(['GFP'])
  })
})

describe('what a fragment contains', () => {
  it('shows no primers, oligos or overhang marks, keeps the real annotations, and still searches the primers', () => {
    const overhangMark: SourceFeature = { name: 'B', type: 'misc_feature', start: 300 + 6 + 1, end: 300 + 6 + 1 + 3, strand: 1, qualifiers: { note: ['B; overhang from Green Gate'] } }
    const primer: SourceFeature = { name: 'oFwdGFP', type: 'primer_bind', start: 300 + 6 + 1 + 4 + 10, end: 300 + 6 + 1 + 4 + 29, strand: 1, qualifiers: {} }
    const pcrPrimer: SourceFeature = { name: 'oRevGFP', type: 'PCR_primer', start: 300 + 6 + 1 + 4 + 40, end: 300 + 6 + 1 + 4 + 59, strand: -1, qualifiers: {} }
    const interiorMark: SourceFeature = { name: 'G', type: 'misc_feature', start: 300 + 6 + 1 + 4 + 80, end: 300 + 6 + 1 + 4 + 83, strand: 1, qualifiers: {} }
    const startCodon: SourceFeature = { name: 'ATG', type: 'misc_feature', start: 300 + 6 + 1 + 4 + 90, end: 300 + 6 + 1 + 4 + 92, strand: 1, qualifiers: {} }
    const part = entry('pMarked', OH.B, filler(120, 21), OH.C, 21, BSAI, [overhangMark, interiorMark, primer, pcrPrimer, gfp, startCodon])
    const frag = siteFree(indexFragments([record(part, 0)], BSAI))[0]
    // a mark of another overhang inside the fragment is no content either; a three-letter name is
    expect(frag.contains).toEqual(['GFP', 'ATG'])
    // searched, not shown: the file says oFwdGFP, so the search finds it; an overhang mark is not searched
    expect(fragmentMatcher('oFwdGFP', GREENGATE_SYSTEM)(frag)).toBe(true)
    expect(frag.haystack).not.toContain('overhang from green gate')
  })
})

describe('what the list shows', () => {
  it('lists only fragments without a recognition site: no entry backbone, no destination cassette', () => {
    const listed = siteFree(fragments).map((f) => `${f.partName}:${f.left}>${f.right}`).sort()
    // one module per entry plasmid and the destination's backbone; the pieces that carry the sites are gone
    expect(listed).toEqual([`pProm:${OH.A}>${OH.B}`, `pTag:${OH.B}>${OH.C}`, `pTerm:${OH.C}>${OH.D}`, `pDest:${OH.D}>${OH.A}`].sort())
    expect(fragments.length).toBeGreaterThan(listed.length)
  })
})

describe('empty vectors', () => {
  it('a slot that holds ccdB is flagged and left out of the list; a module of the same overhangs is not', () => {
    const ccdb = [...COUNTER_SELECTION_MARKERS.find((m) => m.name === 'ccdB')!.protein].map((aa) => synonymousCodons(aa)[0]).join('')
    const empty = entry('pEmpty', OH.B, ccdb, OH.C, 90)
    const all = siteFree(indexFragments([...kit, empty].map(record), BSAI))
    expect(all.filter((f) => f.marker).map((f) => `${f.partName}:${f.marker}`)).toEqual(['pEmpty:ccdB'])
    const listed = withoutEmptyVectors(all).map((f) => f.partName)
    expect(listed).toContain('pTag')
    expect(listed).not.toContain('pEmpty')
  })
})

describe('the search field', () => {
  const find = (q: string) => fragments.filter(fragmentMatcher(q, GREENGATE_SYSTEM)).map((f) => `${f.partName}:${f.siteCount}`)

  it('finds a module by what an annotation inside it says, qualifiers included', () => {
    expect(find('gfp')).toEqual(['pTag:0'])
    expect(find('green fluorescent')).toEqual(['pTag:0'])
  })

  it('finds by overhang bases, either end', () => {
    expect(find('AACA').every((x) => x.startsWith('pProm') || x.startsWith('pTag'))).toBe(true)
    expect(find('AACA').length).toBeGreaterThanOrEqual(2)
  })

  it('finds by an overhang pair of the system, and by the reversed fragment of it', () => {
    expect(find('A-B')).toContain('pProm:0')
    expect(find('B>C')).toContain('pTag:0')
    expect(find('A-B')).not.toContain('pTag:0')
  })

  it('ANDs several words', () => {
    expect(find('ptag gfp')).toEqual(['pTag:0'])
    expect(find('pprom gfp')).toEqual([])
  })
})

describe('the search field: "+" between features', () => {
  const frag = (name: string, annotations: string[], left = OH.A, right = OH.B): IndexedFragment => ({
    partId: name,
    partName: name,
    left,
    right,
    length: 100,
    siteCount: 0,
    contains: [],
    haystack: [name, ...annotations].join('\n').toLowerCase(),
    annotations: annotations.map((a) => a.toLowerCase()),
  })
  const both = frag('pBoth', ['GFP\nCDS', 'NOS terminator\nterminator'])
  const gfpOnly = frag('pGfp', ['GFP\nCDS', 'T7 promoter\npromoter'])
  const one = frag('pOne', ['GFP NOS fusion\nCDS'])
  const split = frag('pSplit', ['NOS\nmisc_feature', 'terminator\nterminator', 'GFP\nCDS'])
  const find = (q: string) => [both, gfpOnly, one, split].filter(fragmentMatcher(q, GREENGATE_SYSTEM)).map((f) => f.partName)

  it('needs an annotation for every term, not only the words somewhere in the fragment', () => {
    expect(find('GFP + NOS terminator')).toEqual(['pBoth'])
    // without the "+" the words may be spread over the fragment, as before
    expect(find('GFP NOS terminator').sort()).toEqual(['pBoth', 'pSplit'])
  })
  it('the words of one term belong to one annotation, the same annotation may meet two terms', () => {
    expect(find('NOS terminator + GFP')).toEqual(['pBoth'])
    expect(find('GFP + NOS').sort()).toEqual(['pBoth', 'pOne', 'pSplit'])
  })
  it('a trailing or leading "+" while typing is a plain query', () => {
    expect(find('GFP +').sort()).toEqual(['pBoth', 'pGfp', 'pOne', 'pSplit'])
    expect(find('+ NOS').sort()).toEqual(['pBoth', 'pOne', 'pSplit'])
  })
  it('an overhang or an overhang pair is still a term', () => {
    expect(find('GFP + A-B').sort()).toEqual(['pBoth', 'pGfp', 'pOne', 'pSplit'])
    expect(find('GFP + B-C')).toEqual([])
  })
  it('the plasmid name is one of the places a term is found', () => {
    expect(find('pgfp + promoter')).toEqual(['pGfp'])
  })
})

describe('what is missing', () => {
  const selected = (names: string[]) => names.map((n) => partOf(records.find((r) => recordName(r) === n)!))

  it('offers the folder fragments that fill the one missing link', () => {
    const s = assemblyState(selected(['pProm', 'pTerm', 'pDest']), BSAI, GREENGATE_SYSTEM, fragments)
    expect(s.ring).toBeNull()
    expect(s.gaps).toHaveLength(1)
    expect(s.gaps[0].from).toBe(OH.B)
    expect(s.gaps[0].to).toBe(OH.C)
    expect(s.gaps[0].candidates.map((c) => c.partName)).toEqual(['pTag'])
  })

  it('closes the ring once the link is added, and starts it at the first named overhang', () => {
    const s = assemblyState(selected(['pProm', 'pTag', 'pTerm', 'pDest']), BSAI, GREENGATE_SYSTEM, fragments)
    expect(s.ring).not.toBeNull()
    expect(s.ring!.sites).toBe(0)
    expect(s.gaps).toHaveLength(0)
    expect(s.ring!.placements[0].left).toBe(OH.A)
  })

  it('states a plasmid without a site instead of dropping it', () => {
    const bare: SourcePart = { id: 'bare', name: 'bare', sequence: filler(500, 9), circular: true, features: [] }
    const s = assemblyState([...selected(['pProm']), bare], BSAI, GREENGATE_SYSTEM, fragments)
    expect(s.notes.map((n) => n.text)).toEqual(['no BsaI site'])
    expect(s.ring).toBeNull()
  })

  it('a lone entry plasmid is not told to close itself with the backbone of another entry plasmid', () => {
    // the first window offered "Missing: B to A" with the backbones (two sites each) of the other entry plasmids
    const s = assemblyState(selected(['pProm']), BSAI, GREENGATE_SYSTEM, fragments)
    expect(s.ring).toBeNull()
    expect(s.gaps).toEqual([])
    const offered = s.ends.flatMap((e) => e.candidates)
    expect(offered.length).toBeGreaterThan(0)
    expect(offered.every((c) => c.siteCount === 0)).toBe(true)
    // what follows B is the next module; what precedes A is the destination backbone, never an entry backbone
    expect(s.ends.find((e) => e.side === 'after')!.candidates.map((c) => c.partName)).toEqual(['pTag'])
    expect(s.ends.find((e) => e.side === 'before')!.candidates.map((c) => c.partName)).toEqual(['pDest'])
  })

  it('a complete chain is closed by the backbone, and only by a fragment without sites', () => {
    const s = assemblyState(selected(['pProm', 'pTag', 'pTerm']), BSAI, GREENGATE_SYSTEM, fragments)
    expect(s.ring).toBeNull()
    expect(s.gaps).toHaveLength(1)
    expect(s.gaps[0].from).toBe(OH.D)
    expect(s.gaps[0].to).toBe(OH.A)
    expect(s.gaps[0].candidates.map((c) => c.partName)).toEqual(['pDest'])
  })

  it('a ring that still carries the enzyme site is reported as such, so the window can refuse it as a product', () => {
    // an intermediate-vector layout: the vector keeps its two sites in the ring (one-way reactions leave none)
    const vector = entry('pVec', OH.A, filler(120, 5), OH.H, 5)
    const kitM = [...kit, vector, entry('pHA', OH.A, filler(90, 6), OH.B, 6), entry('pHB', OH.B, filler(90, 7), OH.H, 7)]
    const idx = indexFragments(kitM.map(record), BSAI)
    const parts = ['pVec', 'pHA', 'pHB'].map((n) => partOf(record(kitM.find((p) => p.name === n)!, 0)))
    const s = assemblyState(parts, BSAI, GREENGATE_SYSTEM, idx)
    expect(s.ring).not.toBeNull()
    expect(s.ring!.sites).toBe(2)
  })

  it('does not offer a plasmid that is already selected', () => {
    const list = fragmentsBetween(fragments, OH.B, OH.C, new Set([recordId(records[1])]))
    expect(list).toEqual([])
  })
})

describe('overhang systems', () => {
  it('names an overhang, marks one that is named only in reverse complement, else shows the bases', () => {
    expect(overhangLabel(GREENGATE_SYSTEM, 'ACCT')).toBe('A')
    expect(overhangLabel(GREENGATE_SYSTEM, 'AGGT')).toBe('A (rc)')
    expect(overhangLabel(GREENGATE_SYSTEM, 'CCCC')).toBe('CCCC')
    expect(overhangLabel(undefined, 'ACCT')).toBe('ACCT')
  })

  it('carries the original GreenGate set: seven overhangs A to G plus H', () => {
    expect(GREENGATE_SYSTEM.overhangs.map((o) => `${o.name}${o.seq}`).join(' ')).toBe('AACCT BAACA CGGCT DTCAG ECTGC FACTA GGTAT HTAGG')
    expect(GREENGATE_SYSTEM.enzyme).toBe('BsaI')
  })

  it('keeps only what is usable of a stored system', () => {
    const s = normalizeSystem({ id: 'x', name: ' My system ', enzyme: 'BpiI', overhangs: [{ seq: 'ggag', name: 'a' }, { seq: 'GGAG', name: 'dup' }, { seq: 'xyz', name: 'junk' }, { seq: 'tact', name: ' b ' }] })
    expect(s).toEqual({ id: 'x', name: 'My system', enzyme: 'BpiI', overhangs: [{ seq: 'GGAG', name: 'a' }, { seq: 'TACT', name: 'b' }] })
    expect(normalizeSystem({ id: 'x', name: '', enzyme: 'BsaI', overhangs: [] })).toBeNull()
    expect(cleanOverhang('a c-g u')).toBe('ACGT')
  })
})

describe('the product name', () => {
  it('keeps a usable name, cleans what a file name cannot hold, and falls back to the default when nothing is left', () => {
    expect(productFileName('  My GFP construct  ', 'Assembly of 7 parts')).toBe('My GFP construct')
    expect(productFileName('pDC/130: v2?', 'x')).toBe('pDC_130_ v2_')
    expect(productFileName('..hidden. ', 'x')).toBe('hidden')
    expect(productFileName('', 'Assembly of 7 parts')).toBe('Assembly of 7 parts')
    expect(productFileName('  ...  ', 'Assembly of 7 parts')).toBe('Assembly of 7 parts')
    expect(productFileName('a'.repeat(300), 'x')).toHaveLength(100)
    expect(productFileName('a' + String.fromCharCode(92) + 'b', 'x')).toBe('a_b')
  })

  // What a Windows file name cannot hold (finding ggt-10: the test held four of the nine characters and no control character): < > : " / \ | ? * and the control characters 0 to 31.
  it('replaces every one of the nine characters a file name cannot hold, wherever it stands', () => {
    const forbidden = ['<', '>', ':', '"', '/', String.fromCharCode(92), '|', '?', '*']
    expect(forbidden).toHaveLength(9)
    expect(new Set(forbidden).size).toBe(9)
    for (const c of forbidden) {
      expect(productFileName(`a${c}b`, 'x'), `${c} inside`).toBe('a_b')
      expect(productFileName(`${c}ab`, 'x'), `${c} in front`).toBe('_ab')
      expect(productFileName(`ab${c}`, 'x'), `${c} behind`).toBe('ab_')
      expect(productFileName(`a${c}${c}b`, 'x'), `${c} twice`).toBe('a__b')
    }
  })

  it('replaces every control character, 0 to 31, and leaves the space and the characters above it', () => {
    let replaced = 0
    for (let code = 0; code < 32; code++) {
      expect(productFileName(`a${String.fromCharCode(code)}b`, 'x'), `control character ${code}`).toBe('a_b')
      replaced++
    }
    expect(replaced).toBe(32)
    expect(productFileName('a b', 'x')).toBe('a b') // 32, the first character that stays
    expect(productFileName('a!b', 'x')).toBe('a!b') // 33
    expect(productFileName('aéüb', 'x')).toBe('aéüb')
    expect(productFileName("pGG-1_v2.0 (a) [b] {c} +d ~e #f $g %h &i 'j ,k ;l =m @n ^o `p", 'x')).toBe("pGG-1_v2.0 (a) [b] {c} +d ~e #f $g %h &i 'j ,k ;l =m @n ^o `p")
  })

  it('takes a name made of nothing but forbidden characters as a name (they become underscores), not as an empty one', () => {
    expect(productFileName('???', 'Assembly of 4 parts')).toBe('___')
  })
})

describe('what still fits beside the chosen parts', () => {
  const more = [...kit, entry('pProm2', OH.A, filler(100, 31), OH.B, 31), entry('pBridge', OH.A, filler(100, 32), OH.C, 32)]
  const all = siteFree(indexFragments(more.map(record), BSAI))
  const listedAfterChoosing = (names: string[]) => {
    const parts = names.map((n) => partOf(record(more.find((p) => p.name === n)!, 0)))
    const used = assemblyState(parts, BSAI, GREENGATE_SYSTEM, all).used
    return all.filter((f) => fitsBeside(f, used)).map((f) => f.partName).sort()
  }

  it('hides another module for the same slot and a longer one from the same overhang, keeps the chosen one and the neighbours', () => {
    expect(listedAfterChoosing(['pProm'])).toEqual(['pDest', 'pProm', 'pTag', 'pTerm'])
  })

  it('lists everything while nothing is chosen', () => {
    expect(listedAfterChoosing([])).toEqual(['pBridge', 'pDest', 'pProm', 'pProm2', 'pTag', 'pTerm'])
  })

  it('does not hide a neighbour whose overhang is the reverse complement of a chosen one (GreenGate 2.0 pairs GCAG and CTGC)', () => {
    const frag = (left: string, right: string): IndexedFragment => ({ partId: 'p', partName: 'p', left, right, length: 50, siteCount: 0, contains: [], haystack: '', annotations: [] })
    const used = [{ partId: 'c3', left: 'TTCG', right: 'GCAG' }]
    expect(fitsBeside(frag('CTGC', 'CCAT'), used)).toBe(true) // E1 beside C3
    expect(fitsBeside(frag('CTGC', 'CGAA'), used)).toBe(false) // the same slot read the other way round
  })
})

describe('a single chain keeps its continuations beside the closing gap', () => {
  // chain A to D with a vector that closes it exactly (D to A) AND a module that continues it (D to E)
  const withRes = [...kit, entry('pRes', OH.D, filler(100, 41), OH.E, 41)]
  const idx = siteFree(indexFragments(withRes.map(record), BSAI))
  const chain = ['pProm', 'pTag', 'pTerm'].map((n) => partOf(record(withRes.find((p) => p.name === n)!, 0)))
  it('offers both the closing backbone and the next module, each once', () => {
    const s = assemblyState(chain, BSAI, GREENGATE_SYSTEM, idx)
    expect(s.ring).toBeNull()
    expect(s.gaps.map((g) => g.candidates.map((c) => c.partName))).toEqual([['pDest']])
    expect(s.ends).toHaveLength(1)
    expect(s.ends[0].side).toBe('after')
    expect(s.ends[0].candidates.map((c) => c.partName)).toEqual(['pRes'])
  })
})

describe('an empty vector is a container, not a competing part', () => {
  it('its slot occupies nothing and its row stays listed, while a module for the same slot is still hidden', () => {
    const ccdb = [...COUNTER_SELECTION_MARKERS.find((m) => m.name === 'ccdB')!.protein].map((aa) => synonymousCodons(aa)[0]).join('')
    const vec = entry('pVec', OH.A, ccdb, OH.H, 71)                      // slot A to H holding ccdB
    const mod = entry('pMod', OH.A, filler(90, 72), OH.B, 72)            // a module A to B
    const mod2 = entry('pMod2', OH.A, filler(90, 73), OH.B, 73)          // another module for the same slot
    const all = siteFree(indexFragments([vec, mod, mod2].map(record), BSAI))
    const containers = new Set(all.filter((f) => f.marker).map((f) => f.partId))
    // the vector is chosen: its slot is no occupied slot, the modules stay listed
    const chosenVector = [{ partId: recordId(record(vec, 0)), left: OH.A, right: OH.H }]
    expect(fragmentsThatFit(all, chosenVector, containers).map((f) => f.partName).sort()).toEqual(['pMod', 'pMod2', 'pVec'])
    // a module is chosen: its slot is taken (pMod2 hidden), the vector's slot row is still listed
    const chosenMod = [{ partId: recordId(record(mod, 0)), left: OH.A, right: OH.B }]
    expect(fragmentsThatFit(all, chosenMod, containers).map((f) => f.partName).sort()).toEqual(['pMod', 'pVec'])
  })
})
