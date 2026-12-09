// ASK THE USER FOR FILES — one route, native where there is one (issue #101).
//
// The app used to reach for a hidden `<input type="file">` everywhere: the top-bar Open button and
// the oligo-table picker each kept their own. On the institute machine that input opens no picker
// at all — the button simply does nothing. It happened in v1.24.0 (issue #91), was never explained,
// and came back in v1.34.0 (issue #101). What is established is the other half: main-process
// dialogs DO open there (Save-As works, and quick-open's folder picker went native for the same
// class of reason, FB-27).
//
// So in Electron the dialog comes from the main process, and the DOM input remains the web build's
// path. Callers get Files either way — tagged with `__srcPath` from the native route, which is also
// what lets a plain Save write back (issue #33) and what tells two windows apart (issue #99).
import { taggedSourcePath } from './quickOpen'
import { isDialogOnItsWay, watchDialog, type DialogPurpose } from './dialogWatch'

export interface PickFilesOptions {
  /** Which button is asking — recorded by the watchdog, so a report names the right one. */
  purpose: DialogPurpose
  /** Dialog title. */
  title?: string
  /** Extensions WITHOUT the dot, e.g. ['gb','gbk','sbd'] — turned into one filter row. */
  extensions?: string[]
  /** Label for that filter row ("Sequence files"). */
  filterName?: string
  multi?: boolean
}

interface NativePick {
  name: string
  path: string
  /** The bytes; absent when the file could not be read, and `error` says why. */
  data?: ArrayBuffer
  /** Why the picked file could not be read (too large, locked, no permission). */
  error?: string
}

interface NativeBridge {
  pickFiles?: (opts: { title?: string; multi?: boolean; filters?: { name: string; extensions: string[] }[] }) => Promise<NativePick[]>
}

function bridge(): NativeBridge | undefined {
  if (typeof window === 'undefined') return undefined
  return (window as unknown as { seqEditorNative?: NativeBridge }).seqEditorNative
}

/** True when the native dialog is available — i.e. a DOM file input is not the only way. */
export function canPickNatively(): boolean {
  return typeof bridge()?.pickFiles === 'function'
}

/**
 * Open the OS file dialog and return the chosen files (empty when cancelled). Returns `null` when
 * there is no native dialog, so the caller falls back to its `<input type="file">` — a null is
 * "this route does not exist here", which is not the same as "the user picked nothing".
 */
export async function pickFilesNatively(opts: PickFilesOptions): Promise<File[] | null> {
  const nb = bridge()
  if (typeof nb?.pickFiles !== 'function') {
    // Not a failure on the web build — there is simply no native dialog there, and the caller falls
    // back. It IS a failure inside Electron, where the preload should have provided one, so it is
    // recorded only in that case (issue #101: a preload that failed to load looks exactly like the
    // fault being investigated, and the two must be distinguishable in a report).
    if (isElectron()) watchDialog(opts.purpose, 'native').bridgeMissing('window.seqEditorNative.pickFiles is not a function')
    return null
  }
  // The dialog of this button is already on its way (a slow Windows dialog): a second click asks for nothing, and
  // the empty pick is what a caller does nothing with (issue #221).
  if (isDialogOnItsWay(opts.purpose)) return []
  const filters = opts.extensions?.length
    ? [{ name: opts.filterName || 'Files', extensions: opts.extensions.map((e) => e.replace(/^\./, '').toLowerCase()) }, { name: 'All files', extensions: ['*'] }]
    : undefined
  const watch = watchDialog(opts.purpose, 'native')
  let picked: NativePick[]
  try {
    picked = (await nb.pickFiles({ title: opts.title, multi: opts.multi !== false, filters })) ?? []
  } catch (err) {
    watch.failed((err as Error).message)
    throw err
  }
  if (picked.length) watch.picked(picked.length)
  else watch.cancelled()
  // The dialog was there and files were picked; a file that could not be READ is a read error with
  // its reason, never a dialog failure (whole-app review, packet 3).
  const unread = picked.filter((p) => p.error !== undefined)
  if (unread.length) throw new Error(unread.map((p) => `${p.name}: ${p.error}`).join(' '))
  return picked.map((p) => {
    const file = new File([p.data!], p.name)
    // The same tag Quick-open attaches, read back by `sourcePathOf` — so a file opened through the
    // dialog carries its origin exactly like one opened from a folder.
    ;(file as { __srcPath?: string }).__srcPath = p.path
    return file
  })
}

/**
 * Click a hidden `<input type="file">` and watch what comes of it — the fallback route, and the one
 * that has actually failed in the field. The caller keeps its own `onChange`; this only observes,
 * so the two cannot disagree about what was picked.
 */
export function pickViaInput(input: HTMLInputElement | null | undefined, purpose: DialogPurpose): void {
  if (!input) return
  const watch = watchDialog(purpose, 'input')
  const done = () => {
    input.removeEventListener('change', onChange)
    input.removeEventListener('cancel', onCancel)
  }
  const onChange = () => {
    done()
    const n = input.files?.length ?? 0
    if (n) watch.picked(n)
    else watch.cancelled()
  }
  // Chromium fires `cancel` when the picker is dismissed — that is positive evidence a picker
  // existed, which "nothing happened" cannot give.
  const onCancel = () => {
    done()
    watch.cancelled()
  }
  input.addEventListener('change', onChange)
  input.addEventListener('cancel', onCancel)
  input.click()
}

/** Are we inside the Electron app (where a missing bridge means something is wrong) or on the web
 *  build (where its absence is normal)? Read from the UA, which the packaged app stamps. */
function isElectron(): boolean {
  if (typeof navigator === 'undefined') return false
  return /electron/i.test(navigator.userAgent)
}

/** Re-exported so a caller that has a File can ask where it came from without a second import. */
export { taggedSourcePath }
