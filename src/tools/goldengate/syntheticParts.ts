// Hand-built entry and destination plasmids for the assembly tests (known inputs, known products).
// Entry plasmid:  backbone + site(fwd) + pad + OH_left + insert + OH_right + pad + site(rev) + backbone
// Destination:    backbone + OH_left + pad + site(rev) + cassette + site(fwd) + pad + OH_right + backbone
// (sites point INTO an entry plasmid's insert and OUT of a destination's cassette, as in the real kits).
// Also here, for the tests of the fragment index and the window: the record a library scan holds for a plasmid (searchRecord, recordOfPart), an indexed fragment with neutral values (fragmentOf)
// and the DNA of a protein back-translated with one synonymous codon per residue (backTranslate).
import { getKnownEnzyme } from '../../enzymes/enzymeData'
import type { SearchRecord } from '../../search/librarySearch'
import { revComp } from '../../util/dna'
import { synonymousCodons } from '../codon/geneticCode'
import type { Fragment, PartDigest, SourceFeature, SourcePart } from './assemble'
import type { IndexedFragment } from './fragmentIndex'

export const OH = { A: 'ACCT', B: 'AACA', C: 'GGCT', D: 'TCAG', E: 'CTGC', F: 'ACTA', G: 'GTAT', H: 'TAGG' }

export const BSAI = getKnownEnzyme('BsaI')!
export const SAPI = getKnownEnzyme('SapI')!

// Deterministic filler that contains no recognition site of the enzyme.
export function filler(len: number, seed: number, enzyme = BSAI): string {
  let x = seed * 2654435761 + 12345
  let s = ''
  for (let i = 0; i < len; i++) {
    x = (x * 1103515245 + 12345) & 0x7fffffff
    s += 'ACGT'[(x >> 16) & 3]
  }
  const site = enzyme.site.toUpperCase()
  for (const bad of [site, revComp(site)]) while (s.includes(bad)) s = s.replace(bad, 'A'.repeat(bad.length))
  return s
}

const padOf = (e: typeof BSAI) => 'N'.repeat(e.topSnipOffset - e.site.length).replace(/N/g, 'T')

export function entry(name: string, ohL: string, insert: string, ohR: string, seed: number, e = BSAI, features: SourceFeature[] = []): SourcePart {
  const site = e.site.toUpperCase()
  const bbL = filler(300, seed, e)
  const bbR = filler(300, seed + 1000, e)
  const sequence = bbL + site + padOf(e) + ohL + insert + ohR + padOf(e) + revComp(site) + bbR
  return { id: name, name, sequence, circular: true, features }
}

export function dest(name: string, ohL: string, ohR: string, seed: number, e = BSAI): { part: SourcePart; backboneRight: string; backboneLeft: string } {
  const site = e.site.toUpperCase()
  const bbL = filler(250, seed, e)
  const bbR = filler(250, seed + 1000, e)
  const cassette = filler(120, seed + 2000, e)
  const sequence = bbL + ohL + padOf(e) + revComp(site) + cassette + site + padOf(e) + ohR + bbR
  return { part: { id: name, name, sequence, circular: true, features: [] }, backboneRight: bbR, backboneLeft: bbL }
}

/** A fragment written out by hand (the overhangs and bases are the test's own, no plasmid is cut); `siteCount` is what the fragment is said to hold. */
export const handFragment = (partId: string, left: string, right: string, fwd: string, rev: string, siteCount = 0): Fragment => ({
  index: 0,
  left,
  right,
  topStart: 0,
  topLen: fwd.length,
  botStart: 0,
  botLen: rev.length,
  siteCount,
  partId,
  fwd,
  rev,
  length: fwd.length,
})

/** The digest of a plasmid that is only its fragments (see `handFragment`). */
export const handDigest = (id: string, fragments: Fragment[]): PartDigest => ({
  part: { id, name: id, sequence: '', circular: true, features: [] },
  layout: { n: 0, sites: 0, blunt: false, spans: [] },
  fragments,
})

/** The BsaI recognition sites in a circular sequence, counted from the bases (GGTCTC and its reverse complement, round the circle) and not by the code under test. */
export function bsaiSitesInCircle(sequence: string): number {
  const site = BSAI.site.toUpperCase()
  const round = sequence.toUpperCase() + sequence.toUpperCase().slice(0, site.length - 1)
  return [site, revComp(site)].reduce((sum, s) => sum + round.split(s).length - 1, 0)
}

/**
 * The record a library scan holds for a plasmid file `rel` with these bases, as the fragment index and the window read it: folder "kit", circular, no annotations and no name; `over` states what a
 * test says differently (its topology, annotations, name).
 */
export function searchRecord(rel: string, sequence: string, over: Partial<SearchRecord> = {}): SearchRecord {
  return { folderIdx: 0, folderName: 'kit', rel, displayName: rel, comments: [], circular: true, length: sequence.length, sequence, features: [], ...over }
}

/**
 * The DNA of a protein, one synonymous codon of the standard code for each residue: the first of the codons (the default), the last, or the k-th (counted round the list of the residue): two
 * different spellings of one protein.
 */
export function backTranslate(protein: string, pick: 'first' | 'last' | number = 'first'): string {
  return [...protein]
    .map((aa) => {
      const codons = synonymousCodons(aa)
      return codons[pick === 'first' ? 0 : pick === 'last' ? codons.length - 1 : pick % codons.length]
    })
    .join('')
}

/** An indexed fragment with neutral values (plasmid "p", the overhangs A and B, 50 bp, no site, no annotation); `over` states the fields a test is about. */
export function fragmentOf(over: Partial<IndexedFragment> = {}): IndexedFragment {
  return { partId: 'p', partName: 'p', left: OH.A, right: OH.B, length: 50, siteCount: 0, contains: [], haystack: '', annotations: [], ...over }
}

/** The record of a part: the file `<name>.gb` with its topology, its bases, a copy of its annotations and its name; `over` states what a test says differently. */
export function recordOfPart(part: SourcePart, over: Partial<SearchRecord> = {}): SearchRecord {
  return searchRecord(`${part.name}.gb`, part.sequence, { circular: part.circular, features: part.features.map((f) => ({ ...f })), name: part.name, ...over })
}
