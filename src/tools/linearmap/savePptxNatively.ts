// "Save PowerPoint" of the Linear map window through the native bridge, with every outcome stated in the window's message bar
// (whole-app review 22.11.2026, finding tools-misc-electron-main-scripts-18). Pure, so it is tested without the window.
//
// The write REJECTS when the file cannot be written: the earlier .pptx is still open in PowerPoint (it keeps the file locked), the target
// is read-only, the folder is gone. The window awaited it without a catch, so nothing was said, and the "Saved: <path>" of the save
// before stayed on screen: the second click read as a successful save while the file on disk was still the old slide.

import { fileErrorText } from '../../io/fileErrorText'

/** The two calls of the native bridge this needs (io/saveTextAs `nativeSave()`). */
export interface PptxSaveBridge {
  saveDialog: (suggestedName: string, extensions?: string[]) => Promise<string | null>
  writeFileBytes: (path: string, bytes: Uint8Array) => Promise<{ written: boolean }>
}

/**
 * Ask where to save and write the file. `say` receives the text for the message bar: emptied as soon as a place is chosen (what stood
 * there described an earlier save), then "Saved: <path>" or "Not saved: <path>", with the reason when the write failed. A cancelled
 * dialog says nothing and leaves the bar as it is. Never rejects.
 */
export async function savePptxNatively(bridge: PptxSaveBridge, bytes: Uint8Array, suggestedName: string, say: (message: string) => void): Promise<void> {
  let path: string | null = null
  try {
    path = await bridge.saveDialog(suggestedName, ['pptx'])
    if (!path) return
    say('')
    const r = await bridge.writeFileBytes(path, bytes)
    say(r?.written ? `Saved: ${path}` : `Not saved: ${path}`)
  } catch (err) {
    say(`Not saved: ${fileErrorText(err, 'write', path)}`)
  }
}
