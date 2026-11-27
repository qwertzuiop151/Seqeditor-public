// A PowerPoint write that fails is said, and the message of an earlier save does not stay (whole-app review 22.11.2026, finding
// tools-misc-electron-main-scripts-18).
//
// The bridge behaves like the real one: `writeFileBytes` is Electron's `ipcRenderer.invoke('save:writeBytes')`, which REJECTS when the
// main process throws (EBUSY for a file PowerPoint has open, EPERM for a read-only one). The message bar is replayed as the window keeps
// it: one string, replaced by whatever the save says.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { savePptxNatively, type PptxSaveBridge } from './savePptxNatively'

const bytes = new Uint8Array([0x50, 0x4b, 3, 4])
const path = 'C:\\figures\\pDC139_linear-map.pptx'
const busy = `Error invoking remote method 'save:writeBytes': Error: EBUSY: resource busy or locked, open '${path}'`

function windowWith(bridge: PptxSaveBridge) {
  let message = ''
  const said: string[] = []
  const save = () => savePptxNatively(bridge, bytes, 'pDC139_linear-map.pptx', (m) => { message = m; said.push(m) })
  return { save, message: () => message, said }
}

describe('Save PowerPoint', () => {
  it('control: a write that succeeds says where the file is', async () => {
    const w = windowWith({ saveDialog: async () => path, writeFileBytes: async () => ({ written: true }) })
    await w.save()
    expect(w.message()).toBe(`Saved: ${path}`)
  })

  it('a write that fails after an earlier save: the save does not reject, the earlier "Saved" is gone, the failure and its reason are said', async () => {
    let locked = false
    const w = windowWith({
      saveDialog: async () => path,
      writeFileBytes: async () => {
        if (locked) throw new Error(busy)
        return { written: true }
      },
    })
    await w.save()
    expect(w.message()).toBe(`Saved: ${path}`)
    locked = true // the file is now open in PowerPoint
    await expect(w.save()).resolves.toBeUndefined()
    expect(w.message()).toBe(`Not saved: ${path} is held by another program.`) // the cause in words, not Electron's wrapper (22.11.2026)
    expect(w.message()).not.toMatch(/^Saved/)
  })

  it('the earlier message is taken away before the write, not only after it', async () => {
    const w = windowWith({ saveDialog: async () => path, writeFileBytes: async () => ({ written: true }) })
    await w.save()
    w.said.length = 0
    await w.save()
    expect(w.said).toEqual(['', `Saved: ${path}`])
  })

  it('a cancelled dialog writes nothing and leaves the bar as it is', async () => {
    let writes = 0
    let cancel = false
    const w = windowWith({ saveDialog: async () => (cancel ? null : path), writeFileBytes: async () => { writes++; return { written: true } } })
    await w.save()
    cancel = true
    await w.save()
    expect(writes).toBe(1)
    expect(w.message()).toBe(`Saved: ${path}`)
  })

  it('a bridge that answers "not written" is said as before', async () => {
    const w = windowWith({ saveDialog: async () => path, writeFileBytes: async () => ({ written: false }) })
    await w.save()
    expect(w.message()).toBe(`Not saved: ${path}`)
  })

  it('a dialog that fails is said too', async () => {
    const w = windowWith({ saveDialog: async () => { throw new Error('dialog failed') }, writeFileBytes: async () => ({ written: true }) })
    await w.save()
    expect(w.message()).toBe('Not saved: dialog failed')
  })

  it('the window saves through this function (it awaited the write without a catch)', () => {
    const view = readFileSync(resolve(__dirname, 'LinearMapView.tsx'), 'utf8')
    expect(view).toContain('savePptxNatively(')
    expect(view).not.toContain('await bridge.writeFileBytes(')
  })
})
