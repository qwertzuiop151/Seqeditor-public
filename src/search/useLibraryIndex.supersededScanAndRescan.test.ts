// The library index of a folder set that changes or is rescanned: what a scan that was overtaken publishes, and the index of the last COMPLETE scan.
//
// Whole-app review stage 2, Golden Gate window:
//   * ggB-03: a folder removed while a file was being read and parsed, past the 300-ms publish gate: the superseded scan checked its run number at the top of the loop only, so it
//     still published its partial index ("Reading files 2/6", a row of the removed folder) once after the change, and nothing ever cleared it.
//   * gg-08: Rescan replaces the complete index by its growing partial one, so what is built on the index (the Golden Gate assembly: the chosen parts not read yet are gone from it)
//     falls apart until the scan ends. The hook keeps the index of the last complete scan of the SAME folder set as `completeIndex`; a first scan of a set has none.
//
// The REAL useLibraryIndex and useFolderSet are mounted (react-dom on a container that does nothing, as folderChanges.test.ts does) over a native bridge with folders held in memory.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const env = vi.hoisted(() => {
  const idb = new Map<string, unknown>()
  const disk = new Map<string, Record<string, string>>() // folder path -> file name -> text
  // `hold`: file reads wait for it (a slow share). `delayMs`: how long the read of a file takes. `pick`: what the folder picker returns.
  const state = { hold: null as Promise<void> | null, delayMs: null as null | ((name: string) => number), pick: null as string | null }
  const g = globalThis as Record<string, unknown>
  g.window = {
    seqEditorNative: {
      pickFolder: async () => state.pick,
      listFolder: async (dir: string) => ({ files: Object.keys(disk.get(dir)!), truncated: false, reason: null }),
      readFile: async (dir: string, name: string) => {
        if (state.hold) await state.hold
        if (state.delayMs) await new Promise((r) => setTimeout(r, state.delayMs!(name)))
        const text = disk.get(dir)?.[name]
        if (text === undefined) throw new Error(`ENOENT: ${dir}/${name}`)
        return { name, data: new TextEncoder().encode(text).buffer, path: `${dir}/${name}` }
      },
    },
    toastr: { info() {}, warning() {}, error() {}, success() {} },
    HTMLIFrameElement: class {},
  }
  g.IS_REACT_ACT_ENVIRONMENT = true
  return { idb, disk, state }
})
vi.mock('../util/idbStore', async () => {
  const { inMemoryIdbStore } = await import('../util/idbStoreInMemoryForTests')
  return { createIdbStore: () => inMemoryIdbStore(env.idb) }
})
// openFile.ts pulls in the editor store; the index only uses its parser, which lives in parseSequenceFile.ts
vi.mock('../io/openFile', async () => ({ parseSequenceFile: (await import('../io/parseSequenceFile')).parseSequenceFile }))

import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { FOLDERS_KEY } from '../io/quickOpen'
import { useLibraryIndex, type LibraryIndexApi, type LibraryIndexOptions } from './useLibraryIndex'
import { folderSetKey } from './searchIndexCache'
import { putStoredIndex, storedIndexRecords } from './storedLibraryIndexForTests'

const folder = (name: string) => ({ kind: 'directory' as const, name, __nativePath: `F:/plasmids/${name}` })
const genbank = (name: string) =>
  [`LOCUS       ${name.padEnd(16)}      20 bp    DNA     circular SYN 01-JAN-2026`, 'FEATURES             Location/Qualifiers', '     misc_feature    1..10', `                     /label="in ${name}"`, 'ORIGIN', '        1 acgtacgtac gtacgtacgt', '//', ''].join('\n')
const filesOf = (prefix: string, n: number) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`${prefix}${i + 1}.gb`, genbank(`${prefix}${i + 1}`)]))

const fakeDocument = { addEventListener() {}, removeEventListener() {}, nodeType: 9 }
const fakeContainer = () => ({ nodeType: 1, nodeName: 'DIV', tagName: 'DIV', namespaceURI: 'http://www.w3.org/1999/xhtml', ownerDocument: fakeDocument, addEventListener() {}, removeEventListener() {}, removeChild() {}, appendChild() {}, firstChild: null, lastChild: null })
const wait = (ms: number) => act(async () => void (await new Promise((r) => setTimeout(r, ms))))
/** Let React flush every 40 ms (each wait is one act) until `done()` holds: what a scan publishes in between is rendered, not batched into the end of one act. */
async function until(done: () => boolean, limitMs = 5000) {
  const end = Date.now() + limitMs
  while (!done() && Date.now() < end) await wait(40)
}
const mounted: Array<() => Promise<void>> = []

interface Shown {
  /** Record names of the index, or null where there is none. */
  index: string[] | null
  /** Record names of the complete index, or null where there is none. */
  complete: string[] | null
  scanning: boolean
}
/** The window's index: the latest result of the hook and every distinct state it rendered. */
async function openWindow(options?: LibraryIndexOptions): Promise<{ readonly api: LibraryIndexApi; renders: Shown[] }> {
  const box = { api: null as LibraryIndexApi | null }
  const renders: Shown[] = []
  function Probe() {
    const api = (box.api = useLibraryIndex(undefined, options))
    const now: Shown = { index: api.index ? api.index.records.map((r) => r.displayName) : null, complete: api.completeIndex ? api.completeIndex.records.map((r) => r.displayName) : null, scanning: !!api.scanning }
    if (JSON.stringify(renders.at(-1)) !== JSON.stringify(now)) renders.push(now)
    return null
  }
  const root = createRoot(fakeContainer() as unknown as Element)
  await act(async () => root.render(createElement(Probe)))
  mounted.push(() => act(async () => root.unmount()))
  return {
    get api() {
      return box.api!
    },
    renders,
  }
}

beforeEach(() => {
  env.idb.clear()
  env.disk.clear()
  env.state.hold = null
  env.state.delayMs = null
  env.state.pick = null
})
afterEach(async () => {
  env.state.hold = null
  env.state.delayMs = null
  for (const unmount of mounted.splice(0)) await unmount()
})

describe('a scan that was overtaken by a change of the folder set (ggB-03)', () => {
  it('publishes nothing after the change, however far its file had got when the folder was removed', async () => {
    env.disk.set('F:/plasmids/SA', filesOf('pSA', 6))
    env.disk.set('F:/plasmids/SB', filesOf('pSB', 2))
    env.idb.set(FOLDERS_KEY, [folder('SA'), folder('SB')])
    putStoredIndex(env.idb, folderSetKey([folder('SB')]), { records: [{ folderIdx: 0, folderName: 'SB', rel: 'cached-of-SB.gb', displayName: 'cached-of-SB.gb', comments: [], circular: true, length: 4, sequence: 'acgt', features: [] }], failed: [], savedAt: 1 })
    let release!: () => void
    env.state.hold = new Promise<void>((r) => (release = r))
    const w = await openWindow()
    await wait(30)
    expect(w.api.scanning?.total).toBe(8)

    await act(async () => void (await w.api.folderSet.removeFolder(0)))
    expect(w.api.index?.records.map((r) => r.displayName)).toEqual(['cached-of-SB.gb'])
    const before = w.renders.length
    // the file in flight is read and parsed only now, more than 300 ms after the scan began: the moment the scan would publish its partial index
    await wait(350)
    env.state.hold = null
    release()
    await wait(120)
    expect(w.api.scanning).toBeNull()
    expect(w.api.index?.records.map((r) => r.displayName)).toEqual(['cached-of-SB.gb'])
    expect(w.renders.slice(before).filter((r) => r.scanning || r.index?.some((n) => n.startsWith('pSA')))).toEqual([])
  })
})

describe('the index of the last complete scan (gg-08)', () => {
  it('stays while a rescan publishes its growing partial index, and is the new index when the scan ends', async () => {
    env.disk.set('F:/plasmids/RC', filesOf('pRC', 6))
    env.idb.set(FOLDERS_KEY, [folder('RC')])
    const w = await openWindow()
    await wait(80)
    const all = ['pRC1.gb', 'pRC2.gb', 'pRC3.gb', 'pRC4.gb', 'pRC5.gb', 'pRC6.gb']
    expect(w.api.scanning).toBeNull()
    expect(w.api.index?.records.map((r) => r.displayName)).toEqual(all)
    expect(w.api.completeIndex).toBe(w.api.index) // the scan that has just ended is the complete one

    // the files are read one after the other, 130 ms apart: the scan passes the 300-ms gate and publishes a partial index in the middle
    env.state.delayMs = (name) => (Number(name.match(/(\d+)\.gb$/)![1]) - 1) * 130
    const before = w.renders.length
    let finished = false
    await act(async () => void void w.api.rescan().then(() => (finished = true)))
    await until(() => finished)
    await wait(40)
    const during = w.renders.slice(before).filter((r) => r.scanning)
    const partial = during.filter((r) => r.index && r.index.length < all.length)
    expect(partial.length).toBeGreaterThan(0) // the partial index was published, so the check below is about something
    expect(during.every((r) => r.complete?.join() === all.join())).toBe(true) // and the complete one was there all the time
    expect(w.api.scanning).toBeNull()
    expect(w.api.index?.records.map((r) => r.displayName)).toEqual(all)
    expect(w.api.completeIndex).toBe(w.api.index)
  })

  it('belongs to its folder set: a first scan of a changed set has none, and the new set gets its own at the end', async () => {
    env.disk.set('F:/plasmids/CC', filesOf('pCC', 3))
    env.disk.set('F:/plasmids/CD', filesOf('pCD', 3))
    env.idb.set(FOLDERS_KEY, [folder('CC'), folder('CD')])
    const w = await openWindow()
    await wait(80)
    expect(w.api.completeIndex?.records).toHaveLength(6)

    env.state.delayMs = (name) => (Number(name.match(/(\d+)\.gb$/)![1]) - 1) * 130
    const before = w.renders.length
    let finished = false
    await act(async () => void void w.api.folderSet.removeFolder(1).then(() => (finished = true)))
    await until(() => finished)
    await wait(40)
    const scan = w.renders.slice(before).filter((r) => r.scanning)
    expect(scan.length).toBeGreaterThan(0)
    // while the first scan of the changed set runs, the complete index of the old set is not offered
    expect(scan.some((r) => r.complete?.some((n) => n.startsWith('pCD')))).toBe(false)
    expect(scan.every((r) => r.complete === null)).toBe(true)
    expect(w.api.scanning).toBeNull()
    expect(w.api.completeIndex?.records.map((r) => r.displayName)).toEqual(['pCC1.gb', 'pCC2.gb', 'pCC3.gb'])
  })

  it('is the stored index where the stored index is what the set was opened with', async () => {
    env.disk.set('F:/plasmids/CS', filesOf('pCS', 2))
    env.idb.set(FOLDERS_KEY, [folder('CS')])
    putStoredIndex(env.idb, folderSetKey([folder('CS')]), { records: [{ folderIdx: 0, folderName: 'CS', rel: 'stored.gb', displayName: 'stored.gb', comments: [], circular: true, length: 4, sequence: 'acgt', features: [] }], failed: [], savedAt: 1 })
    const w = await openWindow()
    await wait(80)
    expect(w.api.index?.records.map((r) => r.displayName)).toEqual(['stored.gb'])
    expect(w.api.completeIndex).toBe(w.api.index)
  })
})

describe('a window that reads the stored index again when it opens (ggB-01)', () => {
  const stored = (folderName: string) => ({ records: [{ folderIdx: 0, folderName, rel: 'stored.gb', displayName: 'stored.gb', comments: [], circular: true, length: 4, sequence: 'acgt', features: [] }], failed: [], savedAt: 1 })

  it('shows the stored index at once, keeps it as the complete one while the files are read, and ends on what the files are now', async () => {
    env.disk.set('F:/plasmids/RA', filesOf('pRA', 3))
    env.idb.set(FOLDERS_KEY, [folder('RA')])
    putStoredIndex(env.idb, folderSetKey([folder('RA')]), stored('RA'))
    let release!: () => void
    env.state.hold = new Promise<void>((r) => (release = r))
    const w = await openWindow({ rescanStoredIndex: true })
    await wait(60)
    // the files are being read (held), and the stored index is both on show and the complete one
    expect(w.api.scanning).toEqual({ done: 0, total: 3 })
    expect(w.api.index?.records.map((r) => r.displayName)).toEqual(['stored.gb'])
    expect(w.api.completeIndex?.records.map((r) => r.displayName)).toEqual(['stored.gb'])

    env.state.hold = null
    release()
    await wait(120)
    expect(w.api.scanning).toBeNull()
    expect(w.api.index?.records.map((r) => r.displayName)).toEqual(['pRA1.gb', 'pRA2.gb', 'pRA3.gb'])
    expect(w.api.completeIndex).toBe(w.api.index)
    // and the index that is stored for the next opening is the new one
    expect(storedIndexRecords(env.idb, folderSetKey([folder('RA')]))!.map((r) => r.displayName)).toEqual(['pRA1.gb', 'pRA2.gb', 'pRA3.gb'])
  })

  it('reads again after a folder was added to a set that has a stored index', async () => {
    env.disk.set('F:/plasmids/RB', filesOf('pRB', 2))
    env.disk.set('F:/plasmids/RC2', filesOf('pRC2x', 2))
    env.idb.set(FOLDERS_KEY, [folder('RB')])
    putStoredIndex(env.idb, folderSetKey([folder('RB')]), stored('RB'))
    putStoredIndex(env.idb, folderSetKey([folder('RB'), folder('RC2')]), stored('RC2'))
    const w = await openWindow({ rescanStoredIndex: true })
    await wait(100)
    expect(w.api.index?.records.map((r) => r.displayName)).toEqual(['pRB1.gb', 'pRB2.gb'])

    env.state.pick = 'F:/plasmids/RC2'
    await act(async () => void (await w.api.folderSet.addFolder()))
    await wait(120)
    expect(w.api.index?.records.map((r) => r.displayName)).toEqual(['pRB1.gb', 'pRB2.gb', 'pRC2x1.gb', 'pRC2x2.gb'])
  })

  it('control: without the option the stored index stands and no file is read', async () => {
    env.disk.set('F:/plasmids/RD', filesOf('pRD', 3))
    env.idb.set(FOLDERS_KEY, [folder('RD')])
    putStoredIndex(env.idb, folderSetKey([folder('RD')]), stored('RD'))
    env.state.hold = new Promise<void>(() => undefined) // a read would never end: it would show as a scan that stays
    const w = await openWindow()
    await wait(80)
    expect(w.api.scanning).toBeNull()
    expect(w.api.index?.records.map((r) => r.displayName)).toEqual(['stored.gb'])
  })
})
