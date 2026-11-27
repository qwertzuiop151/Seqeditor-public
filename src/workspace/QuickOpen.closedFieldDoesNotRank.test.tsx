// A Quick-open field whose list is closed ranks nothing.
//
// Whole-app review 22.11.2026 (workspace-bars-and-dialogs-07). The field asked the provider for its rows on every
// render, before it looked whether its list was shown at all, and it re-renders with every render of the Workspace
// (a typed base, a window being resized): the whole folder list was filtered and sorted each time, in both fields.
//
// The REAL QuickOpen field is mounted inside the real provider, with react-dom on the review's DOM stand-in (no
// jsdom in this repo, no window may open). The stand-in has to be imported BEFORE react-dom.
// @ts-expect-error -- a plain .mjs script without a declaration file
import * as shim from '../../dev/whole-app-review/stage1/workspace-windows-and-documents/minimal-dom-shim-for-react-dom.mjs'
import { afterEach, describe, expect, it, vi } from 'vitest'

interface ShimNode {
  tagName?: string
  childNodes?: ShimNode[]
  getAttribute(name: string): string | null
  appendChild(child: ShimNode): ShimNode
  removeChild(child: ShimNode): ShimNode
}
const { fire, document: doc, window: win } = shim as {
  fire(target: unknown, type: string, props?: Record<string, unknown>): unknown
  document: ShimNode & { body: ShimNode; createElement(tag: string): ShimNode }
  window: Record<string, unknown>
}

const env = vi.hoisted(() => {
  const idb = new Map<string, unknown>()
  ;(globalThis as Record<string, unknown>).localStorage = { getItem: () => null, setItem() {}, removeItem() {} }
  return { idb }
})
vi.mock('../util/idbStore', () => ({
  createIdbStore: () => ({
    get: async (k: string) => env.idb.get(k),
    set: async (k: string, v: unknown) => void env.idb.set(k, v),
    delete: async (k: string) => void env.idb.delete(k),
  }),
}))
// the real ranker, counted
vi.mock('../io/quickOpen', async (original) => {
  const actual = await original<typeof import('../io/quickOpen')>()
  return { ...actual, matchFolderFiles: vi.fn(actual.matchFolderFiles) }
})

import { act, useState, type ReactElement } from 'react'
import { createRoot } from 'react-dom/client'
import { FOLDERS_KEY, matchFolderFiles } from '../io/quickOpen'
import QuickOpen, { QuickOpenProvider } from './QuickOpen'

const FILES = Array.from({ length: 1500 }, (_, i) => `pDC${i}.gb`)
Object.assign(win, {
  seqEditorNative: {
    pickFolder: async () => null,
    listFolder: async () => ({ files: FILES, truncated: false, reason: null }),
    readFile: async () => {
      throw new Error('not read in this test')
    },
  },
  toastr: { info() {}, warning() {}, error() {}, success() {} },
})

let rerender: () => void = () => {}
function App(): ReactElement {
  const [, setTick] = useState(0)
  rerender = () => setTick((n) => n + 1)
  return (
    <QuickOpenProvider onOpen={() => {}}>
      <QuickOpen />
      <QuickOpen variant="hero" />
    </QuickOpenProvider>
  )
}
const settle = (ms = 20) => act(async () => void (await new Promise((r) => setTimeout(r, ms))))
/** Every element under `node` with this tag, in document order. */
function byTag(node: ShimNode, tag: string, out: ShimNode[] = []): ShimNode[] {
  if (node.tagName === tag) out.push(node)
  for (const c of node.childNodes ?? []) byTag(c, tag, out)
  return out
}

afterEach(() => vi.restoreAllMocks())

describe('the two Quick-open fields', () => {
  it('rank nothing while their lists are closed, however often the app renders; an open list ranks once', async () => {
    env.idb.set(FOLDERS_KEY, [{ kind: 'directory', name: 'Big', __nativePath: 'F:/plasmids/Big' }])
    const container = doc.createElement('div')
    doc.body.appendChild(container)
    const root = createRoot(container as unknown as Element)
    try {
      await act(async () => root.render(<App />))
      await settle() // the folder is walked: 1500 files are known
      const inputs = byTag(container, 'INPUT')
      expect(inputs).toHaveLength(2)

      for (let i = 0; i < 5; i++) await act(async () => rerender())
      expect(vi.mocked(matchFolderFiles)).not.toHaveBeenCalled()

      // the top-bar field is clicked: its list opens and shows 12 rows, ranked once
      await act(async () => void fire(inputs[0], 'click'))
      expect(byTag(container, 'DIV').filter((d) => d.getAttribute('role') === 'option')).toHaveLength(12)
      const ranked = vi.mocked(matchFolderFiles).mock.calls.length
      expect(ranked).toBe(1)
      for (let i = 0; i < 5; i++) await act(async () => rerender())
      expect(vi.mocked(matchFolderFiles).mock.calls.length).toBe(ranked)
    } finally {
      await act(async () => root.unmount())
      doc.body.removeChild(container)
    }
  })
})
