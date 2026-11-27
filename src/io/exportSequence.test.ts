// SAVE-01/02/04 unit coverage — the export helpers.
//
// Everything content-related is tested headless against pure builders (string
// in -> string out); saveAs (the browser download) is never invoked in tests.
//   · filenameFor  — ${name || 'Untitled_Sequence'}.${ext}      (Tests 1-2)
//   · plaintextOf  — exactly sequenceData.sequence (SAVE-02)     (Test 3)
//   · fastaTextOf  — jsonToFasta reproduces the exact bases (SAVE-01) (Test 4)
//   · SAVE-04 by construction — the only output sink is saveAs; no File-handle /
//     in-place-write API exists in the module (Test 5, source-level assertion).
//
// Run: `npx vitest run src/io/exportSequence.test.ts`

import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { genbankToJson } from '@teselagen/bio-parsers'
import { describe, expect, it } from 'vitest'
import {
  fastaTextOf,
  filenameFor,
  genbankTextOf,
  plaintextOf,
} from './exportSequence'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const gb = readFileSync(path.join(__dirname, '../fixtures/dense.gb'), 'utf8')
// The annotation-dense fixture doubles as our export input (name = "dense_fixture").
const dense = genbankToJson(gb)[0].parsedSequence

describe('filenameFor — auto-filename from construct name', () => {
  it('Test 1: derives ${name}.${ext} for a named construct', () => {
    expect(filenameFor(dense, 'gb')).toBe('dense_fixture.gb')
    expect(filenameFor(dense, 'fasta')).toBe('dense_fixture.fasta')
    expect(filenameFor(dense, 'txt')).toBe('dense_fixture.txt')
  })

  it('Test 2: falls back to Untitled_Sequence when name is missing/empty', () => {
    expect(filenameFor({ sequence: 'acgt' }, 'gb')).toBe('Untitled_Sequence.gb')
    expect(filenameFor({ name: '', sequence: 'acgt' }, 'fasta')).toBe(
      'Untitled_Sequence.fasta',
    )
    expect(filenameFor({ name: '   ', sequence: 'acgt' }, 'txt')).toBe(
      'Untitled_Sequence.txt',
    )
  })
})

describe('plaintextOf — SAVE-02 raw bases only', () => {
  it('Test 3: returns exactly sequenceData.sequence (no header, no wrapping)', () => {
    expect(plaintextOf(dense)).toBe(dense.sequence)
    expect(plaintextOf({ sequence: 'acgtACGT' })).toBe('acgtACGT')
    expect(plaintextOf({})).toBe('')
  })
})

describe('fastaTextOf — SAVE-01 FASTA reproduces the exact sequence', () => {
  it('Test 4: FASTA body (header stripped) equals the sequence, case-normalised', () => {
    const fasta = fastaTextOf(dense)
    expect(fasta.startsWith('>')).toBe(true)
    const body = fasta.split(/\r?\n/).slice(1).join('')
    expect(body.length).toBe(dense.sequence.length)
    expect(body.toLowerCase()).toBe(dense.sequence.toLowerCase())
  })
})

describe('SAVE-04 — pure builders + saveAs, never an in-place write', () => {
  it('Test 5: content producers are pure string builders; only sink is saveAs', () => {
    // Deterministic, side-effect-free content producers (sequenceData in, string out).
    expect(typeof plaintextOf(dense)).toBe('string')
    expect(typeof fastaTextOf(dense)).toBe('string')
    expect(plaintextOf(dense)).toBe(plaintextOf(dense))
    const gbText = genbankTextOf(dense)
    expect(typeof gbText).toBe('string')
    expect(gbText).toMatch(/^LOCUS/)

    // Source-level guarantee (grep-style): the module's only output sink is
    // saveAs (a fresh download). No File-handle / in-place-write API exists, so
    // exporting can never overwrite the opened source file.
    const src = readFileSync(path.join(__dirname, 'exportSequence.ts'), 'utf8')
    expect(src).toMatch(/saveAs/)
    expect(src).not.toMatch(
      /createWritable|showSaveFilePicker|writeFileSync|fs\.write/,
    )
  })
})
