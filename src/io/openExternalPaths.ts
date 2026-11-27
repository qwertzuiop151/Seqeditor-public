// issue #67 — files handed to the app from OUTSIDE it: double-clicked in Explorer, or opened from
// SeqBuilder with SeqEditor set as the handler for .gb.
//
// The main process holds a single-instance lock and forwards the paths to the ALREADY RUNNING app
// (electron/main.cjs). This is the renderer half: read each path and open it as its own document
// window, which is what "open this construct" means in an MDI.
//
// Reading goes through the SAME native bridge quick-open uses (`readFile(dir, name)`, traversal-
// guarded in electron/quickOpenFs.cjs) rather than a second channel — a path split into its folder
// and its filename is exactly what that call already takes. The File is tagged with `__srcPath` so
// the first plain Save writes straight back to it with no prompt (issue #33), the same way a
// quick-opened file behaves.

import { splitPath } from './splitPath'

/** Split an absolute path into [directory, filename], for either separator (io/splitPath.ts). */
export { splitPath }

interface NativeReader {
  readFile(dir: string, name: string): Promise<{ name: string; data: ArrayBuffer; path?: string }>
  onOpenPaths?: (cb: (paths: string[]) => void) => void
}

function bridge(): NativeReader | undefined {
  return (window as unknown as { seqEditorNative?: NativeReader }).seqEditorNative
}

/** Read one absolute path into a File, tagged with its origin. */
export async function readPathAsFile(absPath: string): Promise<File> {
  const nb = bridge()
  if (!nb) throw new Error('Native backend unavailable')
  const [dir, name] = splitPath(absPath)
  const { name: readName, data, path } = await nb.readFile(dir, name)
  const file = new File([data], readName || name)
  if (path) (file as { __srcPath?: string }).__srcPath = path
  return file
}

/**
 * Subscribe to externally opened paths. Returns a no-op outside Electron (the web build never
 * receives any). Failures are reported per file so one unreadable path cannot swallow the rest.
 */
export function subscribeToExternalOpens(open: (file: File) => void): void {
  const nb = bridge()
  if (!nb?.onOpenPaths) return
  nb.onOpenPaths((paths) => {
    for (const p of paths) {
      void readPathAsFile(p)
        .then(open)
        .catch((err) => {
          window.toastr?.error(`${splitPath(p)[1]}: ${(err as Error).message}`, 'Could not open file')
        })
    }
  })
}
