// SAVE — client-side GenBank Save gate.
//
// saveGenbank builds GenBank with jsonToGenbank (client-side, lossless) and hands
// it to file-saver's saveAs. This pins: (1) saveAs receives a FRESH Blob (never a
// source File handle -> SAVE-04, can't overwrite the opened file) named
// "${name}.gb"; (2) the blob content is real GenBank carrying the sequence's
// features/notes (proving the export is lossless without a backend).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { saveAs } from 'file-saver'
import { saveGenbank, saveGenbankTo, saveAsGenbank } from './saveGenbank'

vi.mock('file-saver', () => ({ saveAs: vi.fn() }))

const seq = {
  name: 'my_plasmid',
  sequence: 'atgcaaatttgggcccaaatttgggccctag',
  circular: true,
  features: [
    { name: 'MyCDS', type: 'CDS', start: 3, end: 20, strand: -1, notes: { note: ['keep me'] } },
  ],
  primers: [],
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal('window', { toastr: { error: vi.fn(), success: vi.fn() } })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('saveGenbank — client-side lossless GenBank download (SAVE-03/04)', () => {
  it('saveAs a fresh Blob named ${name}.gb containing GenBank with the feature + note', async () => {
    saveGenbank(seq)

    expect(saveAs).toHaveBeenCalledTimes(1)
    const [blob, filename] = (saveAs as unknown as ReturnType<typeof vi.fn>).mock.calls[0]

    // SAVE-04: a FRESH Blob, never a source File handle -> can't overwrite source.
    expect(blob).toBeInstanceOf(Blob)
    expect(blob).not.toBeInstanceOf(File)
    expect(filename).toBe('my_plasmid.gb')

    const text = await (blob as Blob).text()
    expect(text).toContain('LOCUS')
    expect(text).toContain('complement(4..21)') // reverse feature, correct coords
    expect(text).toContain('/note="keep me"') // note preserved (no backend, no #607)
  })
})

describe('saveGenbankTo — issue #33 one-click write to a remembered target (no picker)', () => {
  it('writes silently to a native Electron path via the save bridge', async () => {
    const writeFile = vi.fn(async (_path: string, _text: string) => true)
    vi.stubGlobal('window', { toastr: { success: vi.fn(), error: vi.fn() }, seqEditorNative: { writeFile, saveDialog: vi.fn() } })
    const ok = await saveGenbankTo(seq, { nativePath: 'F:/lab/my_plasmid.gb' })
    expect(ok).toBe(true)
    expect(writeFile).toHaveBeenCalledTimes(1)
    const [path, text] = writeFile.mock.calls[0]
    expect(path).toBe('F:/lab/my_plasmid.gb') // same location, no dialog
    expect(text).toContain('LOCUS')
    expect(text).toContain('/note="keep me"') // lossless
  })

  // Whole-app review 22.11.2026: after one successful `.sbd` save the `.sbd` path is the remembered
  // target; a later save the `.sbd` writer refused fell through to here and wrote GenBank text INTO
  // the `.sbd`, toasting "Saved.". The refusal sits in this function so no caller can route around it.
  it.each(['F:/lab/pDC128.sbd', 'F:/lab/PDC128.SBD', 'F:/lab/map.dna', 'F:/lab/read.ab1'])('never writes GenBank text to a binary construct file (%s)', async (nativePath) => {
    const writeFile = vi.fn(async (_path: string, _text: string) => true)
    const success = vi.fn()
    vi.stubGlobal('window', { toastr: { success, error: vi.fn() }, seqEditorNative: { writeFile, saveDialog: vi.fn() } })
    expect(await saveGenbankTo(seq, { nativePath })).toBe(false)
    expect(writeFile).not.toHaveBeenCalled()
    expect(success).not.toHaveBeenCalled()
  })

  it('writes to an FS Access handle (web)', async () => {
    const write = vi.fn(async () => {})
    const close = vi.fn(async () => {})
    const handle = { name: 'my_plasmid.gb', createWritable: vi.fn(async () => ({ write, close })) }
    vi.stubGlobal('window', { toastr: { success: vi.fn(), error: vi.fn() } })
    const ok = await saveGenbankTo(seq, handle)
    expect(ok).toBe(true)
    expect(write).toHaveBeenCalledTimes(1)
    expect(close).toHaveBeenCalledTimes(1)
  })
})

describe('saveAsGenbank — issue #29 returns the chosen target + name (for window rename)', () => {
  it('native: returns the picked path and its file name', async () => {
    const writeFile = vi.fn(async () => true)
    const saveDialog = vi.fn(async () => 'F:/lab/renamed.gb')
    vi.stubGlobal('window', { toastr: { success: vi.fn(), error: vi.fn() }, seqEditorNative: { saveDialog, writeFile } })
    const res = await saveAsGenbank(seq)
    expect(res).toEqual({ target: { nativePath: 'F:/lab/renamed.gb' }, name: 'renamed.gb' })
  })

  it('native: returns null when the dialog is cancelled', async () => {
    vi.stubGlobal('window', { toastr: { success: vi.fn(), error: vi.fn() }, seqEditorNative: { saveDialog: vi.fn(async () => null), writeFile: vi.fn() } })
    expect(await saveAsGenbank(seq)).toBeNull()
  })
})
