// The save of a binary file the program wrote (io/saveBytesNatively.ts): the same messages for every kind of file (the pipetting sheet of Modular cloning, the slide of the Linear map), the dialog asked for the
// extension of the file, a cancelled dialog silent, a failed write said with its reason and the earlier "Saved" taken away first (whole-app review 22.11.2026, finding tools-misc-electron-main-scripts-18).
import { describe, expect, it } from 'vitest'
import { saveBytesNatively, type BytesSaveBridge } from './saveBytesNatively'

const bytes = new Uint8Array([0x50, 0x4b, 3, 4])
const path = 'C:\\sheets\\Assembly of 7 parts pipetting sheet.xlsx'

function window(bridge: BytesSaveBridge) {
  const said: string[] = []
  return { save: () => saveBytesNatively(bridge, bytes, 'Assembly of 7 parts pipetting sheet.xlsx', 'xlsx', (m) => said.push(m)), said }
}

describe('saving a spreadsheet', () => {
  it('asks the dialog for the extension of the file and says where the file is', async () => {
    const asked: (string[] | undefined)[] = []
    const w = window({ saveDialog: async (_name, exts) => (asked.push(exts), path), writeFileBytes: async () => ({ written: true }) })
    await w.save()
    expect(asked).toEqual([['xlsx']])
    expect(w.said).toEqual(['', `Saved: ${path}`])
  })

  it('writes the bytes it was given to the place the user chose', async () => {
    const wrote: { path: string; bytes: Uint8Array }[] = []
    const w = window({ saveDialog: async () => path, writeFileBytes: async (p, b) => (wrote.push({ path: p, bytes: b }), { written: true }) })
    await w.save()
    expect(wrote).toEqual([{ path, bytes }])
  })

  it('says nothing and writes nothing where the dialog is cancelled', async () => {
    let writes = 0
    const w = window({ saveDialog: async () => null, writeFileBytes: async () => (writes++, { written: true }) })
    await w.save()
    expect(writes).toBe(0)
    expect(w.said).toEqual([])
  })

  it('says why a write failed, in words, and never rejects', async () => {
    const w = window({
      saveDialog: async () => path,
      writeFileBytes: async () => {
        throw new Error(`Error invoking remote method 'save:writeBytes': Error: EBUSY: resource busy or locked, open '${path}'`)
      },
    })
    await expect(w.save()).resolves.toBeUndefined()
    expect(w.said).toEqual(['', `Not saved: ${path} is held by another program.`])
  })

  it('says "Not saved" where the bridge answers that nothing was written', async () => {
    const w = window({ saveDialog: async () => path, writeFileBytes: async () => ({ written: false }) })
    await w.save()
    expect(w.said.at(-1)).toBe(`Not saved: ${path}`)
  })
})
