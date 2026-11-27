// Drift guard for the file-size limit, which deliberately exists TWICE: once in the renderer
// (src/io/parseSequenceFile.ts, at parse time) and once in the Electron main process
// (electron/quickOpenFs.cjs, before the read). They must agree — a main-process limit lower than
// the renderer's would reject files the UI still promises to open, and a higher one would let the
// very file we are guarding against reach memory anyway.
//
// The renderer value is now IMPORTED. It used to be regexed out of the source too, because the
// constant sat in openFile.ts, which drags in @teselagen/ove and its stylesheet — unloadable in a
// node-environment test. Splitting the decode half into parseSequenceFile.ts removed that
// obstacle, and reading the real export beats matching a literal that a refactor can move (which
// is exactly what happened: the regex kept passing right up until the constant changed file, then
// failed for the wrong reason). The main-process side stays a source match — it is a .cjs the
// renderer must not import.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { MAX_SEQUENCE_FILE_BYTES } from './parseSequenceFile'

function literalFrom(relPath: string, name: string): number {
  const src = readFileSync(resolve(__dirname, '../..', relPath), 'utf8')
  const m = src.match(new RegExp(`${name} = ([0-9*\\s]+)`))
  expect(m, `${name} not found in ${relPath}`).toBeTruthy()
  // A product of numeric literals from our own source (e.g. "64 * 1024 * 1024").
  return m![1]
    .trim()
    .split('*')
    .reduce((acc, part) => acc * Number(part.trim()), 1)
}

describe('file-size guard', () => {
  it('is the same limit in the renderer and in the main-process reader', () => {
    const main = literalFrom('electron/quickOpenFs.cjs', 'MAX_FILE_BYTES')
    expect(main).toBe(MAX_SEQUENCE_FILE_BYTES)
  })

  it('is far above any real sequence file but below "this will stall the app"', () => {
    // A plasmid is kilobytes; a bacterial genome in GenBank is ~10 MB. The guard exists for the
    // sequencing dump that lands in a shared folder, not for anything a user means to open.
    expect(MAX_SEQUENCE_FILE_BYTES).toBeGreaterThan(16 * 1024 * 1024)
    expect(MAX_SEQUENCE_FILE_BYTES).toBeLessThanOrEqual(256 * 1024 * 1024)
  })
})
