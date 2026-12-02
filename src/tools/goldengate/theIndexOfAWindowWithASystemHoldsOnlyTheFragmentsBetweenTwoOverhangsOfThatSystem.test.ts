// The fragments a Golden Gate window lists and offers are the pieces between two overhangs of the SYSTEM it works in (fragmentIndex.ts `endsBelongToSystem`). Every BsaI cut of a genome gives a piece whose ends are any four
// bases; "A to some other four bases" is no part of GreenGate, and a folder of genomes used to flood the list and the suggestions with such pieces (requirement of 02.12.2026: a piece with an end outside the system has no place in
// an assembly window of that system). Expected values follow from the overhangs written here (A to D of the GreenGate table are ACCT, AACA, GGCT, TCAG), never from the code under test.
import { describe, expect, it } from 'vitest'
import type { SearchRecord } from '../../search/librarySearch'
import { revComp } from '../../util/dna'
import { assemblyState } from './assemblyState'
import { COUNTER_SELECTION_MARKERS } from './counterSelection'
import { endsBelongToSystem, indexFragments, partOf, siteFree, systemOverhangSet } from './fragmentIndex'
import { GREENGATE_SYSTEM, type OverhangSystem } from './overhangSystems'
import { BSAI, OH, entry, filler, recordOfPart } from './syntheticParts'

const record = (name: string, left: string, right: string, seed: number): SearchRecord => recordOfPart(entry(name, left, filler(120, seed), right, seed), { name })

// a small kit (promoter A>B, tag B>C, terminator C>D), a part stored the other way round (rc of B to rc of A), and what a genome gives:
// pieces from a system overhang to other bases, from other bases to a system overhang, and between other bases; plus one piece whose two ends are of the system but read in different directions
const kit = [record('pProm', OH.A, OH.B, 1), record('pTag', OH.B, OH.C, 2), record('pTerm', OH.C, OH.D, 3)]
const reversed = record('pRev', revComp(OH.B), revComp(OH.A), 4)
const genome = [record('genA', OH.A, 'GCTT', 5), record('genB', 'CATG', OH.C, 6), record('genC', 'TTCC', 'AGGA', 7), record('genD', OH.A, revComp(OH.B), 8)]
const everything = [...kit, reversed, ...genome]

const listed = (records: readonly SearchRecord[], system?: OverhangSystem) => siteFree(indexFragments(records, BSAI, COUNTER_SELECTION_MARKERS, system)).map((f) => `${f.partName}:${f.left}>${f.right}`).sort()

describe('the fragments of a window with a system', () => {
  it('control: without a system every piece the enzyme cuts is indexed, the pieces of a genome among them', () => {
    // one module per plasmid: the backbone between the two sites of an entry plasmid carries the sites and is never listed (siteFree)
    expect(listed(everything)).toEqual(
      [`pProm:${OH.A}>${OH.B}`, `pTag:${OH.B}>${OH.C}`, `pTerm:${OH.C}>${OH.D}`, `pRev:${revComp(OH.B)}>${revComp(OH.A)}`, `genA:${OH.A}>GCTT`, `genB:CATG>${OH.C}`, `genC:TTCC>AGGA`, `genD:${OH.A}>${revComp(OH.B)}`].sort(),
    )
  })

  it('lists only the pieces whose two ends are overhangs of the system: A to some other bases, other bases to C and other bases to other bases are gone', () => {
    const got = listed(everything, GREENGATE_SYSTEM)
    expect(got).toEqual([`pProm:${OH.A}>${OH.B}`, `pTag:${OH.B}>${OH.C}`, `pTerm:${OH.C}>${OH.D}`, `pRev:${revComp(OH.B)}>${revComp(OH.A)}`].sort())
    expect(got.some((x) => x.startsWith('gen'))).toBe(false)
  })

  it('keeps a part stored the other way round (both ends reverse complemented) and drops a piece whose ends are of the system but read in different directions', () => {
    const got = listed(everything, GREENGATE_SYSTEM)
    expect(got).toContain(`pRev:${revComp(OH.B)}>${revComp(OH.A)}`)
    expect(got.some((x) => x.startsWith('genD'))).toBe(false)
  })

  it('restricts nothing where the system names no overhang (a new system that is still empty)', () => {
    const empty: OverhangSystem = { ...GREENGATE_SYSTEM, id: 'draft', overhangs: [] }
    expect(listed(everything, empty)).toEqual(listed(everything))
    expect(systemOverhangSet(empty)).toBe(null)
    expect(systemOverhangSet(undefined)).toBe(null)
  })

  it('follows a change of system on the same record objects: a system that names GCTT lists the piece to it again, and the first system gets its list back', () => {
    const withGctt: OverhangSystem = { ...GREENGATE_SYSTEM, id: 'with-gctt', overhangs: [...GREENGATE_SYSTEM.overhangs, { seq: 'GCTT', name: 'X' }] }
    const first = listed(everything, GREENGATE_SYSTEM)
    const second = listed(everything, withGctt)
    expect(second).toContain(`genA:${OH.A}>GCTT`)
    expect(second.length).toBeGreaterThan(first.length)
    expect(listed(everything, GREENGATE_SYSTEM)).toEqual(first)
  })
})

describe('the pieces between two overhangs, as a rule', () => {
  const known = new Set(['ACCT', 'AACA', 'GGCT'])
  it('needs both ends in the system, as stored or both reverse complemented', () => {
    expect(endsBelongToSystem('ACCT', 'AACA', known)).toBe(true)
    expect(endsBelongToSystem(revComp('AACA'), revComp('ACCT'), known)).toBe(true) // the same part stored the other way round
    expect(endsBelongToSystem('ACCT', 'GCTT', known)).toBe(false)
    expect(endsBelongToSystem('GCTT', 'AACA', known)).toBe(false)
    expect(endsBelongToSystem('ACCT', revComp('AACA'), known)).toBe(false) // two ends of the system, read in different directions
  })
  it('lets a palindromic overhang count in either reading', () => {
    expect(endsBelongToSystem('AATT', 'ACCT', new Set(['AATT', 'ACCT']))).toBe(true)
    expect(endsBelongToSystem(revComp('ACCT'), 'AATT', new Set(['AATT', 'ACCT']))).toBe(true) // rc(AATT) is AATT, rc(AGGT) is ACCT: the reverse reading
  })
  it('lets everything through where there is no set', () => {
    expect(endsBelongToSystem('ACGT', 'TTTT', null)).toBe(true)
  })
})

describe('what the window offers beside the chosen parts', () => {
  it('offers after the end C only fragments that go on to an overhang of the system, not the pieces of a genome that start at C', () => {
    // the promoter and the tag are chosen, so the open end is the overhang C: the terminator (C to D) is what follows, and a genome piece from C to some other bases is not
    const gen = record('genC2', OH.C, 'CAAT', 9)
    const records = [...kit, gen]
    const chosen = [partOf(records[0]), partOf(records[1])]
    const openAfterC = (system?: OverhangSystem) => {
      const index = siteFree(indexFragments(records, BSAI, COUNTER_SELECTION_MARKERS, system))
      const state = assemblyState(chosen, BSAI, GREENGATE_SYSTEM, index)
      return state.ends.filter((e) => e.side === 'after' && e.overhang === OH.C).flatMap((e) => e.candidates.map((c) => `${c.partName}:${c.left}>${c.right}`)).sort()
    }
    expect(openAfterC()).toEqual([`genC2:${OH.C}>CAAT`, `pTerm:${OH.C}>${OH.D}`]) // control: the index without the system offers the genome piece as well
    expect(openAfterC(GREENGATE_SYSTEM)).toEqual([`pTerm:${OH.C}>${OH.D}`])
  })
})
