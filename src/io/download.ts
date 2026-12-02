// The one blob-download sink. exportSequence, saveGenbank and designFile each wrapped
// file-saver's saveAs in a near-identical `download(text, filename)` — this is the shared
// version (mime defaults to plain text; designFile passes JSON).
import { saveAs } from 'file-saver'

/** Trigger a browser download of `text` as `filename`. */
export function downloadText(text: string, filename: string, mime = 'text/plain;charset=utf-8'): void {
  saveAs(new Blob([text], { type: mime }), filename)
}

/** Trigger a browser download of `bytes` as `filename` (the binary sibling of `downloadText`). */
export function downloadBytes(bytes: Uint8Array, filename: string, mime: string): void {
  saveAs(new Blob([bytes as BlobPart], { type: mime }), filename)
}
