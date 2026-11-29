// One walk of a folder list at a time (29.11.2026): the library index, read at the start of the app, walked the folders beside Quick-open's own walk, and on
// a whole drive Quick-open had its list after 7.7 to 8.3 s instead of 4.2 s. A second call for the same folders in the same order while a walk runs gets that
// walk; another list of folders, or a call after the walk has ended, walks.
import { describe, expect, it, vi } from 'vitest'

const env = vi.hoisted(() => {
  const state = { calls: [] as string[], release: null as null | (() => void) }
  const g = globalThis as Record<string, unknown>
  g.window = {
    seqEditorNative: {
      listFolder: async (dir: string) => {
        state.calls.push(dir)
        await new Promise<void>((r) => (state.release = r))
        return { files: [`${dir.split('/').pop()}.gb`], truncated: false, reason: null }
      },
    },
  }
  return { state }
})
vi.mock('../util/idbStore', async () => {
  const { inMemoryIdbStore } = await import('../util/idbStoreInMemoryForTests')
  return { createIdbStore: () => inMemoryIdbStore(new Map()) }
})

import { listAllFolderFiles } from './quickOpen'

const folder = (name: string) => ({ kind: 'directory' as const, name, __nativePath: `F:/drive/${name}` })
const settle = () => new Promise((r) => setTimeout(r, 0))

describe('one walk of a folder list at a time', () => {
  it('a second call while the walk runs gets that walk; after it ended a call walks again', async () => {
    env.state.calls = []
    const first = listAllFolderFiles([folder('W1')])
    await settle()
    const second = listAllFolderFiles([folder('W1')])
    await settle()
    expect(env.state.calls).toEqual(['F:/drive/W1'])
    env.state.release!()
    expect(await second).toBe(await first)
    expect((await first).files.map((f) => f.rel)).toEqual(['W1.gb'])

    const third = listAllFolderFiles([folder('W1')])
    await settle()
    expect(env.state.calls).toEqual(['F:/drive/W1', 'F:/drive/W1'])
    env.state.release!()
    await third
  })

  it('control: another folder list walks on its own', async () => {
    env.state.calls = []
    void listAllFolderFiles([folder('W2')]) // its listFolder is left waiting
    await settle()
    const other = listAllFolderFiles([folder('W3')])
    await settle()
    expect(env.state.calls).toEqual(['F:/drive/W2', 'F:/drive/W3'])
    env.state.release!() // the listFolder of W3, the last one asked
    expect((await other).files.map((f) => f.rel)).toEqual(['W3.gb'])
  })
})
