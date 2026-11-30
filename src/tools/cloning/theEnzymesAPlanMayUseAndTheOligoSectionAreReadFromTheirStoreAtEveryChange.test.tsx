// Two more things the Custom cloning window kept twice (structure list, level G, G9): the enzymes a plan may use (state AND store) and whether the oligo section is open (state AND store). Each lives
// in its store only now (util/storedKey.ts); the window reads it through React's useSyncExternalStore and a second window of the app that writes the same key is followed. The real hook is mounted with
// react-dom on the DOM stand-in (workspace/headlessDomForComponentTests.ts, imported first); the chooser widget is replaced, it needs the application's stylesheets.
import { mount, settled } from '../../workspace/headlessDomForComponentTests'
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { offered, useEnzymeChoice } from './EnzymeChoice'
import { memoryStorage } from '../../enzymes/localStorageMock'
import { pageText } from '../../workspace/headlessDomNodesForComponentTests'

vi.mock('../../enzymes/EnzymeCombobox', () => ({ default: () => null }))

const KEY = 'seqeditor.customCloning.enzymes.v3'
// the rows of the chooser as the window hands them to the hook (read once here: the same array at every render), and three of them as it hands them back (one name per cut: the name a row carries)
const OPTIONS = offered()
const [ONE, TWO, THREE] = OPTIONS.map((o) => o.name)

let store: Map<string, string>
beforeEach(() => {
  store = new Map<string, string>()
  vi.stubGlobal('localStorage', memoryStorage(store))
})
afterEach(() => vi.unstubAllGlobals())

describe('the enzymes a plan may use', () => {
  let setChoice: (c: string[] | null) => void
  function Probe() {
    const [choice, set] = useEnzymeChoice(OPTIONS)
    setChoice = set
    return <div>{JSON.stringify(choice)}</div>
  }

  it('are every candidate (null) where nothing is stored, and a restriction once one is made, kept in the store', async () => {
    const m = await mount(<Probe />)
    expect(pageText()).toBe('null')
    await settled(() => setChoice([ONE, TWO]))
    expect(pageText()).toBe(JSON.stringify([ONE, TWO]))
    expect(JSON.parse(store.get(KEY)!)).toEqual([ONE, TWO])
    await settled(() => setChoice(null))
    expect(pageText()).toBe('null')
    expect(store.get(KEY)).toBe('null')
    await m.unmount()
  })

  it('are the stored restriction when the window opens, with a name the library does not have left out', async () => {
    store.set(KEY, JSON.stringify(['NoSuchEnzymeXyz', ONE]))
    const m = await mount(<Probe />)
    expect(pageText()).toBe(JSON.stringify([ONE]))
    await m.unmount()
  })

  it('are followed when another window of the app writes the store, and held by no copy in state', async () => {
    const m = await mount(<Probe />)
    expect(pageText()).toBe('null')
    // what a second window does: the same hook, writing the same key
    let other: (c: string[] | null) => void = () => undefined
    function Other() {
      other = useEnzymeChoice(OPTIONS)[1]
      return null
    }
    const o = await mount(<Other />)
    await settled(() => other([THREE]))
    expect(pageText()).toBe(JSON.stringify([THREE]))
    await o.unmount()
    await m.unmount()
  })
})

describe('the window and its oligo section', () => {
  const view = readFileSync(new URL('./CloningView.tsx', import.meta.url), 'utf8')
  const result = readFileSync(new URL('./PlanResult.tsx', import.meta.url), 'utf8')

  it('hold neither the enzyme choice nor the open flag of the oligo section in state of their own', () => {
    expect(view).toMatch(/useEnzymeChoice\(offeredEnzymes\)/)
    expect(view).not.toMatch(/loadEnzymeChoice|saveEnzymeChoice|useState<EnzymeChoiceValue>/)
    expect(result).toMatch(/useSyncExternalStore\(oligosOpenStore\.subscribe, oligosOpenStore\.read\)/)
    // the one state of the plan result is which PCR checks are open (since 30.11.2026); neither the enzyme choice nor the open flag of the oligo section is held in state
    expect(result).not.toMatch(/useState[^\n]*(oligosOpen|EnzymeChoice)/)
    expect(result.match(/useState</g)).toHaveLength(1)
  })
})
