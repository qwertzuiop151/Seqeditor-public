// What the Golden Gate window lists and offers, from the real hook that derives it (useFragmentsAndAssembly: the fragment list, the assembly, the suggestions for a gap or an open end), mounted with
// react-dom on the DOM stand-in (workspace/headlessDomForComponentTests.ts, imported first). Review layer D, findings ggt-02 and ggt-03: the window cannot be mounted here, and these were held by
// nothing, or by source-text guards that stayed green when the behaviour was gone (the filter by what still fits beside the chosen parts removed, the suggestions no longer following the search
// field, the cap of the list one row short, a chosen part missing from the records ending in an error). The wiring that needs the window itself (the field and its pause, the keys, Clear) is
// checked by the behaviour flows of dev/golden-gate/golden-gate-end-to-end-window-behaviours.mjs.
import { mount } from '../../workspace/headlessDomForComponentTests'
import { describe, expect, it } from 'vitest'
import { synonymousCodons } from '../codon/geneticCode'
import type { SearchRecord } from '../../search/librarySearch'
import type { SourcePart } from './assemble'
import { recordId } from './fragmentIndex'
import { GREENGATE_SYSTEM } from './overhangSystems'
import { BSAI, OH, dest, entry, filler } from './syntheticParts'
import { MAX_ROWS, useFragmentsAndAssembly } from './useFragmentsAndAssembly'

type Input = Parameters<typeof useFragmentsAndAssembly>[0]
let seen: ReturnType<typeof useFragmentsAndAssembly>
function Probe(input: Input) {
  seen = useFragmentsAndAssembly(input)
  return null
}
/** What the hook returns for this input, read from one render of the real hook. */
async function derive(input: Input): Promise<typeof seen> {
  const m = await mount(<Probe {...input} />)
  const out = seen
  await m.unmount()
  return out
}

const record = (part: SourcePart): SearchRecord => ({ folderIdx: 0, folderName: 'kit', rel: `${part.name}.gb`, displayName: `${part.name}.gb`, comments: [], circular: part.circular, length: part.sequence.length, sequence: part.sequence, features: [], name: part.name })
const idOf = (part: SourcePart) => recordId(record(part))

// a promoter A to B, two modules for the one slot B to C, a terminator C to D, a destination vector D to A
const pProm = entry('pProm', OH.A, filler(120, 1), OH.B, 1)
const pTag = entry('pTag', OH.B, filler(120, 2), OH.C, 2)
const pTag2 = entry('pTag2', OH.B, filler(100, 12), OH.C, 12)
const pTerm = entry('pTerm', OH.C, filler(120, 3), OH.D, 3)
const pDest = dest('pDest', OH.A, OH.D, 4).part
const KIT = [pProm, pTag, pTag2, pTerm, pDest]
const records = KIT.map(record)

const input = (over: Partial<Input> = {}): Input => ({ records, enzyme: BSAI, system: GREENGATE_SYSTEM, query: '', showEmpty: false, selectedIds: [], ...over })
const names = (list: readonly { partName: string }[]) => list.map((f) => f.partName)

describe('the list on the left', () => {
  it('holds the fragment of every plasmid that has no site, in the order the system names its overhangs', async () => {
    const out = await derive(input())
    expect(names(out.rows)).toEqual(['pProm', 'pTag', 'pTag2', 'pTerm', 'pDest'])
    expect(out.groups).toHaveLength(5)
  })

  it('follows the search text: what it does not name is not listed', async () => {
    expect(names((await derive(input({ query: 'pTag' }))).rows)).toEqual(['pTag', 'pTag2'])
    expect(names((await derive(input({ query: 'pTag2' }))).rows)).toEqual(['pTag2'])
    expect(names((await derive(input({ query: 'nothing of the kind' }))).rows)).toEqual([])
  })

  it('takes the slot of a chosen part out of the list: the other module for it is gone, the chosen one and its neighbours stay', async () => {
    const out = await derive(input({ selectedIds: [idOf(pTag)] }))
    expect(names(out.rows)).toEqual(['pProm', 'pTag', 'pTerm', 'pDest'])
    // the same through the other module of the slot
    expect(names((await derive(input({ selectedIds: [idOf(pTag2)] }))).rows)).toEqual(['pProm', 'pTag2', 'pTerm', 'pDest'])
  })

  it('applies the search and the slot together', async () => {
    expect(names((await derive(input({ query: 'pTag', selectedIds: [idOf(pTag)] }))).rows)).toEqual(['pTag'])
  })
})

describe('what is offered beside the assembly', () => {
  it('names the gap between the chosen parts and the modules that fill it', async () => {
    const out = await derive(input({ selectedIds: [idOf(pProm), idOf(pTerm), idOf(pDest)] }))
    expect(out.gaps.map((g) => [g.from, g.to, names(g.candidates)])).toEqual([[OH.B, OH.C, ['pTag', 'pTag2']]])
  })

  it('narrows the modules offered for a gap by the search text, and drops a gap with none left', async () => {
    const chosen = [idOf(pProm), idOf(pTerm), idOf(pDest)]
    expect((await derive(input({ selectedIds: chosen, query: 'pTag2' }))).gaps.map((g) => names(g.candidates))).toEqual([['pTag2']])
    expect((await derive(input({ selectedIds: chosen, query: 'nothing of the kind' }))).gaps).toEqual([])
  })

  it('offers what can follow and what can precede the end of a lone part, narrowed by the search text, and drops an end with none left', async () => {
    const out = await derive(input({ selectedIds: [idOf(pProm)] }))
    expect(out.ends.map((e) => [e.side, e.overhang, names(e.candidates)])).toEqual([['after', OH.B, ['pTag', 'pTag2']], ['before', OH.A, ['pDest']]])
    const narrowed = await derive(input({ selectedIds: [idOf(pProm)], query: 'pTag2' }))
    expect(narrowed.ends.map((e) => [e.side, e.overhang, names(e.candidates)])).toEqual([['after', OH.B, ['pTag2']]])
  })
})

describe('the parts that are chosen', () => {
  it('are taken in the order they were chosen', async () => {
    const out = await derive(input({ selectedIds: [idOf(pTerm), idOf(pProm)] }))
    expect(out.selectedParts.map((p) => p.name)).toEqual(['pTerm', 'pProm'])
  })

  it('leave out one that is no longer among the records, and the rest still make the assembly (no error)', async () => {
    const out = await derive(input({ selectedIds: [idOf(pProm), '0:gone.gb', idOf(pTag)] }))
    expect(out.selectedParts.map((p) => p.name)).toEqual(['pProm', 'pTag'])
    expect(out.state?.digests.map((d) => d.part.name)).toEqual(['pProm', 'pTag'])
    const only = await derive(input({ selectedIds: ['0:gone.gb'] }))
    expect(only.selectedParts).toEqual([])
    expect(only.state).toBeNull()
  })

  it('make no assembly where the enzyme of the system does not exist, and the list is empty then; the parts are still counted', async () => {
    const out = await derive(input({ enzyme: undefined, selectedIds: [idOf(pProm), idOf(pTag)] }))
    expect(out.state).toBeNull()
    expect(out.fragments).toEqual([])
    expect(out.rows).toEqual([])
    expect(out.selectedParts).toHaveLength(2)
  })
})

describe('the empty vectors', () => {
  const ccdb = [...'MQFKVYTYKRESRYRLFVDVQSDIIDTPGRRMVIPLASARLLSDKVSRELYPVVHIGDESWRMMTTDMASVPVSVIGEEVADLSHRENDIKNAINLMFWGI'].map((aa) => synonymousCodons(aa)[0]).join('')
  const pVec = entry('pVec', OH.A, ccdb, OH.H, 71)

  it('are counted as plasmids, left out of the list, and listed once they are asked for', async () => {
    const withVec = [...records, record(pVec)]
    const hidden = await derive(input({ records: withVec }))
    expect(hidden.emptyCount).toBe(1)
    expect(names(hidden.fragments)).not.toContain('pVec')
    const shown = await derive(input({ records: withVec, showEmpty: true }))
    expect(shown.emptyCount).toBe(1)
    expect(names(shown.fragments)).toContain('pVec')
    expect(names(shown.rows)).toContain('pVec')
  })

  it('are counted by plasmid, not by slot: a vector with two slots that hold the gene is one empty vector', async () => {
    // backbone, site, pad, A, gene, B, pad, site (reverse), a stretch between, site, pad, C, gene, D, pad, site (reverse), backbone: two site-free fragments carry the gene
    const site = BSAI.site.toUpperCase()
    const pad = 'T'
    const rc = (s: string) => [...s].reverse().map((c) => ({ A: 'T', C: 'G', G: 'C', T: 'A' })[c]).join('')
    const sequence = filler(300, 81) + site + pad + OH.A + ccdb + OH.B + pad + rc(site) + filler(60, 82) + site + pad + OH.C + ccdb + OH.D + pad + rc(site) + filler(300, 83)
    const twoSlots: SourcePart = { id: 'pTwoSlots', name: 'pTwoSlots', sequence, circular: true, features: [] }
    const out = await derive(input({ records: [...records, record(twoSlots)], showEmpty: true }))
    expect(out.fragments.filter((f) => f.marker)).toHaveLength(2) // two slots hold the gene
    expect(out.emptyCount).toBe(1) // of one plasmid
  })
})

describe('the rows that give the same fragment', () => {
  // two plasmids with the one module (not the module of any plasmid of the kit above) and different backbones: the module is the same part
  const twin = (name: string, backboneSeed: number) => entry(name, OH.A, filler(120, 200), OH.B, backboneSeed)

  it('are one group with their number, grouped after the search: a search for one of them lists that plasmid alone', async () => {
    const twins = [record(twin('pTwinA', 91)), record(twin('pTwinB', 92)), ...records]
    const all = await derive(input({ records: twins }))
    expect(all.groups.map((g) => g.members.map((m) => m.partName))).toContainEqual(['pTwinA', 'pTwinB'])
    expect(all.rows).toHaveLength(all.groups.reduce((n, g) => n + g.members.length, 0)) // nothing is left out: every member is in a group
    const one = await derive(input({ records: twins, query: 'pTwinB' }))
    expect(one.groups.map((g) => g.members.map((m) => m.partName))).toEqual([['pTwinB']])
  })

  it('keep their key while the list is filtered, so the search field does not rebuild the rows', async () => {
    const keyOf = (out: typeof seen, name: string) => out.shownKeys[out.shownGroups.findIndex((g) => g.first.partName === name)]
    const all = await derive(input())
    const filtered = await derive(input({ query: 'pTag' }))
    expect(keyOf(all, 'pTag')).toBeTruthy()
    expect(keyOf(filtered, 'pTag')).toBe(keyOf(all, 'pTag'))
    expect(keyOf(filtered, 'pTag2')).toBe(keyOf(all, 'pTag2'))
    expect(keyOf(all, 'pTag')).not.toBe(keyOf(all, 'pTag2'))
  })
})

describe('the rows of the list', () => {
  const modules = (n: number) => Array.from({ length: n }, (_, i) => record(entry(`pCap${String(i + 1).padStart(3, '0')}`, OH.A, filler(60, 500 + i), OH.B, 500 + i)))

  it(`are drawn up to ${MAX_ROWS}, and the rest is counted by the groups that were left over`, async () => {
    const out = await derive(input({ records: modules(MAX_ROWS + 3) }))
    expect(out.rows).toHaveLength(MAX_ROWS + 3)
    expect(out.groups).toHaveLength(MAX_ROWS + 3)
    expect(out.shownGroups).toHaveLength(MAX_ROWS)
    expect(out.shownKeys).toHaveLength(MAX_ROWS)
    expect(new Set(out.shownKeys).size).toBe(MAX_ROWS)
  })

  it(`are all drawn where there are exactly ${MAX_ROWS} of them, and one fewer than that is all of them too`, async () => {
    expect((await derive(input({ records: modules(MAX_ROWS) }))).shownGroups).toHaveLength(MAX_ROWS)
    expect((await derive(input({ records: modules(MAX_ROWS - 1) }))).shownGroups).toHaveLength(MAX_ROWS - 1)
  })
})
