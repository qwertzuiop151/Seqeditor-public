// Hand-built entry and destination plasmids for the assembly tests (known inputs, known products).
// Entry plasmid:  backbone + site(fwd) + pad + OH_left + insert + OH_right + pad + site(rev) + backbone
// Destination:    backbone + OH_left + pad + site(rev) + cassette + site(fwd) + pad + OH_right + backbone
// (sites point INTO an entry plasmid's insert and OUT of a destination's cassette, as in the real kits).
import { getKnownEnzyme } from '../../enzymes/enzymeData'
import { revComp } from '../../util/dna'
import type { SourceFeature, SourcePart } from './assemble'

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

