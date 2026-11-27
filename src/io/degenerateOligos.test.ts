// Regression for the 2026-07-25 review's only correctness bug (§15.1 of the fix plan).
//
// `oligoMatch.normalize` and `inSilicoPcr.normalizeSeq` used to `.replace(/[^ACGT]/g, '')`, which
// DELETED an ambiguous base instead of rejecting it. An 11 nt oligo carrying an `R` silently became
// a 10 nt oligo; the remainder matched somewhere the real primer does not bind, and the tool
// reported it as a FULL-LENGTH hit (`matchLen 10, oligoLen 10`) — hiding that the input was 11.
// The PCR tool computed `primerLen 10`, so every amplicon size was short by one base per
// degenerate position.
//
// The path was reachable: `oligoTable` admits a sequence cell at >=80 % ACGT, i.e. it deliberately
// accepts degenerate oligos. So the parser welcomed them and the matcher corrupted them.
//
// Behaviour now: cleaning strips only NON-LETTERS (so nothing changes length behind the caller's
// back), and an oligo that is not pure ACGT is SKIPPED and REPORTED. Matching here is exact
// (indexOf), so it cannot honour ambiguity — saying so is the honest answer.
//
// SCOPE, DECIDED (2026-07-25): the lab does not use degenerate primers, so exact matching IS
// the correct semantics here and IUPAC matching will NOT be built. Skip-and-report is the final
// behaviour, not a placeholder — a non-ACGT letter in an oligo table is a data error worth
// surfacing, which is exactly what these tests pin. Do not "upgrade" this to regex matching.
import { describe, it, expect } from 'vitest'
import { matchOligo, matchOligos } from './oligoMatch'
import { inSilicoPcr, findBindingSites } from '../tools/pcr/inSilicoPcr'
import { cleanBases, isPureAcgt, revComp, degenerateBasesIn } from '../util/dna'

// The construct contains ACGTACGTAC but NOT the real 11-mer ACGTRACGTAC.
const CONSTRUCT = 'TTTTTTTTTT' + 'ACGTACGTAC' + 'TTTTTTTTTT'
const DEGENERATE = { name: 'oDEG', sequence: 'ACGTRACGTAC' } // 11 nt, R = A/G

describe('cleaning never changes a sequence length silently', () => {
  it('strips punctuation/whitespace/digits but keeps every letter', () => {
    expect(cleanBases("5'-acg tac-3'")).toBe('ACGTAC')
    expect(cleanBases('ACGT12ACGT')).toBe('ACGTACGT')
    expect(cleanBases('ACGTRACGTAC')).toBe('ACGTRACGTAC') // the R SURVIVES — this is the fix
    expect(cleanBases('ACGU')).toBe('ACGT') // RNA -> DNA
  })
  it('ambiguity is detectable rather than silently removed', () => {
    expect(isPureAcgt('ACGTACGT')).toBe(true)
    expect(isPureAcgt('ACGTRACGT')).toBe(false)
    expect(degenerateBasesIn('ACGTRACGTYN')).toEqual(['R', 'Y', 'N'])
  })
})

describe('reverse complement is IUPAC-aware and single-sourced', () => {
  it('complements ambiguity codes correctly instead of flattening them to N', () => {
    expect(revComp('ATGC')).toBe('GCAT')
    // ARYGC reversed is CGYRA; complementing gives G,C,R,Y,T. Note R->Y and Y->R: the old copies
    // returned GCNNT (ambiguity destroyed) and the codon copy returned GCYRT (ambiguity passed
    // through UNCOMPLEMENTED, which is also wrong — a purine's complement is a pyrimidine).
    expect(revComp('ARYGC')).toBe('GCRYT')
    expect(revComp('SWKMN')).toBe('NKMWS') // self-complementary codes stay put
    expect(revComp('atgc')).toBe('GCAT') // case-insensitive
  })
})

describe('matchOligos: a degenerate oligo is skipped and reported, never mis-placed', () => {
  it('does NOT report a full-length hit built from a shortened sequence', () => {
    const hits = matchOligo(CONSTRUCT, false, DEGENERATE, { mode: 'full' })
    expect(hits).toEqual([]) // was: one hit at 10..19 with matchLen 10, oligoLen 10
  })
  it('reports WHICH oligo was skipped and why', () => {
    const res = matchOligos(CONSTRUCT, false, [DEGENERATE, { name: 'oGOOD', sequence: 'ACGTACGTAC' }])
    expect(res.degenerateOligos).toEqual([{ name: 'oDEG', bases: ['R'] }])
    expect(res.hits.map((h) => h.name)).toEqual(['oGOOD']) // the clean oligo still matches
  })
  it('an unambiguous oligo is unaffected by the change', () => {
    const res = matchOligos(CONSTRUCT, false, [{ name: 'oGOOD', sequence: "5'-acgt acgt ac-3'" }])
    expect(res.degenerateOligos).toEqual([])
    expect(res.hits[0]).toMatchObject({ start: 10, end: 19, matchLen: 10, oligoLen: 10, forward: true })
  })
})

describe('inSilicoPcr: a degenerate primer is skipped, so no amplicon size is computed from it', () => {
  it('finds no binding site rather than one for a shortened primer', () => {
    expect(findBindingSites(CONSTRUCT, false, DEGENERATE, 10)).toEqual([])
  })
  it('refuses a primer whose ambiguous base lies OUTSIDE the 3′ window that is matched, too (the window alone is in the construct)', () => {
    // Review finding pcrt-10: the R of DEGENERATE lies inside the 3' window, which cannot match an R anyway, so the test above held without the check of the whole primer. Here the window
    // 'ACGTACGTAC' IS in the construct (at 10..19), and only the primer's R in its 5' part makes it a primer that is not analysed.
    expect(findBindingSites(CONSTRUCT, false, { name: 'oFLAP', sequence: 'RACGTACGTAC' }, 10)).toEqual([])
    expect(findBindingSites(CONSTRUCT, false, { name: 'oFLAP', sequence: 'AACGTACGTAC' }, 10)).toEqual([{ primer: 'oFLAP', pos3: 20, strand: 1, primerLen: 11 }]) // control: without the R it binds
  })
  it('names the skipped primers in the result', () => {
    const res = inSilicoPcr(CONSTRUCT, false, [DEGENERATE, { name: 'oGOOD', sequence: 'ACGTACGTAC' }], { k: 10 })
    expect(res.degeneratePrimers).toEqual(['oDEG'])
    expect(res.sites.every((s) => s.primer !== 'oDEG')).toBe(true)
  })
})
