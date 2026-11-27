// Quick-open says why a listed file could not be opened; "no longer in the folder" only when the re-walk no longer lists it.
//
// Whole-app review packet 3, io-folders-quickopen-diagnostics-15/-16: a file over the size limit (a sequencing run in the plasmid folder),
// a locked file or one without permission was re-walked, still listed, failed again, and was reported as "<name> is no longer in the
// folder; the list was updated." / "File moved or renamed" (the message names the condition that was tested).
//
// The REAL QuickOpenProvider is mounted (react-dom on a container that does nothing) over a native bridge with folders in memory.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const env = vi.hoisted(() => {
  const idb = new Map<string, unknown>()
  const disk = new Map<string, string[]>()
  const unreadable = new Map<string, string>() // path -> the error the main process throws for it
  const toasts: string[] = []
  const g = globalThis as Record<string, unknown>
  const toast = (kind: string) => (msg: string, title: string) => void toasts.push(`${kind}|${title}|${msg}`)
  g.localStorage = { getItem: () => null, setItem() {}, removeItem() {} }
  g.window = {
    seqEditorNative: {
      pickFolder: async () => null,
      listFolder: async (dir: string) => ({ files: disk.get(dir) ?? [], truncated: false, reason: null }),
      readFile: async (dir: string, name: string) => {
        const path = `${dir}/${name}`
        const err = unreadable.get(path)
        if (err) throw new Error(`Error invoking remote method 'quickopen:readFile': Error: ${err}`)
        if (!disk.get(dir)?.includes(name)) throw new Error(`Error invoking remote method 'quickopen:readFile': Error: ENOENT: no such file or directory, stat '${path}'`)
        return { name, data: new TextEncoder().encode(path).buffer, path }
      },
    },
    toastr: { info: toast('info'), warning: toast('warning'), error: toast('error'), success: toast('success') },
    HTMLIFrameElement: class {},
  }
  g.IS_REACT_ACT_ENVIRONMENT = true
  return { idb, disk, unreadable, toasts }
})
vi.mock('../util/idbStore', () => ({
  createIdbStore: () => ({
    get: async (k: string) => env.idb.get(k),
    set: async (k: string, v: unknown) => void env.idb.set(k, v),
    delete: async (k: string) => void env.idb.delete(k),
  }),
}))

import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { FOLDERS_KEY } from '../io/quickOpen'
import { QuickOpenProvider, useQuickOpenApi } from './QuickOpen'

type Api = NonNullable<ReturnType<typeof useQuickOpenApi>>
const DIR = 'F:/plasmids/Lab'
const fakeDocument = { addEventListener() {}, removeEventListener() {}, nodeType: 9 }
const fakeContainer = () => ({ nodeType: 1, nodeName: 'DIV', tagName: 'DIV', namespaceURI: 'http://www.w3.org/1999/xhtml', ownerDocument: fakeDocument, addEventListener() {}, removeEventListener() {}, removeChild() {}, appendChild() {}, firstChild: null, lastChild: null })
const settle = (ms = 20) => act(async () => void (await new Promise((r) => setTimeout(r, ms))))
const opened: string[] = []
const unmounts: Array<() => Promise<void>> = []

async function startApp(): Promise<{ readonly api: Api }> {
  const box = { api: null as Api | null }
  function Probe() {
    box.api = useQuickOpenApi()
    return null
  }
  const root = createRoot(fakeContainer() as unknown as Element)
  await act(async () => root.render(createElement(QuickOpenProvider, { onOpen: (file: File) => void opened.push(file.name), children: createElement(Probe) })))
  await settle()
  unmounts.push(() => act(async () => root.unmount()))
  return {
    get api() {
      return box.api!
    },
  }
}
async function openByName(app: { readonly api: Api }, name: string): Promise<boolean> {
  const m = app.api.files.find((f) => f.rel === name)!
  env.toasts.length = 0
  let ok = false
  await act(async () => void (ok = await app.api.openMatch(m)))
  await settle()
  return ok
}

beforeEach(() => {
  env.idb.clear()
  env.disk.clear()
  env.unreadable.clear()
  opened.length = 0
  env.disk.set(DIR, ['big_run.fastq', 'locked.gb', 'ok.gb', 'gone.gb'])
  env.idb.set(FOLDERS_KEY, [{ kind: 'directory', name: 'Lab', __nativePath: DIR }])
})
afterEach(async () => {
  for (const u of unmounts.splice(0)) await u()
})

describe('Quick-open: a listed file that cannot be read', () => {
  it('too large: the size reason is shown, not "moved or renamed"', async () => {
    env.unreadable.set(`${DIR}/big_run.fastq`, 'File is 65 MB, too large to open (limit 64 MB).')
    const app = await startApp()
    expect(await openByName(app, 'big_run.fastq')).toBe(false)
    expect(env.toasts).toEqual(['error|Open failed|big_run.fastq: File is 65 MB, too large to open (limit 64 MB).'])
  })

  it('locked by another program: the shortened system reason names the file', async () => {
    env.unreadable.set(`${DIR}/locked.gb`, `EBUSY: resource busy or locked, open '${DIR}/locked.gb'`)
    const app = await startApp()
    expect(await openByName(app, 'locked.gb')).toBe(false)
    expect(env.toasts).toEqual([`error|Open failed|${DIR}/locked.gb is held by another program.`])
  })

  it('control: a file that really vanished is reported as no longer in the folder', async () => {
    const app = await startApp()
    env.disk.set(DIR, ['big_run.fastq', 'locked.gb', 'ok.gb'])
    expect(await openByName(app, 'gone.gb')).toBe(false)
    expect(env.toasts).toEqual(['warning|File moved or renamed|“gone.gb” is no longer in the folder; the list was updated.'])
  })

  it('control: a readable file opens without a message', async () => {
    const app = await startApp()
    expect(await openByName(app, 'ok.gb')).toBe(true)
    expect(opened).toEqual(['ok.gb'])
    expect(env.toasts).toEqual([])
  })
})
