// The window of Custom cloning opened from a file (useSavedChoices.ts): the enzyme restriction that the file holds stands over the program's stored one until the user makes the choice in THIS window; the names of
// the oligos are the file's (cloningDocument.ts namesOfWindow): neither the names this PC remembers nor the oligo list this PC has chosen rename anything in the window until the user chooses an oligo list in it;
// opening writes nothing into the stores of the PC; a choice or a name given in the window is remembered as it always was. A window that was not opened from a file follows the stores.
// The real hook is mounted with react-dom on a DOM stand-in (workspace/headlessDomForComponentTests.ts, imported first).
import { mount, settled } from '../../workspace/headlessDomForComponentTests'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { memoryStorage } from '../../enzymes/localStorageMock'
import { loadPrimerNames, primerKey } from './primerNames'
import { cloningTestStates } from './cloningDocumentTestStates'
import type { EnzymeChoiceValue } from './enzymeChoiceModel'
import { useSavedChoices } from './useSavedChoices'

const FILE_KEY = primerKey('ACGTACGTACGTACGTACGTAC')
const OTHER_KEY = primerKey('TTTTTTTTTTTTTTTTTTTTTT')
const saved = { ...cloningTestStates()[0].document, enzymes: ['BsaI', 'AarI'], oligoNames: { [FILE_KEY]: 'fromTheFile' } }
const store = new Map<string, string>()
let seen: ReturnType<typeof useSavedChoices> | null = null
const setStored: ((c: EnzymeChoiceValue) => void) & { calls: EnzymeChoiceValue[] } = Object.assign((c: EnzymeChoiceValue) => void setStored.calls.push(c), { calls: [] as EnzymeChoiceValue[] })

/** What this PC holds: the restriction it stores, the names it remembers, and the names that the oligo list chosen on it gives. */
interface Pc {
  stored: EnzymeChoiceValue
  names: Record<string, string>
  listNames?: ReadonlyMap<string, string>
}
const NONE: ReadonlyMap<string, string> = new Map()

function Probe({ pc }: { pc: Pc }) {
  seen = useSavedChoices(saved, { enzymeChoice: pc.stored, setEnzymeChoice: setStored, names: pc.names, listNames: pc.listNames ?? NONE })
  return null
}
function Empty({ pc }: { pc: Pc }) {
  seen = useSavedChoices(undefined, { enzymeChoice: pc.stored, setEnzymeChoice: setStored, names: pc.names, listNames: pc.listNames ?? NONE })
  return null
}

beforeEach(() => {
  store.clear()
  setStored.calls = []
  seen = null
  vi.stubGlobal('localStorage', memoryStorage(store))
})
afterEach(() => vi.unstubAllGlobals())

describe('the choices a window opened from a file holds', () => {
  it('start from the file: its restriction stands over the stored one, its names are the only names, and nothing is written', async () => {
    const pc: Pc = { stored: ['SapI'], names: { [FILE_KEY]: 'remembered here', [OTHER_KEY]: 'another remembered' } }
    const { unmount } = await mount(<Probe pc={pc} />)
    expect(seen?.enzymeChoice).toEqual(['BsaI', 'AarI'])
    expect(seen?.primerNames).toEqual({ [FILE_KEY]: 'fromTheFile' }) // a name this PC remembers for another oligo renames nothing in it
    expect(seen?.namesGiven).toBe(0)
    expect(setStored.calls).toEqual([])
    expect(store.size).toBe(0)
    await unmount()
  })

  it('the oligo list this PC has chosen renames nothing until the user chooses a list in the window; from then on the chosen list names the oligos it holds', async () => {
    const list = new Map([
      [FILE_KEY, 'oFromTheList'],
      [OTHER_KEY, 'oOtherFromTheList'],
    ])
    const { render, unmount } = await mount(<Probe pc={{ stored: null, names: {}, listNames: list }} />)
    expect(seen?.listNames.size).toBe(0)
    expect(seen?.listChosenHere).toBe(false)
    await settled(() => seen!.chooseListHere())
    await render(<Probe pc={{ stored: null, names: {}, listNames: list }} />)
    expect(seen?.listChosenHere).toBe(true)
    expect(seen?.listNames).toBe(list)
    // the names of the file stay the window's own names, under the list's
    expect(seen?.primerNames).toEqual({ [FILE_KEY]: 'fromTheFile' })
    expect(store.size).toBe(0)
    await unmount()
  })

  it('a restriction chosen in the window is remembered as ever, and from then on the window follows the store', async () => {
    const { render, unmount } = await mount(<Probe pc={{ stored: ['SapI'], names: {} }} />)
    await settled(() => seen!.setEnzymeChoice(['BbsI']))
    expect(setStored.calls).toEqual([['BbsI']])
    // the store now says what was chosen: the window shows the stored restriction, not the file's
    await render(<Probe pc={{ stored: ['BbsI'], names: {} }} />)
    expect(seen?.enzymeChoice).toEqual(['BbsI'])
    // and a restriction of "every candidate" (null) is a choice like any other
    await settled(() => seen!.setEnzymeChoice(null))
    await render(<Probe pc={{ stored: null, names: {} }} />)
    expect(seen?.enzymeChoice).toBeNull()
    await unmount()
  })

  it("an oligo named in the window takes the file's name away, is remembered in the program's store, counts as a name given, and is the window's own name from then on", async () => {
    const { render, unmount } = await mount(<Probe pc={{ stored: null, names: {} }} />)
    expect(seen?.primerNames[FILE_KEY]).toBe('fromTheFile')
    await settled(() => seen!.renamePrimer('ACGTACGTACGTACGTACGTAC', 'givenHere'))
    expect(loadPrimerNames()[FILE_KEY]).toBe('givenHere') // remembered as ever
    expect(seen?.namesGiven).toBe(1)
    expect(seen?.primerNames[FILE_KEY]).toBe('givenHere')
    // what this PC remembers for ANOTHER oligo is still no name in the window
    await render(<Probe pc={{ stored: null, names: { ...loadPrimerNames(), [OTHER_KEY]: 'another remembered' } }} />)
    expect(seen?.primerNames[OTHER_KEY]).toBeUndefined()
    // taking a name away leaves the oligo with none, and neither the file's name nor a remembered one comes back
    await settled(() => seen!.renamePrimer('ACGTACGTACGTACGTACGTAC', ''))
    await render(<Probe pc={{ stored: null, names: { [FILE_KEY]: 'remembered again' } }} />)
    expect(seen?.primerNames[FILE_KEY]).toBeUndefined()
    expect(seen?.namesGiven).toBe(2)
    await unmount()
  })

  it('a window that was opened empty follows the stores exactly as before: the remembered names and the names of the chosen list', async () => {
    const list = new Map([[OTHER_KEY, 'oFromTheList']])
    const { render, unmount } = await mount(<Empty pc={{ stored: ['SapI'], names: { [FILE_KEY]: 'remembered' }, listNames: list }} />)
    expect(seen?.enzymeChoice).toEqual(['SapI'])
    expect(seen?.primerNames).toEqual({ [FILE_KEY]: 'remembered' })
    expect(seen?.listNames).toBe(list)
    await render(<Empty pc={{ stored: null, names: {} }} />)
    expect(seen?.enzymeChoice).toBeNull()
    expect(seen?.primerNames).toEqual({})
    expect(seen?.listNames.size).toBe(0)
    await unmount()
  })
})
