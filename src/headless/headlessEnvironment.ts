// What the app's modules expect of a browser, made once for a run without one: the page-global `window` and `document` that the GenBank/FASTA/trace parser (bio-parsers) reads at
// import time to choose its way of reading a File, a `FileReader`, and an empty in-memory `localStorage` (the enzyme and parser code asks it for the user's own enzymes and settings; a
// server has none, and nothing is written anywhere). The harness installs this BEFORE any module of the app is imported.
//
// This is the one place that stands in for the browser. A module that needs more than this (a window, a canvas, a worker) is not reachable from the harness.
import { existsSync, readFileSync, statSync } from 'node:fs'
import { basename, resolve } from 'node:path'
import { BadRequestError } from './headlessContract'

class MemoryStorage {
  private readonly items = new Map<string, string>()
  get length(): number {
    return this.items.size
  }
  key(i: number): string | null {
    return [...this.items.keys()][i] ?? null
  }
  getItem(k: string): string | null {
    return this.items.has(k) ? (this.items.get(k) as string) : null
  }
  setItem(k: string, v: string): void {
    this.items.set(k, String(v))
  }
  removeItem(k: string): void {
    this.items.delete(k)
  }
  clear(): void {
    this.items.clear()
  }
}

/** The part of the browser's FileReader that bio-parsers uses (readAsText, readAsArrayBuffer, readAsBinaryString), over the File of the runtime. */
class HeadlessFileReader {
  result: unknown = null
  onload: ((e: { target: HeadlessFileReader }) => void) | null = null
  onloadend: ((e: { target: HeadlessFileReader }) => void) | null = null
  onerror: ((e: unknown) => void) | null = null
  private finish(read: Promise<unknown>): void {
    read.then(
      (value) => {
        this.result = value
        this.onload?.({ target: this })
        this.onloadend?.({ target: this })
      },
      (e) => this.onerror?.(e),
    )
  }
  readAsArrayBuffer(blob: Blob): void {
    this.finish(blob.arrayBuffer())
  }
  readAsText(blob: Blob): void {
    this.finish(blob.text())
  }
  readAsBinaryString(blob: Blob): void {
    this.finish(blob.arrayBuffer().then((b) => Buffer.from(b).toString('latin1')))
  }
}

let installed = false

/** Installs the stand-ins once. Idempotent. */
export function installHeadlessEnvironment(): void {
  if (installed) return
  installed = true
  const g = globalThis as Record<string, unknown>
  // `window` is an event target that carries the FileReader and an empty document: bio-parsers decides "browser" from window.document at import time and then reads Files through window.FileReader.
  const win = Object.assign(new EventTarget(), { FileReader: HeadlessFileReader, document: {} })
  if (g.window === undefined) g.window = win
  if (g.document === undefined) g.document = win.document
  if (g.FileReader === undefined) g.FileReader = HeadlessFileReader
  // The runtime may define `localStorage` as an accessor of its own (newer Node versions); a plain assignment cannot replace it.
  Object.defineProperty(globalThis, 'localStorage', { value: new MemoryStorage(), configurable: true, writable: true })
}

let baseDirectory: string | null = null

/** Runs `run` with relative paths of requests read from `directory` (the self test reads the fixtures of the repository whatever folder the command was started in). */
export async function withBaseDirectory<T>(directory: string, run: () => Promise<T>): Promise<T> {
  const before = baseDirectory
  baseDirectory = directory
  try {
    return await run()
  } finally {
    baseDirectory = before
  }
}

/** An absolute path from the one a request gives (relative paths are read from the folder the command was started in). */
export function pathOfRequest(p: string): string {
  return resolve(baseDirectory ?? process.cwd(), p)
}

/** The bytes of a file named in a request, or a bad request that names the file. */
export function bytesOfFile(p: string): Uint8Array {
  const full = pathOfRequest(p)
  if (!existsSync(full)) throw new BadRequestError(`file not found: ${p}`, 'file-not-found')
  if (!statSync(full).isFile()) throw new BadRequestError(`not a file: ${p}`, 'file-not-found')
  return new Uint8Array(readFileSync(full))
}

/** The File the app's readers take, from the bytes of a file on disk. */
export function fileObjectOf(p: string): File {
  return new File([bytesOfFile(p) as BlobPart], basename(p))
}
