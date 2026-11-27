// The overhang system the Golden Gate window shows is the stored one, not a copy of it (whole-app review, level G, E2): the window kept `useState(getSelectedSystemId)` beside the stored value and
// every choice wrote both. useSystems.ts reads the chosen id from the store on every render and follows the store's announcements. The real hook is mounted with react-dom on the DOM stand-in
// (workspace/headlessDomForComponentTests.ts, imported first) with a localStorage held in memory.
import { mount, settled } from '../../workspace/headlessDomForComponentTests'
// @ts-expect-error -- a plain .mjs script without a declaration file
import * as shim from '../../../dev/whole-app-review/stage1/workspace-windows-and-documents/minimal-dom-shim-for-react-dom.mjs'
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GOLDEN_GATE_SYSTEM, GREENGATE_SYSTEM, SYSTEMS_CHANGED_EVENT, deleteUserSystem, saveUserSystem, setSelectedSystemId, subscribeToSystems } from './overhangSystems'
import { useSystems } from './useSystems'

const dom = shim as { document: { body: { textContent: string } }; window: { _listeners: { type: string }[] } }
const shown = () => dom.document.body.textContent
const listenersOfTheStore = () => dom.window._listeners.filter((l) => l.type === SYSTEMS_CHANGED_EVENT).length

const store = new Map<string, string>()
beforeEach(() => {
  store.clear()
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) })
})
afterEach(() => vi.unstubAllGlobals())

// what the window reads: the chosen id, then the ids of the systems it can choose from
function Probe() {
  const { systems, systemId } = useSystems()
  return <div>{`${systemId} | ${systems.map((s) => s.id).join(',')}`}</div>
}
const mine = { id: 'user-mine', name: 'Mine', enzyme: 'BsaI', overhangs: [{ seq: 'ACCT', name: 'P' }] }

/** The window open for the length of `run`; closed again whatever `run` does, so that a failing check cannot leave it mounted for the next test. */
async function whileOpen(run: (m: Awaited<ReturnType<typeof mount>>) => Promise<void>) {
  const m = await mount(<Probe />)
  try {
    await run(m)
  } finally {
    await m.unmount()
  }
}

describe('the system the window shows', () => {
  it('is the stored choice when the window opens: GreenGate until another is chosen', async () => {
    await whileOpen(async () => {
      expect(shown()).toBe(`${GREENGATE_SYSTEM.id} | ${GREENGATE_SYSTEM.id},${GOLDEN_GATE_SYSTEM.id}`)
    })
    setSelectedSystemId(GOLDEN_GATE_SYSTEM.id)
    await whileOpen(async () => {
      expect(shown()).toBe(`${GOLDEN_GATE_SYSTEM.id} | ${GREENGATE_SYSTEM.id},${GOLDEN_GATE_SYSTEM.id}`)
    })
  })

  it('follows a choice that is written to the store, by whoever writes it', async () => {
    await whileOpen(async () => {
      await settled(() => setSelectedSystemId(GOLDEN_GATE_SYSTEM.id))
      expect(shown()).toBe(`${GOLDEN_GATE_SYSTEM.id} | ${GREENGATE_SYSTEM.id},${GOLDEN_GATE_SYSTEM.id}`)
      await settled(() => setSelectedSystemId(GREENGATE_SYSTEM.id))
      expect(shown()).toMatch(new RegExp(`^${GREENGATE_SYSTEM.id} \\|`))
    })
  })

  it('keeps no copy: a value that changed in the store without any announcement is the one shown at the next render', async () => {
    await whileOpen(async (m) => {
      store.set('seqeditor.overhangSystems.selected.v1', GOLDEN_GATE_SYSTEM.id) // written behind the store's back
      await m.render(<Probe />)
      expect(shown()).toMatch(new RegExp(`^${GOLDEN_GATE_SYSTEM.id} \\|`))
    })
  })

  it('lists a system that is saved and drops one that is deleted, as the store announces them', async () => {
    await whileOpen(async () => {
      await settled(() => saveUserSystem(mine))
      expect(shown()).toBe(`${GREENGATE_SYSTEM.id} | ${GREENGATE_SYSTEM.id},${GOLDEN_GATE_SYSTEM.id},user-mine`)
      await settled(() => setSelectedSystemId('user-mine'))
      expect(shown()).toMatch(/^user-mine \|/)
      await settled(() => deleteUserSystem('user-mine'))
      expect(shown()).toBe(`user-mine | ${GREENGATE_SYSTEM.id},${GOLDEN_GATE_SYSTEM.id}`) // the stored choice is not rewritten: the window falls back to the first system itself
    })
  })
})

describe('subscribeToSystems', () => {
  it('tells its listener about a save, a delete and a choice, and no longer once it was stopped', () => {
    let calls = 0
    const stop = subscribeToSystems(() => calls++)
    saveUserSystem(mine)
    expect(calls).toBe(1)
    setSelectedSystemId(GOLDEN_GATE_SYSTEM.id)
    expect(calls).toBe(2)
    deleteUserSystem(mine.id)
    expect(calls).toBe(3)
    stop()
    setSelectedSystemId(GREENGATE_SYSTEM.id)
    expect(calls).toBe(3)
  })

  it('leaves no listener behind when the window closes', async () => {
    const before = listenersOfTheStore()
    await whileOpen(async () => {
      expect(listenersOfTheStore()).toBeGreaterThan(before)
    })
    expect(listenersOfTheStore()).toBe(before)
  })
})

describe('the window', () => {
  const view = readFileSync(new URL('./GoldenGateView.tsx', import.meta.url), 'utf8')

  it('holds no state of its own for the chosen system and chooses by writing to the store', () => {
    expect(view).toMatch(/const \{ systems, systemId \} = useSystems\(\)/)
    expect(view).not.toMatch(/useState\(getSelectedSystemId\)/)
    expect(view).not.toMatch(/setSystemId/)
    expect(view.match(/setSelectedSystemId\(/g)?.length).toBe(3) // the select, Save, Delete
  })
})
