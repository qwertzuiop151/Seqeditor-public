// IMPORT-03 unit coverage — the plaintext/clipboard paste glue.
//
// `parsePastedSequence(text)` is the ~10-line bridge between "user pasted some
// text" and OVE's sequenceData. It must:
//   · route real structured formats (FASTA/GenBank) through anyToJson (Test 1),
//   · clean a raw base dump into a labelled { name, circular, sequence } (Test 2),
//   · strip non-IUPAC junk in raw-bases mode (Test 3),
//   · return null on empty/whitespace-only input so the UI can say "nothing to
//     paste" instead of loading an empty sequence (Test 4).
//
// Run: `npx vitest run src/io/pasteSequence.test.ts`

import { describe, expect, it } from 'vitest'
import { parsePastedSequence } from './pasteSequence'

describe('parsePastedSequence — IMPORT-03 paste glue', () => {
  it('Test 1: parses pasted FASTA text via anyToJson to sequenceData', async () => {
    const result = await parsePastedSequence('>pasted_fasta\nACGTACGTACGT')
    expect(result).not.toBeNull()
    expect(result!.sequence.length).toBe(12)
    expect(result!.sequence.toLowerCase()).toBe('acgtacgtacgt')
  })

  it('Test 2: cleans raw bases (whitespace/newlines/case) and labels them', async () => {
    const result = await parsePastedSequence('ac gt\nAC GT')
    expect(result).toEqual({
      name: 'Pasted Sequence',
      circular: false,
      sequence: 'acgtacgt',
    })
  })

  it('Test 3: strips non-IUPAC junk (digits/punctuation) in raw-bases mode', async () => {
    const result = await parsePastedSequence('ac12gt!! AC-GT')
    expect(result).not.toBeNull()
    expect(result!.sequence).toBe('acgtacgt')
    // Only valid IUPAC nucleotide letters survive.
    expect(result!.sequence).toMatch(/^[acgtnryswkmbdhvu]+$/)
  })

  it('Test 4: returns null for empty / whitespace-only input', async () => {
    expect(await parsePastedSequence('')).toBeNull()
    expect(await parsePastedSequence('   \n\t ')).toBeNull()
  })
})
