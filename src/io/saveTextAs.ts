// The Save-As LADDER, in one place: native Electron dialog → File System Access API → filename
// prompt + blob download. Every rung, in that order, with the same toasts and the same
// cancel-vs-failure distinction.
//
// It existed twice — once for GenBank (io/saveGenbank.ts) and once for designs
// (designer/designFile.ts) — sharing 224 tokens including the window.prompt fallback. The two
// differ only in the file type they advertise, the extension they enforce, and the shape of the
// result they hand back; everything above that is identical, and identical code in two files is
// where behaviour quietly diverges.
//
// SAVE-04 still holds here: a write only ever touches a location the USER picked in a dialog.
import { downloadText } from './download'
import { noteDocumentFile } from './recentConstructs'
import { isDialogOnItsWay, watchDialog } from './dialogWatch'
import { fileErrorText } from './fileErrorText'

/** The app's prompt dialog, passed in by the calling component (workspace/promptService). */
export type AskName = (opts: { title: string; initialValue?: string }) => Promise<string | null>

/** One place that decides between the app dialog and the browser's bare prompt. */
export async function askForName(ask: AskName | undefined, title: string, initialValue: string): Promise<string | null> {
  if (ask) return ask({ title, initialValue })
  return window.prompt(`${title}. File name:`, initialValue)
}

// Minimal typing for the File System Access API (not in the default TS lib here).
export interface SeqFileHandle {
  readonly name?: string
  createWritable: () => Promise<{ write: (data: BlobPart) => Promise<void>; close: () => Promise<void> }>
}
type SaveFilePicker = (opts: {
  suggestedName?: string
  types?: { description?: string; accept: Record<string, string[]> }[]
}) => Promise<SeqFileHandle>

// FB-38 native (Electron) save bridge: saveDialog (Save-As prompt → path) + writeFile (silent write).
export interface NativeSaveBridge {
  /**
   * `extensions` (optional, most-wanted first) fills the dialog's file-type dropdown with SEVERAL
   * formats instead of just the suggested name's own — which is what lets Save As offer `.sbd`
   * beside GenBank (issue #136). The extension the user ends up with decides the writer.
   */
  saveDialog(suggestedName: string, extensions?: string[]): Promise<string | null>
  writeFile(filePath: string, text: string): Promise<boolean>
  /** Binary sibling, for formats that are not text (`.sbd`). Absent in the browser build. */
  writeFileBytes?(filePath: string, bytes: Uint8Array): Promise<{ written: boolean; backup: string | null }>
}

/**
 * Write BYTES to a path the user has already chosen, keeping a one-time copy of the original.
 *
 * Separate from `saveTextAs` on purpose: the text ladder ends in a blob download when there is no
 * native bridge, and a `.sbd` must never take that route — a partly-decoded binary written by a
 * fallback path is how a construct gets quietly corrupted. So this returns null instead of falling
 * back, and the caller has to handle "not available here" rather than silently getting a worse save.
 *
 * The backup is written once and never replaced (see `backupOnce` in electron/main.cjs): what the
 * user needs back after a writer bug is the file SeqBuilder made, not the state before the most
 * recent save, which may already be damaged.
 */
export async function saveBytesNative(
  nativePath: string,
  bytes: Uint8Array,
): Promise<{ written: boolean; backup: string | null } | null> {
  const bridge = nativeSave()
  if (!bridge || typeof bridge.writeFileBytes !== 'function') return null
  return bridge.writeFileBytes(nativePath, bytes)
}
export function nativeSave(): NativeSaveBridge | undefined {
  if (typeof window === 'undefined') return undefined
  const nb = (window as unknown as { seqEditorNative?: Partial<NativeSaveBridge> }).seqEditorNative
  if (!(nb && typeof nb.saveDialog === 'function' && typeof nb.writeFile === 'function')) return undefined
  const bridge = nb as NativeSaveBridge
  // Every text a window writes goes through here: a document that was written (an assembly, a Modular cloning window, an alignment, a design) is one that was worked on, and goes to the top of the list of Quick-open
  // (issue #248); a file of any other kind is not noted (`noteDocumentFile`).
  return { ...bridge, writeFile: async (filePath, text) => {
    const written = await bridge.writeFile(filePath, text)
    if (written) noteDocumentFile(filePath)
    return written
  } }
}

/** A native absolute path (Electron) we can silently rewrite to. */
export interface NativeFileTarget {
  nativePath: string
}
/** Somewhere a later plain Save can rewrite with no prompt (issue #33). */
export type SaveTarget = NativeFileTarget | SeqFileHandle
export function isNativeTarget(t: SaveTarget): t is NativeFileTarget {
  return typeof (t as NativeFileTarget).nativePath === 'string'
}

export interface SaveTextAsOptions {
  /** Default file name offered in the dialog, extension included. */
  suggestedName: string
  /** Human-readable format name for the FS-Access picker, e.g. "GenBank". */
  description: string
  /** FS-Access `accept` map, e.g. `{ 'text/plain': ['.gb', '.gbk'] }`. */
  accept: Record<string, string[]>
  /** Force the right extension on a name the user typed into the fallback prompt. */
  ensureExt: (name: string) => string
  askName?: AskName
}

export interface SaveTextAsResult {
  /** null when the file went out as a blob download — there is nothing to silently rewrite. */
  target: SaveTarget | null
  /** The file name as saved (leaf only). */
  name: string
}

/**
 * Write `text` to a location the user chooses. Returns null when they cancelled OR when the
 * native write failed (the failure is toasted before returning) — in both cases the caller has
 * nothing to remember.
 */
export async function saveTextAs(text: string | ((savedName: string) => string), opts: SaveTextAsOptions): Promise<SaveTextAsResult | null> {
  const { suggestedName } = opts
  // The text may depend on the NAME the user chooses (a design file carries its own title, and Save As
  // under a new name is a rename): a function is asked once the name is known, before anything is written.
  const textFor = (savedName: string): string => (typeof text === 'function' ? text(savedName) : text)
  const leafOf = (path: string): string => path.split(/[\\/]/).pop() || suggestedName

  // 1) Native (Electron) — reliable; gives a path we can silently re-save to.
  const nb = nativeSave()
  if (nb) {
    // Already on its way (a slow Windows dialog): a second click asks for nothing, nothing was cancelled or failed (issue #221).
    if (isDialogOnItsWay('save-as')) return null
    // Watched for the SAME reason the open dialogs are (issue #101), but this one earns its place
    // as the CONTROL: Save-As is the dialog that has always worked on the institute machine, so a
    // report saying "this one opened at 14:02, that one did not at 14:05" separates a broken app
    // from a machine where no dialog works at all. Nothing here changes what saving does.
    const watch = watchDialog('save-as', 'native')
    // The dialog and the WRITE fail differently, and only the first is about dialogs: a write that
    // throws after a path was chosen must not be recorded as "no dialog appeared".
    let dialogAnswered = false
    try {
      const p = await nb.saveDialog(suggestedName)
      dialogAnswered = true
      if (!p) {
        watch.cancelled()
        return null // cancelled
      }
      watch.picked(1)
      await nb.writeFile(p, textFor(leafOf(p)))
      window.toastr?.success('Saved.', 'Save As')
      return { target: { nativePath: p }, name: leafOf(p) }
    } catch (err) {
      if (!dialogAnswered) watch.failed((err as Error).message)
      window.toastr?.error(fileErrorText(err, 'write'), 'Save As failed')
      return null
    }
  }

  // 2) File System Access API (web build that supports it).
  const picker = (window as unknown as { showSaveFilePicker?: SaveFilePicker }).showSaveFilePicker
  if (picker) {
    try {
      const handle = await picker({ suggestedName, types: [{ description: opts.description, accept: opts.accept }] })
      const writable = await handle.createWritable()
      await writable.write(textFor(handle.name || suggestedName))
      await writable.close()
      window.toastr?.success('Saved.', 'Save As')
      return { target: handle, name: handle.name || suggestedName }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return null // cancelled
      // anything else: fall through to the prompt/download fallback
    }
  }

  // 3) Fallback: filename prompt + blob download (no reusable target).
  const name = await askForName(opts.askName, 'Save As', suggestedName)
  if (!name) return null
  const finalName = opts.ensureExt(name)
  downloadText(textFor(finalName), finalName)
  return { target: null, name: finalName }
}
