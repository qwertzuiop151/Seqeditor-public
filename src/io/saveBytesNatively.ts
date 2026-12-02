// Saving a BINARY file the program wrote (a PowerPoint slide, a spreadsheet) with every outcome stated in the message bar of the window that asked: ONE definition for every window that does.
// It was the Linear map window's own code (savePptxNatively.ts, whole-app review 22.11.2026, finding tools-misc-electron-main-scripts-18) and is the same for the pipetting sheet of Modular cloning.
//
// The write REJECTS when the file cannot be written: the earlier file is still open in the program that made it (it keeps the file locked), the target is read-only, the folder is gone. Awaited without a
// catch, that said nothing and left the "Saved: <path>" of the save before on screen, so the second click read as a successful save while the file on disk was still the old one.
import { fileErrorText } from './fileErrorText'

/** The two calls of the native bridge this needs (io/saveTextAs `nativeSave()`). */
export interface BytesSaveBridge {
  saveDialog: (suggestedName: string, extensions?: string[]) => Promise<string | null>
  writeFileBytes: (path: string, bytes: Uint8Array) => Promise<{ written: boolean }>
}

/**
 * Ask where to save and write the file. `say` receives the text for the message bar: emptied as soon as a place is chosen (what stood there described an earlier save), then "Saved: <path>" or
 * "Not saved: <path>", with the reason when the write failed. A cancelled dialog says nothing and leaves the bar as it is. Never rejects.
 */
export async function saveBytesNatively(bridge: BytesSaveBridge, bytes: Uint8Array, suggestedName: string, extension: string, say: (message: string) => void): Promise<void> {
  let path: string | null = null
  try {
    path = await bridge.saveDialog(suggestedName, [extension])
    if (!path) return
    say('')
    const r = await bridge.writeFileBytes(path, bytes)
    say(r?.written ? `Saved: ${path}` : `Not saved: ${path}`)
  } catch (err) {
    say(`Not saved: ${fileErrorText(err, 'write', path)}`)
  }
}

/**
 * Saves `bytes` through the native bridge where there is one (with the outcome said), else as a download. The bridge and the download are loaded when a file is saved, not when a window that can save one is
 * loaded: the window must stay loadable in a bare node run (the end-to-end gate of the module mounts it there), and the download sink is a CommonJS package that node cannot take named exports from.
 */
export async function saveBytes(file: { bytes: Uint8Array; fileName: string; extension: string; mime: string }, say: (message: string) => void): Promise<void> {
  const { nativeSave } = await import('./saveTextAs')
  const bridge = nativeSave()
  if (bridge?.writeFileBytes) {
    const write = bridge.writeFileBytes.bind(bridge)
    await saveBytesNatively({ saveDialog: (name, exts) => bridge.saveDialog(name, exts), writeFileBytes: write }, file.bytes, file.fileName, file.extension, say)
    return
  }
  const { downloadBytes } = await import('./download')
  downloadBytes(file.bytes, file.fileName, file.mime)
}

export const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
export const PPTX_MIME = 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
