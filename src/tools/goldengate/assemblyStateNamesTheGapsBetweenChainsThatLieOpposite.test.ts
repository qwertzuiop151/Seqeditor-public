// Golden Gate assembly state: what is missing between the chosen parts does not depend on which way round a plasmid happens to be stored. Whole-app review stage 2, gg-03.
// The chains of the chosen parts are read in the direction their first plasmid is stored in, so a plasmid stored as the reverse complement of its twin made a chain that lay
// OPPOSITE to the other one, and only a right end against a left end was ever paired: no "Missing B to C" was named, four lists of "After" and "Before" stood in its place.
// The expected gaps are what the PARTS need (A-B, C-D chosen, B-C and D-A in the folder), whatever the storage.
import { describe, expect, it } from 'vitest'
import type { SearchRecord } from '../../search/librarySearch'
import { revComp } from '../../util/dna'
import type { SourcePart } from './assemble'
import { assemblyState } from './assemblyState'
import { indexFragments, partOf, siteFree } from './fragmentIndex'
import { GREENGATE_SYSTEM, overhangLabel } from './overhangSystems'
import { BSAI, OH, dest, entry, filler } from './syntheticParts'

const lab = (o: string) => overhangLabel(GREENGATE_SYSTEM, o)
const record = (p: SourcePart): SearchRecord => ({ folderIdx: 0, folderName: 'kit', rel: `${p.name}.gb`, displayName: `${p.name}.gb`, comments: [], circular: true, length: p.sequence.length, sequence: p.sequence, features: [], name: p.name })
const reversed = (p: SourcePart): SourcePart => ({ ...p, sequence: revComp(p.sequence) })
const mod = (name: string, from: string, to: string, seed: number) => entry(name, from, filler(100, seed), to, seed)

/** The window's own call: the chosen parts against the site-free fragments of the whole folder. */
function stateFor(chosen: SourcePart[], folder: SourcePart[]) {
  const records = folder.map(record)
  const index = siteFree(indexFragments(records, BSAI))
  const names = new Set(chosen.map((p) => p.name))
  return assemblyState(records.filter((r) => names.has(r.rel.replace('.gb', ''))).map(partOf), BSAI, GREENGATE_SYSTEM, index)
}
const gapsOf = (s: ReturnType<typeof stateFor>) => s.gaps.map((g) => `${lab(g.from)}>${lab(g.to)}:${g.candidates.map((c) => c.partName).join('+')}`).sort()
const endsOf = (s: ReturnType<typeof stateFor>) => s.ends.map((e) => `${e.side} ${lab(e.overhang)}`).sort()

describe('two chains of chosen parts that need a part between them', () => {
  const pAB = mod('pAB', OH.A, OH.B, 1)
  const pCD = mod('pCD', OH.C, OH.D, 3)
  const pBC = mod('pBC', OH.B, OH.C, 2)
  const pDA = dest('pDA', OH.A, OH.D, 4).part // cassette A to D (sites), backbone D to A (site free)

  it('name both gaps when both are stored the way they read (control)', () => {
    const s = stateFor([pAB, pCD], [pAB, pCD, pBC, pDA])
    expect(s.chains).toHaveLength(2)
    expect(gapsOf(s)).toEqual(['B>C:pBC', 'D>A:pDA'])
    expect(endsOf(s)).toEqual([])
  })

  it('name the same two gaps when one plasmid is stored as its reverse complement, and list no open end beside them', () => {
    const s = stateFor([pAB, reversed(pCD)], [pAB, reversed(pCD), pBC, pDA])
    expect(s.chains).toHaveLength(2)
    expect(gapsOf(s)).toEqual(['B>C:pBC', 'D>A:pDA'])
    expect(endsOf(s)).toEqual([])
  })

  it('and when the other one is stored reversed, or the folder parts are', () => {
    expect(gapsOf(stateFor([reversed(pAB), pCD], [reversed(pAB), pCD, pBC, pDA]))).toEqual(['B>C:pBC', 'D>A:pDA'])
    expect(gapsOf(stateFor([pAB, reversed(pCD)], [pAB, reversed(pCD), reversed(pBC), reversed(pDA)]))).toEqual(['B>C:pBC', 'D>A:pDA'])
    expect(gapsOf(stateFor([reversed(pAB), reversed(pCD)], [reversed(pAB), reversed(pCD), pBC, pDA]))).toEqual(['B>C:pBC', 'D>A:pDA'])
  })

  it('name only the gap that the folder can fill, and keep the open ends of the other as before', () => {
    const forward = stateFor([pAB, pCD], [pAB, pCD, pDA])
    const flipped = stateFor([pAB, reversed(pCD)], [pAB, reversed(pCD), pDA])
    expect(gapsOf(forward)).toEqual(['D>A:pDA'])
    expect(gapsOf(flipped)).toEqual(['D>A:pDA'])
    expect(endsOf(flipped)).toEqual(endsOf(forward))
  })

  it('name the one gap the folder has a part for when the other has none', () => {
    expect(gapsOf(stateFor([pAB, reversed(pCD)], [pAB, reversed(pCD), pBC]))).toEqual(['B>C:pBC'])
  })

  // found by the mutation test of the core: a gap that registered the end it covers on the wrong side changed no test, because the part that fills the gap is not listed as a continuation anyway
  it('leave out the open ends that a gap covers, however the plasmids are stored: a part that could follow B as well is not listed beside the gap', () => {
    const pBF = mod('pBF', OH.B, OH.F, 9)
    for (const [revAB, revCD] of [[false, false], [true, false], [false, true], [true, true]]) {
      const chosen = [revAB ? reversed(pAB) : pAB, revCD ? reversed(pCD) : pCD]
      const s = stateFor(chosen, [...chosen, pBC, pBF])
      expect(gapsOf(s), `reversed: ${revAB} ${revCD}`).toEqual(['B>C:pBC'])
      expect(endsOf(s), `reversed: ${revAB} ${revCD}`).toEqual([])
    }
  })
})

describe('a chain is closed on itself only where it is the only chain', () => {
  const pAB = mod('pAB', OH.A, OH.B, 1)
  const pCD = mod('pCD', OH.C, OH.D, 3)
  const closer = dest('pBA', OH.A, OH.B, 7).part // cassette A to B (sites), backbone B to A (site free): what closes pAB on itself

  it('is named for a single chain (control)', () => {
    expect(gapsOf(stateFor([pAB], [pAB, closer]))).toEqual(['B>A:pBA'])
  })

  it('is named for none of several chains: a gap lies between two chains (found by the mutation test of the core)', () => {
    expect(gapsOf(stateFor([pAB, pCD], [pAB, pCD, closer]))).toEqual([])
  })
})

describe('a gap between overhangs that the system does not name', () => {
  // none of the four is an overhang of the system or the reverse complement of one: the gap is read as the chains give it, since nothing says that the other strand's reading is the system's own
  // (found by the mutation test of the core: a tie between the two readings went to the other strand)
  const [P, Q, R, S] = ['TTGA', 'CAAC', 'AGTC', 'GCCA']
  const pPQ = mod('pPQ', P, Q, 11)
  const pRS = mod('pRS', R, S, 13)
  const pQR = mod('pQR', Q, R, 12)

  it('is named as the two chains read, from the end of the first to the beginning of the second', () => {
    expect(gapsOf(stateFor([pPQ, pRS], [pPQ, pRS, pQR]))).toEqual([`${Q}>${R}:pQR`])
  })
})

describe('three chains', () => {
  const pAB = mod('pAB', OH.A, OH.B, 1)
  const pCD = mod('pCD', OH.C, OH.D, 3)
  const pEF = mod('pEF', OH.E, OH.F, 5)
  const links = [mod('pBC', OH.B, OH.C, 2), mod('pDE', OH.D, OH.E, 4), dest('pFA', OH.A, OH.F, 6).part]

  it('are joined by the same three gaps whichever of them are stored reversed', () => {
    for (const [revCD, revEF] of [[false, false], [true, false], [false, true], [true, true]]) {
      const chosen = [pAB, revCD ? reversed(pCD) : pCD, revEF ? reversed(pEF) : pEF]
      const s = stateFor(chosen, [...chosen, ...links])
      expect(s.chains, `reversed: ${revCD} ${revEF}`).toHaveLength(3)
      expect(gapsOf(s), `reversed: ${revCD} ${revEF}`).toEqual(['B>C:pBC', 'D>E:pDE', 'F>A:pFA'])
      expect(endsOf(s), `reversed: ${revCD} ${revEF}`).toEqual([])
    }
  })
})
