// State of the Custom cloning window that was kept twice (structure list, level G, G9 and G17). The parts list lives in assemblyParts.ts and the window copied it into React state and listened for
// an event; the names of the oligos live in the store of primerNames.ts and the window held the copy it loaded once (a name given in the Design part of the PCR window did not show); the overhang
// of a junction and the enzyme fixed for it were two tables of state with the same two effects, one each. Now the window reads the list through a subscription to its store, the names through
// the subscription the Design part of the PCR window uses, and both kinds of choice through one hook. The real hooks are mounted with react-dom on the DOM stand-in
// (workspace/headlessDomForComponentTests.ts, imported first); the window itself needs OVE and cannot be mounted in node, so what it must NOT hold any more is pinned in its source.
import { mount, settled } from '../../workspace/headlessDomForComponentTests'
import { readFileSync } from 'node:fs'
import { useSyncExternalStore } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ASSEMBLY_PARTS_CHANGED_EVENT, addAssemblyPart, clearAssemblyParts, getAssemblyParts, moveAssemblyPart, removeAssemblyPart, renameAssemblyPart, resetAssemblyPartsCache, reverseAssemblyPart, subscribeAssemblyParts } from './assemblyParts'
import { useJunctionChoices } from './useJunctionChoices'
import { memoryStorage } from '../../enzymes/localStorageMock'
import { pageText } from '../../workspace/headlessDomNodesForComponentTests'

beforeEach(() => {
  vi.stubGlobal('localStorage', memoryStorage())
  resetAssemblyPartsCache()
})
afterEach(() => vi.unstubAllGlobals())

const add = (name: string) => addAssemblyPart({ name, sequence: 'ACGTACGTACGT', source: name })
const idOf = (name: string) => getAssemblyParts().find((p) => p.name === name)!.id

describe('the parts list as the window reads it', () => {
  let renders = 0
  function List() {
    renders++
    const parts = useSyncExternalStore(subscribeAssemblyParts, getAssemblyParts)
    return <div>{parts.map((p) => p.name).join(' | ')}</div>
  }

  it('is the list of its store at every change of it, whoever changes it, and with no copy', async () => {
    const m = await mount(<List />)
    expect(pageText()).toBe('')
    await settled(() => void add('a'))
    expect(pageText()).toBe('a')
    await settled(() => void add('b'))
    await settled(() => void add('c'))
    expect(pageText()).toBe('a | b | c')
    await settled(() => moveAssemblyPart(idOf('c'), -1))
    expect(pageText()).toBe('a | c | b')
    await settled(() => renameAssemblyPart(idOf('a'), 'first'))
    expect(pageText()).toBe('first | c | b')
    await settled(() => reverseAssemblyPart(idOf('b')))
    expect(pageText()).toBe('first | c | b')
    await settled(() => removeAssemblyPart(idOf('c')))
    expect(pageText()).toBe('first | b')
    await settled(() => clearAssemblyParts())
    expect(pageText()).toBe('')
    await m.unmount()
  })

  it('shows the list that was there when the window opened', async () => {
    add('x')
    add('y')
    const m = await mount(<List />)
    expect(pageText()).toBe('x | y')
    await m.unmount()
  })

  it('is read again after a change and not otherwise, and no longer once the window is gone', async () => {
    const listening = () => ((globalThis as unknown as { window: { _listeners: { type: string }[] } }).window._listeners ?? []).filter((l) => l.type === ASSEMBLY_PARTS_CHANGED_EVENT).length
    add('a')
    renders = 0
    expect(listening()).toBe(0)
    const m = await mount(<List />)
    expect(listening()).toBe(1)
    const first = renders
    await settled(() => void add('b'))
    expect(renders).toBeGreaterThan(first)
    const afterAdd = renders
    await m.unmount()
    expect(listening()).toBe(0)
    add('c')
    expect(renders).toBe(afterAdd)
  })
})

describe('the choice made for a junction (one hook for the overhang and for the enzyme)', () => {
  const ids = (...names: string[]) => names.map((n) => ({ id: n }))
  let latest: ReturnType<typeof useJunctionChoices>
  function Probe({ parts }: { parts: { id: string }[] }) {
    latest = useJunctionChoices(parts)
    return <div>{JSON.stringify(latest.byPart)}</div>
  }

  it('is read by the part the junction follows, and taken back with null', async () => {
    const m = await mount(<Probe parts={ids('P1', 'P2', 'P3')} />)
    expect(latest.byPart).toEqual({})
    await settled(() => latest.set('P1', 'ACGT'))
    expect(latest.byPart).toEqual({ P1: 'ACGT' })
    await settled(() => latest.set('P3', 'TTAA')) // the junction that closes the circle
    expect(latest.byPart).toEqual({ P1: 'ACGT', P3: 'TTAA' })
    await settled(() => latest.set('P1', null))
    expect(latest.byPart).toEqual({ P3: 'TTAA' })
    await m.unmount()
  })

  it('belongs to the pair of neighbours it was made for: a neighbour moved away takes it, moved back it returns', async () => {
    const m = await mount(<Probe parts={ids('P1', 'P2', 'P3', 'P4')} />)
    await settled(() => latest.set('P1', 'ACGT')) // P1 | P2
    await m.render(<Probe parts={ids('P1', 'P3', 'P2', 'P4')} />) // P2 moved down: P1 | P3 is the junction after P1
    expect(latest.byPart).toEqual({})
    await m.render(<Probe parts={ids('P1', 'P2', 'P3', 'P4')} />)
    expect(latest.byPart).toEqual({ P1: 'ACGT' })
    await m.unmount()
  })

  it('is not read once a part of its junction has left the list, and a part that left takes its choices at the next choice', async () => {
    const m = await mount(<Probe parts={ids('P1', 'P2', 'P3')} />)
    await settled(() => latest.set('P1', 'ACGT')) // P1 | P2
    await settled(() => latest.set('P2', 'TTAA')) // P2 | P3
    await m.render(<Probe parts={ids('P1', 'P3')} />) // P2 removed: P1 | P3 closes the circle
    expect(latest.byPart).toEqual({})
    await settled(() => latest.set('P3', 'GGCC')) // P3 | P1
    expect(latest.byPart).toEqual({ P3: 'GGCC' })
    await m.render(<Probe parts={ids('P1', 'P2', 'P3')} />) // the same ids back: the choices of the junctions of P2 were taken with it, the pair P3 | P1 still has its choice
    expect(latest.byPart).toEqual({ P3: 'GGCC' })
    await m.unmount()
  })

  it('asks for nothing from a part that is not in the list', async () => {
    const m = await mount(<Probe parts={ids('P1', 'P2')} />)
    await settled(() => latest.set('P9', 'ACGT'))
    expect(latest.byPart).toEqual({})
    await m.unmount()
  })

  it('keeps one table for the overhang and another for the enzyme of the same list', async () => {
    let overhang: ReturnType<typeof useJunctionChoices>
    let enzyme: ReturnType<typeof useJunctionChoices>
    function Both() {
      overhang = useJunctionChoices(ids('P1', 'P2', 'P3'))
      enzyme = useJunctionChoices(ids('P1', 'P2', 'P3'))
      return <div />
    }
    const m = await mount(<Both />)
    await settled(() => overhang.set('P1', 'ACGT'))
    await settled(() => enzyme.set('P2', 'BsaI'))
    expect(overhang!.byPart).toEqual({ P1: 'ACGT' })
    expect(enzyme!.byPart).toEqual({ P2: 'BsaI' })
    await m.unmount()
  })
})

describe('the window itself', () => {
  const window_ = readFileSync(new URL('./CloningView.tsx', import.meta.url), 'utf8')

  it('holds no copy of the parts list: it reads it through the subscription to its store', () => {
    // the list is the window's own (assemblyList.ts, issue #242); the one effect of the window says that it shows that list, it copies nothing
    expect(window_).toMatch(/useSyncExternalStore\(list\.subscribe, list\.getParts\)/)
    expect(window_).not.toMatch(/ASSEMBLY_PARTS_CHANGED_EVENT/)
    expect(window_.match(/useEffect\(/g)).toHaveLength(1)
    expect(window_).toContain('useEffect(() => registerAssemblyWindow(list), [list])')
  })

  it('holds no copy of the names of the oligos: it reads them through the subscription the Design part of the PCR window uses, and a rename writes the store', () => {
    expect(window_).toMatch(/useRememberedPrimerNames\(\)/)
    expect(window_).not.toMatch(/useState<PrimerNames>/)
    expect(window_).not.toMatch(/\bloadPrimerNames\b/)
    // the rename is in the hook that lays the names of a file the window was opened from over the stored ones; it writes the STORED names (useSavedChoices.ts), and the window keeps no copy of those
    expect(window_).toMatch(/useSavedChoices\(saved, \{[^}]*names: storedNames/)
    const hook = readFileSync(new URL('./useSavedChoices.ts', import.meta.url), 'utf8')
    expect(hook).toMatch(/void withPrimerName\(stored\.names, sequence, name\)/)
  })

  it('has the one hook for the choices per junction and no table of its own for either kind', () => {
    // (a window opened from a file starts them from the choices it was saved with)
    expect(window_).toMatch(/useJunctionChoices\(parts, saved\?\.overhangs\)/)
    expect(window_).toMatch(/useJunctionChoices\(parts, saved\?\.junctionEnzymes\)/)
    expect(window_).not.toMatch(/PinsOfJunctions|choicesOfPartsThatStay/)
  })
})
