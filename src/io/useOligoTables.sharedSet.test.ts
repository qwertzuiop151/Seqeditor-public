// The oligo lists are ONE set for every window, and a change is applied to the set as it is at that moment.
//
// Whole-app review 22.11.2026 (io-oligo-lists-and-primer-annotation-03 and -05, workspace-bars-and-dialogs-01 and -02).
// Each window (Annotate primers, PCR, Custom cloning) kept its own copy of the set and wrote the whole copy back:
//   * a list switched off or removed in one window was still shown and searched in another, and that window's next
//     change switched it on again or brought it back; a list added in one window was dropped by the other;
//   * a switch, removal or add made while the lists were still being read threw the read away, and every file list
//     stayed at 0 oligos without a reason until the app got the focus back;
//   * Rescan, Add folder and Add table committed the set as it was when the button was clicked.
//
// The REAL hook is mounted here with react-dom on a container that does nothing (the hook renders nothing), the way the
// review's harness did. The desktop app is stood in for by: localStorage, window.seqEditorNative.readFile over files held
// in memory (with a gate that holds reads, as a slow share does), window focus events and toastr.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const env = vi.hoisted(() => {
  const stored = new Map<string, string>()
  const files = new Map<string, string>()
  const focusListeners = new Set<() => void>()
  const state = { hold: null as Promise<void> | null, reads: 0 }
  const g = globalThis as Record<string, unknown>
  g.localStorage = { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => void stored.set(k, String(v)), removeItem: (k: string) => void stored.delete(k) }
  g.window = {
    seqEditorNative: {
      readFile: async (dir: string, name: string) => {
        state.reads++
        if (state.hold) await state.hold
        const path = `${dir}/${name}`
        const text = files.get(path)
        if (text === undefined) throw new Error(`ENOENT: no such file, open '${path}'`)
        return { name, data: new TextEncoder().encode(text).buffer, path }
      },
    },
    addEventListener: (type: string, f: () => void) => void (type === 'focus' && focusListeners.add(f)),
    removeEventListener: (type: string, f: () => void) => void (type === 'focus' && focusListeners.delete(f)),
    toastr: { info() {}, warning() {}, error() {}, success() {} },
    HTMLIFrameElement: class {}, // react-dom asks `instanceof window.HTMLIFrameElement` when it commits
  }
  g.IS_REACT_ACT_ENVIRONMENT = true
  return { stored, files, focusListeners, state }
})

import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { useOligoTables, type OligoTablesApi } from './useOligoTables'
import { loadStoredOligoTables, saveStoredOligoTables, type StoredOligoTable } from './oligoTableStore'
import { forgetParsedLists } from './oligoSources'

const DIR = 'D:/lists'
const csv = (rows: [string, string][]) => `Oligo Name,Sequence\n${rows.map(([n, s]) => `${n},${s}`).join('\n')}\n`
const LISTS: Record<string, [string, string][]> = {
  'A.csv': [['a1', 'ACGTACGTACGTACGTAAAA'], ['a2', 'ACGTACGTACGTACGTCCCC']],
  'B.csv': [['b1', 'TTGCATGCATGCATGCAAAA']],
  'N.csv': [['n1', 'GGCCTTAAGGCCTTAAGGCC']],
}
const source = (name: string): StoredOligoTable => ({ name, path: `${DIR}/${name}`, parse: { oligos: [], skipped: 0 }, active: true })

/** Reads wait until the returned function is called. */
function holdReads(): () => void {
  let release!: () => void
  env.state.hold = new Promise<void>((r) => (release = r))
  return () => {
    env.state.hold = null
    release()
  }
}

const fakeDocument = { addEventListener() {}, removeEventListener() {}, nodeType: 9 }
const fakeContainer = () => ({ nodeType: 1, nodeName: 'DIV', tagName: 'DIV', namespaceURI: 'http://www.w3.org/1999/xhtml', ownerDocument: fakeDocument, addEventListener() {}, removeEventListener() {}, removeChild() {}, appendChild() {}, firstChild: null, lastChild: null })

const mounted: Array<() => Promise<void>> = []
/** One window that shows the lists: the latest result of its hook. */
async function openWindow(): Promise<{ readonly api: OligoTablesApi }> {
  const box = { api: null as OligoTablesApi | null }
  function Probe() {
    box.api = useOligoTables(true)
    return null
  }
  const root = createRoot(fakeContainer() as unknown as Element)
  await act(async () => root.render(createElement(Probe)))
  mounted.push(() => act(async () => root.unmount()))
  return {
    get api() {
      return box.api!
    },
  }
}
const settle = (ms = 20) => act(async () => void (await new Promise((r) => setTimeout(r, ms))))
const shown = (api: OligoTablesApi) => api.tables.map((t) => `${t.name}[${t.active === false ? 'off' : 'on'}:${t.parse.oligos.length}${t.readError ? ' unreadable' : ''}]`).join(' ')
const storedSet = () => loadStoredOligoTables().map((t) => `${t.name}[${t.active === false ? 'off' : 'on'}]`).join(' ')

beforeEach(() => {
  env.stored.clear()
  env.files.clear()
  env.state.hold = null
  forgetParsedLists()
  for (const [name, rows] of Object.entries(LISTS)) env.files.set(`${DIR}/${name}`, csv(rows))
  saveStoredOligoTables([source('A.csv'), source('B.csv')])
})
afterEach(async () => {
  env.state.hold = null
  for (const unmount of mounted.splice(0)) await unmount()
})

describe('two windows show and change one set', () => {
  it('a list switched off in one window is off in the other at once, and stays off through the other window\'s next change', async () => {
    const pcr = await openWindow()
    const cloning = await openWindow()
    await settle()
    expect(shown(cloning.api)).toBe('A.csv[on:2] B.csv[on:1]')

    await act(async () => pcr.api.toggleTable('A.csv'))
    expect(shown(cloning.api)).toBe('A.csv[off:2] B.csv[on:1]')
    expect(cloning.api.merged.oligos.map((o) => o.name)).toEqual(['b1'])

    await act(async () => cloning.api.toggleTable('B.csv'))
    expect(storedSet()).toBe('A.csv[off] B.csv[off]')
    expect(shown(pcr.api)).toBe('A.csv[off:2] B.csv[off:1]')
  })

  it('a list removed in one window does not come back with the other window\'s next change', async () => {
    const pcr = await openWindow()
    const annotate = await openWindow()
    await settle()
    await act(async () => annotate.api.removeTable('A.csv'))
    expect(shown(pcr.api)).toBe('B.csv[on:1]')
    await act(async () => pcr.api.toggleTable('B.csv'))
    expect(storedSet()).toBe('B.csv[off]')
  })

  it('a list added in one window is in the other, with its oligos, and survives the other window\'s next change', async () => {
    const pcr = await openWindow()
    const annotate = await openWindow()
    await settle()
    const file = Object.assign(new File([csv(LISTS['N.csv'])], 'N.csv'), { __srcPath: `${DIR}/N.csv` })
    await act(async () => annotate.api.addFiles([file]))
    expect(shown(pcr.api)).toBe('A.csv[on:2] B.csv[on:1] N.csv[on:1]')
    await act(async () => pcr.api.toggleTable('A.csv'))
    expect(storedSet()).toBe('A.csv[off] B.csv[on] N.csv[on]')
  })
})

describe('a change made while the lists are being read', () => {
  it('a switch during the first read: the lists hold their oligos when the read has landed', async () => {
    const release = holdReads()
    const w = await openWindow()
    await settle()
    expect(w.api.reading).toBe(true)
    await act(async () => w.api.toggleTable('B.csv'))
    release()
    await settle(40)
    expect(w.api.reading).toBe(false)
    expect(shown(w.api)).toBe('A.csv[on:2] B.csv[off:1]')
    expect(w.api.merged.oligos).toHaveLength(2)
    expect(storedSet()).toBe('A.csv[on] B.csv[off]')
  })

  it('a list added during the first read: the lists that were there hold their oligos when the read has landed', async () => {
    const release = holdReads()
    const w = await openWindow()
    await settle()
    const file = Object.assign(new File([csv(LISTS['N.csv'])], 'N.csv'), { __srcPath: `${DIR}/N.csv` })
    await act(async () => w.api.addFiles([file]))
    release()
    await settle(40)
    expect(w.api.reading).toBe(false)
    expect(shown(w.api)).toBe('A.csv[on:2] B.csv[on:1] N.csv[on:1]')
  })

  it('a list switched off while Rescan runs stays off, and a list removed while it runs stays removed', async () => {
    const w = await openWindow()
    await settle()
    const release = holdReads()
    let rescan!: Promise<void>
    await act(async () => void (rescan = w.api.rescan()))
    await settle()
    expect(w.api.busy).toBe(true)
    await act(async () => w.api.toggleTable('B.csv'))
    release()
    await act(async () => rescan)
    expect(storedSet()).toBe('A.csv[on] B.csv[off]')
    expect(shown(w.api)).toBe('A.csv[on:2] B.csv[off:1]')

    const again = holdReads()
    await act(async () => void (rescan = w.api.rescan()))
    await settle()
    await act(async () => w.api.removeTable('A.csv'))
    again()
    await act(async () => rescan)
    expect(storedSet()).toBe('B.csv[off]')
  })

  it('control: without a change the read ends with the oligos read, and Rescan keeps the switches', async () => {
    const w = await openWindow()
    await settle()
    expect(shown(w.api)).toBe('A.csv[on:2] B.csv[on:1]')
    await act(async () => w.api.rescan())
    expect(storedSet()).toBe('A.csv[on] B.csv[on]')
  })
})

describe('the file stays the truth', () => {
  it('a file that can no longer be read gives no oligos and the reason in every window, at the next read', async () => {
    const a = await openWindow()
    const b = await openWindow()
    await settle()
    env.files.delete(`${DIR}/A.csv`)
    await act(async () => void (await a.api.refreshFiles()))
    expect(shown(a.api)).toBe('A.csv[on:0 unreadable] B.csv[on:1]')
    expect(shown(b.api)).toBe('A.csv[on:0 unreadable] B.csv[on:1]')
  })

  it('refreshFiles resolves to the set as the files hold it now', async () => {
    const w = await openWindow()
    await settle()
    env.files.set(`${DIR}/B.csv`, csv([...LISTS['B.csv'], ['b2', 'TTGCATGCATGCATGCCCCC']]))
    let set: StoredOligoTable[] = []
    await act(async () => void (set = await w.api.refreshFiles()))
    expect(set.map((t) => `${t.name}:${t.parse.oligos.length}`)).toEqual(['A.csv:2', 'B.csv:2'])
  })
})
