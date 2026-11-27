// A file that could not be read AFTER the Open dialog was used is a read error, not a dialog that never appeared.
//
// Whole-app review packet 3, io-folders-quickopen-diagnostics-01: the main process read every picked file whole before any size check;
// a file over 2 GiB threw, and pickFilesNatively recorded that as a FAILED dialog, which fired the "No file dialog appeared ... A report
// has been prepared" offer: the wrong diagnosis. The main process now answers such a file with its reason (`error`) instead of bytes.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { clearDialogSteps, dialogSteps, setDialogFailureListener } from './dialogWatch'
import { pickFilesNatively } from './pickFiles'

type Pick = { name: string; path: string; data?: ArrayBuffer; error?: string }
let answer: Pick[] = []
const failures: string[] = []

beforeEach(() => {
  const g = globalThis as Record<string, unknown>
  const w = new EventTarget() as EventTarget & Record<string, unknown>
  w.seqEditorNative = { pickFiles: async () => answer }
  g.window = w
  g.document = { hasFocus: () => true }
  clearDialogSteps()
  failures.length = 0
  setDialogFailureListener((info) => failures.push(info.reason))
})
afterEach(() => {
  setDialogFailureListener(null)
  const g = globalThis as Record<string, unknown>
  delete g.window
  delete g.document
})

describe('pickFilesNatively when a picked file could not be read', () => {
  it('throws the reason, and the dialog is recorded as used, not as failed', async () => {
    answer = [{ name: 'run.fastq', path: 'F:\\runs\\run.fastq', error: 'File is 300 MB, too large to open (limit 64 MB).' }]
    await expect(pickFilesNatively({ purpose: 'sequencing-reads' })).rejects.toThrow('run.fastq: File is 300 MB, too large to open (limit 64 MB).')
    expect(failures).toEqual([])
    expect(dialogSteps().map((s) => s.step)).not.toContain('failed')
  })

  it('control: a file that was read comes back as a File with its path', async () => {
    answer = [{ name: 'pDC128.gb', path: 'F:\\lab\\pDC128.gb', data: new TextEncoder().encode('LOCUS x').buffer as ArrayBuffer }]
    const files = await pickFilesNatively({ purpose: 'open-construct' })
    expect(files!.map((f) => f.name)).toEqual(['pDC128.gb'])
    expect(await files![0].text()).toBe('LOCUS x')
    expect(failures).toEqual([])
  })
})
