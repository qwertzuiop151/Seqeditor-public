// Why a file could not be read or written, as a sentence for the user.
//
// A failed file operation reaches the window as an error whose text is the system's, wrapped by Electron in a sentence of its own:
//   Error invoking remote method 'save:writeBytes': Error: EBUSY: resource busy or locked, open 'F:\lab\pDC128.sbd'
// That text was shown as it came (22.11.2026: shorten it). ONE function words it, for every place that reports a failed read or
// write: the known causes as a sentence that names the file, anything else as the system's own text without Electron's wrapper.

/** The text of a thrown value without the sentence Electron puts in front of an error from the main process. */
export function errorTextOf(err: unknown): string {
  const text = err instanceof Error ? err.message : String(err)
  return text.replace(/^Error invoking remote method '[^']*':\s*/i, '').replace(/^Error:\s*/i, '').trim()
}

/** The file a system error names (`…, open 'F:\x.gb'`), when it names one. */
function pathInError(text: string): string | null {
  const m = /,\s*(?:open|rename|unlink|write|read|stat|lstat|copyfile|mkdir|scandir)\s+'([^']+)'/i.exec(text)
  return m ? m[1] : null
}

/**
 * Why `path` could not be read or written. `path` may be left out where the caller does not know it; the file the system error names
 * is used then, and without either the system's text is returned as it is (unwrapped).
 */
export function fileErrorText(err: unknown, action: 'read' | 'write', path?: string | null): string {
  const text = errorTextOf(err)
  const file = path || pathInError(text)
  if (file) {
    if (/\bENOENT\b|\bENOTDIR\b|no such file/i.test(text)) return action === 'read' ? `The file is not at ${file}.` : `The folder of ${file} does not exist.`
    if (/\bEBUSY\b|\bEMFILE\b/i.test(text)) return `${file} is held by another program.`
    if (/\bEACCES\b|\bEPERM\b|\bEROFS\b|permission/i.test(text)) return `No permission to ${action} ${file}.`
    if (/\bENOSPC\b/i.test(text)) return `No space left on the drive of ${file}.`
  }
  return text || (file ? `${file} could not be ${action === 'read' ? 'read' : 'written'}.` : `The file could not be ${action === 'read' ? 'read' : 'written'}.`)
}
