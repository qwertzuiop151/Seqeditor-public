// Issue #256: replacing a fragment in place keeps its position in the Custom cloning ring, carries the new map/library source as PCR template, and offers right-click and Search library replacement for open Custom cloning windows.
import { afterEach, describe, expect, it } from 'vitest'
import { ADD_TO_CUSTOM_CLONING_LABEL, addToMenuItems } from '../../designer/designBlockMenu'
import { AssemblyList, registerAssemblyFamilyTarget, registerAssemblyWindow, resetAssemblyPartsCache } from './assemblyList'
import { REPLACE_IN_CUSTOM_CLONING_LABEL, replacePartMenuItems } from './addToAssembly'

const listOf = () => new AssemblyList({ parts: [], name: '', annotate: true }, () => undefined)

describe('in-place fragment replacement (issue #256)', () => {
  afterEach(() => resetAssemblyPartsCache())

  it('replaces a part at its exact position in the list without changing neighbours', () => {
    const list = listOf()
    const p1 = list.add({ name: 'Part A', sequence: 'A'.repeat(100), source: 'a.gb' })
    const p2 = list.add({ name: 'Part B', sequence: 'C'.repeat(100), source: 'b.gb' })
    const p3 = list.add({ name: 'Part C', sequence: 'G'.repeat(100), source: 'c.gb' })

    const next = list.replacePart(p2.id, { name: 'Variant B2', sequence: 'T'.repeat(120), source: 'b2.gb: 1-120' })
    expect(next).not.toBeNull()
    expect(list.getParts().map((p) => p.name)).toEqual([p1.name, 'Variant B2', p3.name])
    expect(list.getParts()[1].sequence).toBe('T'.repeat(120))
    expect(list.getParts()[1].source).toBe('b2.gb: 1-120')
    expect(list.getParts()[1].id).not.toBe(p2.id)
  })

  it('builds replacement submenu items only when a Custom cloning window is open with parts', () => {
    expect(replacePartMenuItems(() => undefined)).toEqual([])
    const list = listOf()
    const unregister = registerAssemblyWindow(list)
    expect(replacePartMenuItems(() => undefined)).toEqual([])

    const p1 = list.add({ name: 'Vec', sequence: 'A'.repeat(200), source: 'v.gb' })
    const p2 = list.add({ name: 'Ins', sequence: 'C'.repeat(200), source: 'i.gb' })
    const picked: string[] = []
    const items = replacePartMenuItems((id) => picked.push(id))
    expect(items).toHaveLength(1)
    expect(items[0].text).toBe(REPLACE_IN_CUSTOM_CLONING_LABEL)
    expect(items[0].submenu?.map((s) => s.text)).toEqual(['PCR 1 (Vec)', 'PCR 2 (Ins)'])
    items[0].submenu?.[1].onClick?.()
    expect(picked).toEqual([p2.id])
    expect(p1.id).not.toBe(p2.id)
    unregister()
  })

  it('nests BOTH Add to Custom cloning and Replace part in Custom cloning by family member when a Custom cloning family is open (sibling symmetry)', () => {
    const list = listOf()
    const unregisterWin = registerAssemblyWindow(list)
    const m1p1 = list.add({ name: 'Backbone', sequence: 'A'.repeat(200), source: 'v.gb' })
    const m1p2 = list.add({ name: 'Promoter 1', sequence: 'C'.repeat(200), source: 'p1.gb' })
    const m2p2 = { ...m1p2, id: 'm2_p2', name: 'Promoter 2' }
    const unregisterFam = registerAssemblyFamilyTarget(list, {
      getMembers: () => [
        { id: 'm1', name: 'Construct 1', parts: [m1p1, m1p2] },
        { id: 'm2', name: 'Construct 2', parts: [m1p1, m2p2] },
      ],
      addToMember: () => null,
      replaceInMember: () => null,
    })

    // Sibling 1: Add to Custom cloning offers every family member
    const addedTo: Array<string | undefined> = []
    const addItems = addToMenuItems((memberId) => addedTo.push(memberId), () => undefined)
    expect(addItems[0].text).toBe(ADD_TO_CUSTOM_CLONING_LABEL)
    expect(addItems[0].submenu?.map((m) => m.text)).toEqual(['Construct 1', 'Construct 2'])
    addItems[0].submenu?.[1].onClick?.()
    expect(addedTo).toEqual(['m2'])

    // Sibling 2: Replace part in Custom cloning offers every family member -> its parts
    const picked: Array<[string, string | undefined]> = []
    const items = replacePartMenuItems((partId, memberId) => picked.push([partId, memberId]))
    expect(items).toHaveLength(1)
    expect(items[0].text).toBe(REPLACE_IN_CUSTOM_CLONING_LABEL)
    expect(items[0].submenu?.map((m) => m.text)).toEqual(['Construct 1', 'Construct 2'])
    expect(items[0].submenu?.[1].submenu?.map((p) => p.text)).toEqual(['PCR 1 (Backbone)', 'PCR 2 (Promoter 2)'])
    items[0].submenu?.[1].submenu?.[1].onClick?.()
    expect(picked).toEqual([['m2_p2', 'm2']])

    unregisterFam()
    unregisterWin()
  })
})
