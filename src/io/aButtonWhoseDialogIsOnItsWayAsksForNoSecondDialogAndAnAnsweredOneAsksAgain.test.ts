// A button whose dialog is already on its way asks for no second dialog.
//
// Issue #221 (measured 08.12.2026 in the automatic block of #240 and #241): on a PC where the Windows file dialog
// appears after 19 to 69 s, the button was pressed again because nothing showed. The oligo-table button was pressed
// twice within 3 s, then three times within 5 s, and 2 and then 3 dialogs opened at once. A click on a button whose
// dialog was asked for and has not been answered asks for nothing: no second bridge call, no second dialog, no
// second entry in the log. An answered one (picked, cancelled, failed) asks again, and another button is not held
// back by it.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { clearDialogSteps, dialogSteps, isDialogOnItsWay, setDialogFailureListener } from './dialogWatch'
import { pickFilesNatively } from './pickFiles'
import { pickPlasmidFolder } from './quickOpen'
import { saveTextAs } from './saveTextAs'

type Settle<T> = { promise: Promise<T>; resolve: (v: T) => void; reject: (e: Error) => void }
const deferred = <T,>(): Settle<T> => {
  let resolve!: (v: T) => void
  let reject!: (e: Error) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

let calls: { pickFiles: number; pickFolder: number; saveDialog: number }
let waiting: { pickFiles: Settle<{ name: string; path: string; data: ArrayBuffer }[]>[]; pickFolder: Settle<string | null>[]; saveDialog: Settle<string | null>[] }

beforeEach(() => {
  calls = { pickFiles: 0, pickFolder: 0, saveDialog: 0 }
  waiting = { pickFiles: [], pickFolder: [], saveDialog: [] }
  const g = globalThis as Record<string, unknown>
  const w = new EventTarget() as EventTarget & Record<string, unknown>
  w.seqEditorNative = {
    pickFiles: () => {
      calls.pickFiles++
      const d = deferred<{ name: string; path: string; data: ArrayBuffer }[]>()
      waiting.pickFiles.push(d)
      return d.promise
    },
    pickFolder: () => {
      calls.pickFolder++
      const d = deferred<string | null>()
      waiting.pickFolder.push(d)
      return d.promise
    },
    saveDialog: () => {
      calls.saveDialog++
      const d = deferred<string | null>()
      waiting.saveDialog.push(d)
      return d.promise
    },
    writeFile: async () => true,
    listFolder: async () => ({ files: [] }),
    readFile: async () => ({}),
  }
  g.window = w
  g.document = { hasFocus: () => true }
  clearDialogSteps()
  setDialogFailureListener(null)
})
afterEach(() => {
  setDialogFailureListener(null)
  const g = globalThis as Record<string, unknown>
  delete g.window
  delete g.document
})

const requested = (purpose: string) => dialogSteps().filter((s) => s.purpose === purpose && s.step === 'requested').length
const oneFile = [{ name: 'oligos.xlsx', path: 'F:\\lab\\oligos.xlsx', data: new ArrayBuffer(4) }]
const saveOpts = { suggestedName: 'p.gb', description: 'GenBank', accept: { 'text/plain': ['.gb'] }, ensureExt: (n: string) => n }

describe('the file dialogs', () => {
  it('a second click while the dialog is on its way asks for nothing and returns an empty pick', async () => {
    const first = pickFilesNatively({ purpose: 'oligo-table' })
    expect(isDialogOnItsWay('oligo-table')).toBe(true)
    const second = await pickFilesNatively({ purpose: 'oligo-table' })
    const third = await pickFilesNatively({ purpose: 'oligo-table' })
    expect(second).toEqual([])
    expect(third).toEqual([])
    expect(calls.pickFiles).toBe(1)
    expect(requested('oligo-table')).toBe(1)
    waiting.pickFiles[0].resolve(oneFile)
    expect((await first)!.map((f) => f.name)).toEqual(['oligos.xlsx'])
  })

  it('once the dialog was answered the button asks again', async () => {
    const first = pickFilesNatively({ purpose: 'oligo-table' })
    waiting.pickFiles[0].resolve(oneFile)
    await first
    expect(isDialogOnItsWay('oligo-table')).toBe(false)
    const again = pickFilesNatively({ purpose: 'oligo-table' })
    expect(calls.pickFiles).toBe(2)
    waiting.pickFiles[1].resolve([])
    await again
  })

  it('a cancelled dialog and a failed one both release the button', async () => {
    const cancelled = pickFilesNatively({ purpose: 'open-construct' })
    waiting.pickFiles[0].resolve([])
    await cancelled
    expect(isDialogOnItsWay('open-construct')).toBe(false)
    const failing = pickFilesNatively({ purpose: 'open-construct' })
    waiting.pickFiles[1].reject(new Error('boom'))
    await expect(failing).rejects.toThrow('boom')
    expect(isDialogOnItsWay('open-construct')).toBe(false)
  })

  it('a dialog of another button is not held back', async () => {
    const oligo = pickFilesNatively({ purpose: 'oligo-table' })
    const open = pickFilesNatively({ purpose: 'open-construct' })
    expect(calls.pickFiles).toBe(2)
    waiting.pickFiles[0].resolve([])
    waiting.pickFiles[1].resolve([])
    await Promise.all([oligo, open])
  })

  it('the folder dialog is asked for once while it is on its way', async () => {
    const first = pickPlasmidFolder()
    expect(await pickPlasmidFolder()).toBeNull()
    expect(await pickPlasmidFolder()).toBeNull()
    expect(calls.pickFolder).toBe(1)
    expect(requested('folder')).toBe(1)
    waiting.pickFolder[0].resolve('Z:\\lab\\Plasmide')
    expect((await first)?.name).toBe('Plasmide')
    const again = pickPlasmidFolder()
    expect(calls.pickFolder).toBe(2)
    waiting.pickFolder[1].resolve(null)
    await again
  })

  it('the Save-As dialog is asked for once while it is on its way', async () => {
    const first = saveTextAs('LOCUS x', saveOpts)
    expect(await saveTextAs('LOCUS x', saveOpts)).toBeNull()
    expect(calls.saveDialog).toBe(1)
    waiting.saveDialog[0].resolve(null)
    expect(await first).toBeNull()
    const again = saveTextAs('LOCUS x', saveOpts)
    expect(calls.saveDialog).toBe(2)
    waiting.saveDialog[1].resolve('F:\\lab\\p.gb')
    expect((await again)?.name).toBe('p.gb')
  })
})
