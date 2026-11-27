// How an open and a save END, stated as values the Workspace can act on (whole-app review 22.11.2026).
//
// Both had a failure that reached nobody. `io/openFile` reports a file it cannot read with a toast and resolves, so the window that had
// been created for the file stayed: empty, editable, counted as "this file is open", and for a GenBank file with the file as its silent
// save target. The native byte write (`saveBytesNative`) REJECTS when the file cannot be written (held open by another program, read-only,
// drive gone), and the callers only tested the returned value: no message, and the unsaved-close dialog stayed open without effect.
// Pure, so both are tested without the component (openAndSaveOutcomes.test.ts).

import { fileErrorText } from '../io/fileErrorText'

/**
 * Run an open whose only success signal is its callback, and undo the preparations when the callback never came.
 * `open` is `(done) => openFile(file, done, …)`; `discard` removes what was set up for the file before it was read.
 * A failure inside `onLoaded` itself is not a failed open: the document is in the editor by then.
 */
export async function openOrDiscard(open: (done: () => void) => Promise<void>, onLoaded: () => void, discard: () => void): Promise<boolean> {
  let loaded = false
  try {
    await open(() => {
      loaded = true
      onLoaded()
    })
  } finally {
    if (!loaded) discard()
  }
  return loaded
}

/** Why a save failed, for a message: the cause in words, never Electron's wrapper round the system error (io/fileErrorText.ts). */
export function reasonOf(err: unknown): string {
  return fileErrorText(err, 'write')
}

/** A write whose failure arrives as a rejection, as a value: what it returned, or why it failed. */
export async function writeOrReason<T>(write: () => Promise<T>): Promise<{ ok: true; value: T } | { ok: false; reason: string }> {
  try {
    return { ok: true, value: await write() }
  } catch (err) {
    return { ok: false, reason: reasonOf(err) }
  }
}

/**
 * A save that always settles: a rejection becomes `false` plus a report, so what waits for the save (marking the window clean, closing
 * the unsaved-changes dialog) runs in every case.
 */
export async function settledSave(save: Promise<boolean>, report: (reason: string) => void): Promise<boolean> {
  try {
    return await save
  } catch (err) {
    report(reasonOf(err))
    return false
  }
}
