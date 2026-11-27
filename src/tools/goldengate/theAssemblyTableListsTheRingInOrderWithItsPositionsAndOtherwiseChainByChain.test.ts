// The rows of the assembly table of the Golden Gate window (assemblyRows.ts, a pure function of the assembly state). Until the window was split (whole-app review, level G, C1) this was a memo
// inside the component and was measured only through the window checks of the end-to-end gate. Plasmids are built by hand (syntheticParts.ts) and every number follows from how they are built:
// a module of the kit is its left overhang (4) and its insert, so its top strand is 4 + the insert; the destination keeps its two backbone arms (250 each) and its left overhang.
import { describe, expect, it } from 'vitest'
import { revComp } from '../../util/dna'
import { assemblyRowsOf } from './assemblyRows'
import { assemblyState, type AssemblyState } from './assemblyState'
import { GREENGATE_SYSTEM } from './overhangSystems'
import { BSAI, OH, dest, entry, filler } from './syntheticParts'
import type { SourcePart } from './assemble'

const pProm = entry('pProm', OH.A, filler(120, 1), OH.B, 1) // A to B, 4 + 120 = 124
const pTag = entry('pTag', OH.B, filler(120, 2), OH.C, 2) // B to C, 124
const pTerm = entry('pTerm', OH.C, filler(120, 3), OH.D, 3) // C to D, 124
const pDest = dest('pDest', OH.A, OH.D, 5).part // D round the backbone to A: 4 + 250 + 250 = 504
// a long module stored the other way round: read from the right its overhangs are B and C, 4 + 1200 = 1204
const pRevTag = entry('pRevTag', revComp(OH.C), revComp(filler(1200, 6)), revComp(OH.B), 6)
const bare: SourcePart = { id: 'bare', name: 'bare', sequence: filler(500, 9), circular: true, features: [] } // no recognition site

const rowsOf = (parts: SourcePart[]) => assemblyRowsOf(assemblyState(parts, BSAI, GREENGATE_SYSTEM, []))

describe('once a ring closes', () => {
  it('there is one block: the parts in ring order from the first named overhang, each with its length and its place in the ring', () => {
    // the ring is 124 + 124 + 124 + 504 = 876 bp; a part's length ends before the overhang it shares with the next part
    expect(rowsOf([pDest, pTerm, pTag, pProm])).toEqual([
      [
        { id: 'pProm', name: 'pProm', left: OH.A, right: OH.B, length: 124, span: '1-124', reversed: false },
        { id: 'pTag', name: 'pTag', left: OH.B, right: OH.C, length: 124, span: '125-248', reversed: false },
        { id: 'pTerm', name: 'pTerm', left: OH.C, right: OH.D, length: 124, span: '249-372', reversed: false },
        { id: 'pDest', name: 'pDest', left: OH.D, right: OH.A, length: 504, span: '373-876', reversed: false },
      ],
    ])
  })

  it('marks a part the ring has turned round and counts its positions with the thousands separator the app writes', () => {
    const [block] = rowsOf([pProm, pRevTag, pTerm, pDest])
    expect(block.map((r) => [r.name, r.reversed, r.length, r.span])).toEqual([
      ['pProm', false, 124, '1-124'],
      ['pRevTag', true, 1204, '125-1,328'],
      ['pTerm', false, 124, '1,329-1,452'],
      ['pDest', false, 504, '1,453-1,956'],
    ])
    // the overhangs of a turned part are those of the ring, not those it was stored with
    expect([block[1].left, block[1].right]).toEqual([OH.B, OH.C])
  })
})

describe('while no ring closes', () => {
  it('a chain is one block in the order the parts follow one another, with the length of the fragment each contributes, and no position', () => {
    const rows = rowsOf([pProm, pTerm, pDest]) // B to C is missing: C to D, D to A, A to B make one chain
    expect(rows).toEqual([
      [
        { id: 'pTerm', name: 'pTerm', left: OH.C, right: OH.D, length: 124 },
        { id: 'pDest', name: 'pDest', left: OH.D, right: OH.A, length: 504 },
        { id: 'pProm', name: 'pProm', left: OH.A, right: OH.B, length: 124 },
      ],
    ])
    expect(Object.keys(rows[0][0]).sort()).toEqual(['id', 'left', 'length', 'name', 'right'])
  })

  it('parts that follow no other are blocks of their own', () => {
    const blocks = rowsOf([pProm, pTerm])
    expect(blocks.map((b) => b.map((r) => r.name)).sort()).toEqual([['pProm'], ['pTerm']])
  })

  it('the length of a part stored the other way round is found from either of its ends', () => {
    // the chain reads A to B, then B to C; pRevTag is stored C to B reversed, and its fragment is looked up by the overhangs it has in the chain
    expect(rowsOf([pProm, pRevTag])).toEqual([
      [
        { id: 'pProm', name: 'pProm', left: OH.A, right: OH.B, length: 124 },
        { id: 'pRevTag', name: 'pRevTag', left: OH.B, right: OH.C, length: 1204 },
      ],
    ])
  })

  it('a plasmid that is in no chain stays in the table, in a last block with no overhangs and no length', () => {
    expect(rowsOf([pProm, bare])).toEqual([
      [{ id: 'pProm', name: 'pProm', left: OH.A, right: OH.B, length: 124 }],
      [{ id: 'bare', name: 'bare', left: '', right: '' }],
    ])
    expect(rowsOf([bare])).toEqual([[{ id: 'bare', name: 'bare', left: '', right: '' }]])
  })
})

describe('the blocks of a state', () => {
  // only what the function reads: the digests, the ring and the chains
  const part = (id: string) => ({ id, name: `name of ${id}` })
  const digest = (id: string, fragments: { left: string; right: string; length: number }[]) => ({ part: part(id), fragments })
  const link = (partId: string, left: string, right: string) => ({ partId, left, right })
  const state = (chains: { links: ReturnType<typeof link>[] }[], digests: ReturnType<typeof digest>[]) => ({ digests, ring: null, chains }) as unknown as AssemblyState

  it('follow the chains in the order the state gives them, and the part that is in none comes last', () => {
    const rows = assemblyRowsOf(
      state(
        [{ links: [link('b', 'GG', 'TT')] }, { links: [link('a', 'AA', 'CC')] }],
        [digest('a', [{ left: 'AA', right: 'CC', length: 11 }]), digest('b', [{ left: 'GG', right: 'TT', length: 22 }]), digest('c', [])],
      ),
    )
    expect(rows.map((block) => block.map((r) => r.id))).toEqual([['b'], ['a'], ['c']])
    expect(rows[0][0]).toEqual({ id: 'b', name: 'name of b', left: 'GG', right: 'TT', length: 22 })
  })

  it('give a link whose part has no digest the id for a name and no length', () => {
    expect(assemblyRowsOf(state([{ links: [link('x', 'AA', 'CC')] }], []))).toEqual([[{ id: 'x', name: 'x', left: 'AA', right: 'CC', length: undefined }]])
  })

  it('give no length where the digest holds no fragment between those overhangs', () => {
    const [[row]] = assemblyRowsOf(state([{ links: [link('a', 'AA', 'CC')] }], [digest('a', [{ left: 'AA', right: 'GG', length: 11 }])]))
    expect(row.length).toBeUndefined()
  })

  it('are empty where the state has nothing', () => {
    expect(assemblyRowsOf(state([], []))).toEqual([])
  })
})
