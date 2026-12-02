// "Save PowerPoint" of the Linear map window through the native bridge, with every outcome stated in the window's message bar (whole-app review 22.11.2026, finding tools-misc-electron-main-scripts-18).
// The saving itself is the one definition for every binary file (io/saveBytesNatively.ts, since 02.12.2026, when the pipetting sheet of Modular cloning needed the same); this file keeps the name and
// the extension of the PowerPoint, and the test of the Linear map window that pins the messages.
import { saveBytesNatively, type BytesSaveBridge } from '../../io/saveBytesNatively'

/** The two calls of the native bridge this needs (io/saveTextAs `nativeSave()`). */
export type PptxSaveBridge = BytesSaveBridge

/** Ask where to save and write the slide; every outcome goes to `say` (see `saveBytesNatively`). Never rejects. */
export const savePptxNatively = (bridge: PptxSaveBridge, bytes: Uint8Array, suggestedName: string, say: (message: string) => void): Promise<void> => saveBytesNatively(bridge, bytes, suggestedName, 'pptx', say)
