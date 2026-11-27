// The library index reads only sequence files: a saved alignment or design in a construct folder is not a construct.
//
// Whole-app review packet 3, search-reads-designer-21 (and io-sequence-files-05): the walk lists everything the app can open, and every
// listed file went to parseSequenceFile, which read the JSON of a .seqaln as bases: the alignment was counted as indexed and gave
// sequence hits at positions that refer to nothing. A GenBank record without bases is now unreadable (io-sequence-files-10) and counted
// as such, not stored as a 0 bp construct.
//
// The REAL useLibraryIndex is mounted (react-dom on a container that does nothing) over a native bridge with folders held in memory.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const env = vi.hoisted(() => {
  const idb = new Map<string, unknown>()
  const disk = new Map<string, Record<string, string>>()
  const g = globalThis as Record<string, unknown>
  g.window = {
    seqEditorNative: {
      pickFolder: async () => null,
      listFolder: async (dir: string) => ({ files: Object.keys(disk.get(dir)!), truncated: false, reason: null }),
      readFile: async (dir: string, name: string) => {
        const text = disk.get(dir)?.[name]
        if (text === undefined) throw new Error(`ENOENT: ${dir}/${name}`)
        return { name, data: new TextEncoder().encode(text).buffer, path: `${dir}/${name}` }
      },
    },
    toastr: { info() {}, warning() {}, error() {}, success() {} },
    HTMLIFrameElement: class {},
  }
  g.IS_REACT_ACT_ENVIRONMENT = true
  return { idb, disk }
})
vi.mock('../util/idbStore', () => ({
  createIdbStore: () => ({
    get: async (k: string) => env.idb.get(k),
    set: async (k: string, v: unknown) => void env.idb.set(k, v),
    delete: async (k: string) => void env.idb.delete(k),
  }),
}))
vi.mock('../io/openFile', async () => ({ parseSequenceFile: (await import('../io/parseSequenceFile')).parseSequenceFile }))

import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { FOLDERS_KEY } from '../io/quickOpen'
import { useLibraryIndex, type LibraryIndexApi } from './useLibraryIndex'
import { searchLibrary } from './librarySearch'

const folder = (name: string) => ({ kind: 'directory' as const, name, __nativePath: `F:/plasmids/${name}` })
const OLIGO = 'GATTACAGATTACAGGCCTA'
const genbank = (name: string, bases: string) => {
  const lines: string[] = []
  for (let i = 0; i < bases.length; i += 60) lines.push(String(i + 1).padStart(9) + ' ' + bases.slice(i, i + 60).match(/.{1,10}/g)!.join(' '))
  return [`LOCUS       ${name.padEnd(16)} ${String(bases.length).padStart(6)} bp    DNA     circular SYN 01-JAN-2026`, 'FEATURES             Location/Qualifiers', '     misc_feature    1..10', '                     /label="x"', 'ORIGIN', ...lines, '//', ''].join('\n')
}
const CON = ['LOCUS       con01   5000 bp    DNA     linear   CON 01-JAN-2026', 'FEATURES             Location/Qualifiers', '     source          1..5000', 'CONTIG      join(AB000001.1:1..5000)', '//', ''].join('\n')

const fakeDocument = { addEventListener() {}, removeEventListener() {}, nodeType: 9 }
const fakeContainer = () => ({ nodeType: 1, nodeName: 'DIV', tagName: 'DIV', namespaceURI: 'http://www.w3.org/1999/xhtml', ownerDocument: fakeDocument, addEventListener() {}, removeEventListener() {}, removeChild() {}, appendChild() {}, firstChild: null, lastChild: null })
const settle = (ms = 40) => act(async () => void (await new Promise((r) => setTimeout(r, ms))))
const mounted: Array<() => Promise<void>> = []

async function openSearchWindow(): Promise<{ readonly api: LibraryIndexApi }> {
  const box = { api: null as LibraryIndexApi | null }
  function Probe() {
    box.api = useLibraryIndex()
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

beforeEach(() => {
  env.idb.clear()
  env.disk.clear()
})
afterEach(async () => {
  for (const unmount of mounted.splice(0)) await unmount()
})

describe('a construct folder with a saved alignment and a design in it', () => {
  it('indexes the construct only; the alignment and the design are not records and not unreadable files', async () => {
    const seqaln = JSON.stringify({ format: 'seqeditor-alignment', version: 1, reference: { name: 'ref', sequence: `ACGT${OLIGO}ACGT` }, reads: [{ name: 'r1', sequence: OLIGO }] })
    env.disk.set('F:/plasmids/A', {
      'pX.gb': genbank('pX', `${'ACGT'.repeat(8)}${OLIGO}${'TTGA'.repeat(8)}`),
      'run1.seqaln': seqaln,
      'my.seqdesign': JSON.stringify({ format: 'seqdesign', version: 1, boxes: [] }),
    })
    env.idb.set(FOLDERS_KEY, [folder('A')])
    const w = await openSearchWindow()
    await settle()
    await settle()
    expect(w.api.index?.records.map((r) => r.rel)).toEqual(['pX.gb'])
    expect(w.api.index?.failed).toEqual([])
    expect(searchLibrary(w.api.index!.records, { mode: 'sequence', text: OLIGO }).map((f) => f.record.rel)).toEqual(['pX.gb'])
  })

  it('a GenBank record without bases is counted as unreadable, not indexed as 0 bp', async () => {
    // another folder than above: the index cache keeps the last index per folder set in memory for the session
    env.disk.set('F:/plasmids/B', { 'pX.gb': genbank('pX', 'ACGT'.repeat(20)), 'con01.gb': CON })
    env.idb.set(FOLDERS_KEY, [folder('B')])
    const w = await openSearchWindow()
    await settle()
    await settle()
    expect(w.api.index?.records.map((r) => r.rel)).toEqual(['pX.gb'])
    expect(w.api.index?.failed).toEqual(['con01.gb'])
  })
})
