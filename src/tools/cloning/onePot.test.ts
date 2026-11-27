// One pot: several Type IIS enzymes in one tube, and the complete check of which sticky ends can pair. The case that started it is the
// pDC143 acceptor: BsaI leaves 4-nt overhangs (AAAC, CAAA) and LguI 3-nt overhangs (AGT, GTT); GTT pairs with 3 of the 4 nt of AAAC and
// GTTT with AAC, and a check that only compared equal lengths said nothing about it.
import { describe, expect, it } from 'vitest'
import { revComp } from '../../util/dna'
import { getKnownEnzyme } from '../../enzymes/enzymeData'
import { hamming } from './cloningMath'
import { describePair, pairKind, windowsClash } from './overhangPairing'
import { digestLinear, endPairings, mainPieces, type Piece } from './typeIISSim'
import { defaultCandidates, enzymeAssignments } from './enzymeRanking'
import { planTypeIIS } from './typeIISPlan'
import { getAllEnzymeDefs } from '../../enzymes/enzymeData'
import { enzymeGeometry } from './enzymeGeometry'
import { isFailure, type CloningPart } from './cloningTypes'
import { ALL_SITES, randomDna } from './cloningTestSequences'

describe('which sticky ends pair', () => {
  it('knows full pairs, one mismatch, and a shorter end on a part of a longer one', () => {
    expect(pairKind('AAAC', 'GTTT')).toBe('full')
    expect(pairKind('AAGC', 'GCTA')).toBe('one mismatch') // reverse complement GCTT, one position off
    expect(pairKind('AAAA', 'AAAA')).toBeNull()
    // a 3-nt end with one mismatch holds 2 bp at most: AGT would otherwise pair with a copy of itself across its middle base
    expect(pairKind('AGT', 'AGT')).toBeNull()
    expect(pairKind('AGT', 'AGA')).toBeNull()
    // pDC143: GTT (LguI) with AAAC (BsaI), and AAC with GTTT, in either order of the two
    expect(pairKind('GTT', 'AAAC')).toBe('shifted')
    expect(pairKind('AAAC', 'GTT')).toBe('shifted')
    expect(pairKind('AAC', 'GTTT')).toBe('shifted')
    expect(pairKind('GTT', 'AAC')).toBe('full')
    // two nucleotides are not an overhang that holds, and a 3-nt end whose complement is not inside the 4-nt end does not pair
    expect(pairKind('AC', 'GTT')).toBeNull()
    expect(pairKind('GTT', 'TGCA')).toBeNull()
  })

  it('words a pairing that is not the designed one', () => {
    expect(describePair('shifted', 'GTT', 'AAAC')).toBe('3 of 4 nt')
    expect(describePair('one mismatch', 'AAGC', 'GCTA')).toBe('one mismatch')
  })

  it('judges two windows of equal length exactly as before (distinct, and not each other\'s complement, at the distance)', () => {
    const bases = 'ACGT'
    let x = 12345
    const next = () => (x = (Math.imul(x, 1103515245) + 12345) & 0x7fffffff)
    const word = () => Array.from({ length: 4 }, () => bases[(next() >> 8) % 4]).join('')
    for (let i = 0; i < 3000; i++) {
      const a = word()
      const b = word()
      const old = !(hamming(a, b) >= 2 && hamming(a, revComp(b)) >= 2)
      expect(windowsClash(a, b, 2)).toBe(old)
    }
  })

  it('judges windows of different lengths: no end of the shorter may pair on the longer, either way round', () => {
    expect(windowsClash('GTT', 'AAAC', 2)).toBe(true) // AAC sits in AAAC
    expect(windowsClash('AAC', 'AAAC', 2)).toBe(true) // the window itself sits in the longer one (the piece turned round)
    expect(windowsClash('AGT', 'CAAA', 2)).toBe(false)
  })
})

describe('the ends of the pDC143 acceptor and its two modules (physical overhangs 5\' to 3\', read from the real 9660 bp map)', () => {
  // a piece is given by its left overhang and the physical overhang of its right end (the top-sense window is the reverse complement)
  const piece = (left: string, physicalRight: string): Piece => ({ top: 'N', sites: 0, left, right: revComp(physicalRight), start: 0 })
  const ends = [
    { id: 'F1', piece: piece('CAAA', 'ACT') },
    { id: 'F2', piece: piece('GTT', 'GTTT') },
    { id: 'A', piece: piece('AAAC', 'TTTG') },
    { id: 'B', piece: piece('AGT', 'AAC') },
  ]

  it('lists the four designed pairs and the two partial ones nobody designed', () => {
    const pairs = endPairings(ends)
    const key = (p: (typeof pairs)[number]) => `${p.a}:${p.aSide}~${p.b}:${p.bSide}`
    expect(pairs.filter((p) => p.kind === 'full').map(key).sort()).toEqual(['F1:left~A:right', 'F1:right~B:left', 'F2:left~B:right', 'F2:right~A:left'])
    expect(pairs.filter((p) => p.kind === 'shifted').map(key).sort()).toEqual(['F2:left~A:left', 'F2:right~B:right'])
    expect(pairs).toHaveLength(6)
  })
})

describe('a tube with two enzymes', () => {
  const bsa = getKnownEnzyme('BsaI')!
  const sap = getKnownEnzyme('SapI')!
  const body = randomDna(200, 9, ALL_SITES)
  // a BsaI tail on the left (4-nt overhang), a SapI tail on the right (3-nt overhang)
  const amplicon = 'ACTGGGTCTCG' + 'ATGC' + body + 'TTC' + 'AGAAGAGC' + 'CGTA'

  it('cuts with the geometry of each enzyme and leaves a piece with a 4-nt and a 3-nt end', () => {
    const d = digestLinear(amplicon, [bsa, sap])
    expect(d.pieces).toHaveLength(3)
    const [main] = mainPieces(d)
    expect(main.left).toBe('ATGC')
    expect(main.right).toBe('TTC')
    expect(main.top).toBe('ATGC' + body + 'TTC'.slice(0, 0))
  })
})

describe('giving the junctions their enzymes', () => {
  it('puts every enzyme to use, then makes parts flanked by one enzyme (a part that enters one slot), then balances', () => {
    const all = enzymeAssignments(4, 2, [undefined, undefined, undefined, undefined])
    expect(all).toHaveLength(16)
    expect(all[0]).toEqual([0, 0, 1, 1])
    // the ones that use one enzyme only come last
    expect(all.slice(-2).every((a) => new Set(a).size === 1)).toBe(true)
  })

  it('keeps the enzyme chosen for a junction', () => {
    const all = enzymeAssignments(4, 2, [undefined, 1, undefined, undefined])
    expect(all).toHaveLength(8)
    expect(all.every((a) => a[1] === 1)).toBe(true)
  })
})

describe('the one-pot planner', () => {
  const part = (name: string, len: number, seed: number): CloningPart => ({ id: name, name, sequence: randomDna(len, seed, ALL_SITES) })
  const parts = (): CloningPart[] => [part('P1', 600, 41), part('P2', 500, 42), part('P3', 700, 43), part('P4', 800, 44)]

  it('joins four parts in one tube with two enzymes, uses both, and no end pairs with any end but its designed partner', () => {
    const plan = planTypeIIS(parts(), { stages: 'one-pot', enzymes: ['BsaI', 'SapI'] })
    if (isFailure(plan)) throw new Error(plan.reason + ' | ' + plan.details.join(' | '))
    expect(plan.verification.circleEqualsTarget).toBe(true)
    expect(plan.verification.problems).toEqual([])
    expect(plan.products).toHaveLength(1)
    expect(plan.products[0].enzyme).toMatch(/BsaI/)
    expect(plan.products[0].enzyme).toMatch(/SapI/)
    const used = new Set(plan.junctions.map((j) => j.enzyme))
    expect(used).toEqual(new Set(['BsaI', 'SapI']))
    for (const j of plan.junctions) expect(j.sequence.length).toBe(enzymeGeometry(j.enzyme!)!.overhangLen)
    // independent of the planner's own verdict: every end of every junction against every end of every other junction
    const phys = plan.junctions.map((j) => [j.sequence, revComp(j.sequence)])
    for (let i = 0; i < phys.length; i++) for (let k = i + 1; k < phys.length; k++) for (const p of phys[i]) for (const q of phys[k]) expect(pairKind(p, q)).toBeNull()
  })

  it('refuses the overhangs that went wrong in pDC143: a 4-nt end AAAC and a 3-nt end GTT in one tube', () => {
    const p = parts()
    // the native bases at junction 0 end in AAAC and at junction 2 in GTT, so a window can read exactly those
    p[0].sequence = p[0].sequence.slice(0, -4) + 'AAAC'
    p[2].sequence = p[2].sequence.slice(0, -3) + 'GTT'
    const clash = planTypeIIS(p, { stages: 'one-pot', enzymes: ['BsaI', 'SapI'], overhangs: { 0: 'AAAC', 2: 'GTT' }, junctionEnzymes: { 0: 'BsaI', 2: 'SapI' } })
    expect(isFailure(clash)).toBe(true)
    if (isFailure(clash)) expect(clash.details.join(' | ')).toMatch(/no set of 3-nt and 4-nt overhangs that cannot pair with one another/)
    // the same junctions with the first overhang left to the planner: a plan exists
    const free = planTypeIIS(p, { stages: 'one-pot', enzymes: ['BsaI', 'SapI'], overhangs: { 2: 'GTT' }, junctionEnzymes: { 0: 'BsaI', 2: 'SapI' } })
    if (isFailure(free)) throw new Error(free.reason + ' | ' + free.details.join(' | '))
    expect(free.verification.problems).toEqual([])
    expect(free.junctions[2].sequence).toBe('GTT')
    expect(free.junctions[0].sequence).not.toBe('AAAC')
  })

  it('keeps a junction pinned to one name of a cut that two chips share (SapI and LguI are one candidate)', () => {
    // The candidates keep ONE of two names with the same cut (here LguI, the spelling of the kit sheet). A pin typed with the other name used to be
    // refused as "not among the chosen enzymes" although a chip of that name was on screen.
    const plan = planTypeIIS(parts(), { stages: 'one-pot', enzymes: ['BsaI', 'SapI', 'LguI'], junctionEnzymes: { 2: 'SapI' } })
    if (isFailure(plan)) throw new Error(plan.reason + ' | ' + plan.details.join(' | '))
    expect(plan.verification.problems).toEqual([])
    expect(plan.junctions[2].enzyme).toBe('LguI')
    expect(plan.junctions[2].sequence).toHaveLength(3)
  })

  it('asks for a second enzyme, and for enzymes that have no site in the finished construct', () => {
    const one = planTypeIIS(parts(), { stages: 'one-pot', enzymes: ['BsaI'] })
    expect(isFailure(one) && one.reason).toMatch(/at least two/)
    const p = parts()
    p[1].sequence = p[1].sequence.slice(0, 100) + 'GGTCTC' + p[1].sequence.slice(106)
    const cuts = planTypeIIS(p, { stages: 'one-pot', enzymes: ['BsaI', 'SapI'] })
    expect(isFailure(cuts) && cuts.reason).toMatch(/BsaI \(1 site\) would cut the finished construct/)
  })
})

describe('one pot from a pool of candidates (issue #191: every enzyme is a candidate and the planner picks the tube)', () => {
  const part = (name: string, len: number, seed: number): CloningPart => ({ id: name, name, sequence: randomDna(len, seed, ALL_SITES) })
  const parts = (): CloningPart[] => [part('P1', 600, 41), part('P2', 500, 42), part('P3', 700, 43), part('P4', 800, 44)]
  // the nine candidates a new installation starts with, as the window passes them
  const pool = defaultCandidates(getAllEnzymeDefs({}).filter((e) => enzymeGeometry(e.name) !== null).map((e) => e.name))

  it('the same pool as a LIST the user chose puts every enzyme into the tube and fails, as before', () => {
    const res = planTypeIIS(parts(), { stages: 'one-pot', enzymes: pool })
    expect(isFailure(res)).toBe(true)
    if (isFailure(res)) expect(res.reason).toMatch(/would cut the finished construct/)
  })

  it('as a pool it finds the smallest tube: two enzymes, clean, and names the candidates it left out', () => {
    expect(pool).toHaveLength(9)
    const res = planTypeIIS(parts(), { stages: 'one-pot', enzymes: pool, candidates: true })
    if (isFailure(res)) throw new Error(res.reason + ' | ' + res.details.join(' | '))
    expect(res.verification.problems).toEqual([])
    expect(res.verification.circleEqualsTarget).toBe(true)
    expect(res.products[0].enzyme!.split(' + ')).toHaveLength(2)
    // the short-site enzymes cut the 2.6 kb of random sequence and are said not to be in the tube
    expect(res.warnings.join(' | ')).toMatch(/cut the finished construct and are not in the tube/)
  })

  it('leaves out an enzyme that has a site in a part, and does not put it in the tube', () => {
    const p = parts()
    p[1].sequence = p[1].sequence.slice(0, 100) + 'GGTCTC' + p[1].sequence.slice(106) // BsaI
    const res = planTypeIIS(p, { stages: 'one-pot', enzymes: pool, candidates: true })
    if (isFailure(res)) throw new Error(res.reason + ' | ' + res.details.join(' | '))
    expect(res.products[0].enzyme).not.toMatch(/BsaI/)
    expect(res.warnings.join(' | ')).toMatch(/BsaI \(1 site\)/)
  })

  it('keeps an enzyme the user fixed for a junction in the tube, whichever of its names was used', () => {
    const res = planTypeIIS(parts(), { stages: 'one-pot', enzymes: pool, candidates: true, junctionEnzymes: { 2: 'SapI' } })
    if (isFailure(res)) throw new Error(res.reason + ' | ' + res.details.join(' | '))
    expect(res.junctions[2].enzyme).toBe('LguI')
    expect(res.verification.problems).toEqual([])
  })

  it('refuses, and says why, when the enzyme fixed for a junction cannot be in the tube', () => {
    const p = parts()
    p[1].sequence = p[1].sequence.slice(0, 100) + 'GGTCTC' + p[1].sequence.slice(106)
    const res = planTypeIIS(p, { stages: 'one-pot', enzymes: pool, candidates: true, junctionEnzymes: { 0: 'BsaI' } })
    expect(isFailure(res)).toBe(true)
    if (isFailure(res)) expect(res.reason).toMatch(/chosen for a junction would cut the finished construct/)
  })
})
