// Asserts src/fixtures/dense.gb is genuinely annotation-dense (VALID-02) —
// independent of the round-trip diff (Plan 02). Proves the committed asset
// contains every required manifest element from RESEARCH §Q3, so the M0
// go/no-go isn't accidentally validated against a toy file (PITFALLS §3).
//
// Run: `npx vitest run src/fixtures/fixture.shape.test.ts`

import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { genbankToJson } from '@teselagen/bio-parsers'
import { describe, expect, it } from 'vitest'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const gb = readFileSync(path.join(__dirname, 'dense.gb'), 'utf8')

const [{ success, parsedSequence }] = genbankToJson(gb)
const allFeatures = [...(parsedSequence.features ?? []), ...(parsedSequence.primers ?? [])]

describe('src/fixtures/dense.gb — annotation-dense fixture shape (VALID-02)', () => {
  it('parses successfully', () => {
    expect(success).toBe(true)
  })

  it('is marked circular (required for the origin-spanning case to be meaningful)', () => {
    expect(parsedSequence.circular).toBe(true)
  })

  it('has >= 4 distinct feature types', () => {
    const types = new Set(allFeatures.map((f) => f.type))
    expect(types.size).toBeGreaterThanOrEqual(4)
    // The specific manifest types this fixture was hand-authored with:
    for (const required of ['CDS', 'promoter', 'terminator', 'misc_feature']) {
      expect(types.has(required)).toBe(true)
    }
  })

  it('has >= 2 primers in their own category bucket', () => {
    expect(parsedSequence.primers?.length ?? 0).toBeGreaterThanOrEqual(2)
    for (const primer of parsedSequence.primers ?? []) {
      expect(primer.type).toBe('primer_bind')
    }
  })

  it('has at least one feature on each strand (+ and -)', () => {
    const forwardCount = allFeatures.filter((f) => f.forward === true).length
    const reverseCount = allFeatures.filter((f) => f.forward === false).length
    expect(forwardCount).toBeGreaterThanOrEqual(1)
    expect(reverseCount).toBeGreaterThanOrEqual(1)
  })

  it('has >= 2 features carrying an explicit non-default color qualifier', () => {
    // Probe BOTH color-qualifier styles: /color (may remap to feat.color) and
    // the ApE-style /ApEinfo_fwdcolor (may only survive as a note) — count
    // either as "has a color" for the shape assertion; the round-trip diff
    // (Plan 02) is where the remapping distinction actually gets checked.
    const withColor = allFeatures.filter(
      (f) => Boolean(f.color) || Boolean(f.notes?.ApEinfo_fwdcolor),
    )
    expect(withColor.length).toBeGreaterThanOrEqual(2)
  })

  it('has >= 2 features with distinct /note text, and >= 1 with multiple notes', () => {
    const withNotes = allFeatures.filter((f) => (f.notes?.note?.length ?? 0) > 0)
    expect(withNotes.length).toBeGreaterThanOrEqual(2)

    const distinctNoteTexts = new Set(withNotes.map((f) => f.notes.note[0]))
    expect(distinctNoteTexts.size).toBeGreaterThanOrEqual(2)

    const withMultipleNotes = allFeatures.filter((f) => (f.notes?.note?.length ?? 0) >= 2)
    expect(withMultipleNotes.length).toBeGreaterThanOrEqual(1)
  })

  it('has exactly one origin-spanning feature (start > end on the circular sequence)', () => {
    const originSpanning = allFeatures.filter((f) => f.start > f.end)
    expect(originSpanning.length).toBe(1)
  })

  it('sequence is 2000 bp', () => {
    expect(parsedSequence.sequence.length).toBe(2000)
  })
})
