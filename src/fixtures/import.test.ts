// Parser-slice coverage for the import requirements:
//   · IMPORT-02 (GenBank) — proves `genbankToJson` parses dense.gb's features
//     with names/types/coordinates populated (the on-map render is the manual
//     half captured in Plan 03).
//   · IMPORT-01 (FASTA)   — proves a FASTA file parses to sequenceData via the
//     `anyToJson` auto-sniffer (the same entry point OVE's open flow uses) and
//     via `fastaToJson` directly.
//   · IMPORT-04 (.dna)    — SnapGene .dna routes through `snapgeneToJson`; no
//     committed binary fixture is available, so this is an it.skip placeholder
//     verified manual-in-browser (see 02-02-SUMMARY.md).
//
// Run: `npx vitest run src/fixtures/import.test.ts`

import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { anyToJson, fastaToJson, genbankToJson } from '@teselagen/bio-parsers'
import { describe, expect, it } from 'vitest'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const gb = readFileSync(path.join(__dirname, 'dense.gb'), 'utf8')
const fasta = readFileSync(path.join(__dirname, 'edit.fasta'), 'utf8')

describe('genbankToJson(dense.gb) — IMPORT-02 unit half', () => {
  it('parses successfully with a non-empty sequence', () => {
    const [{ success, parsedSequence }] = genbankToJson(gb)
    expect(success).toBe(true)
    expect(parsedSequence.sequence.length).toBeGreaterThan(0)
  })

  it('parses features with names, types, and coordinates populated', () => {
    const [{ parsedSequence }] = genbankToJson(gb)
    expect(parsedSequence.features.length).toBeGreaterThan(0)

    for (const feature of parsedSequence.features) {
      expect(typeof feature.name).toBe('string')
      expect(feature.name.length).toBeGreaterThan(0)
      expect(typeof feature.type).toBe('string')
      expect(feature.type.length).toBeGreaterThan(0)
      expect(typeof feature.start).toBe('number')
      expect(typeof feature.end).toBe('number')
    }
  })

  it('parses primers into their own category, separate from features', () => {
    const [{ parsedSequence }] = genbankToJson(gb)
    expect(parsedSequence.primers.length).toBeGreaterThan(0)
    for (const primer of parsedSequence.primers) {
      expect(primer.type).toBe('primer_bind')
    }
  })
})

describe('IMPORT-01 — FASTA opens via anyToJson', () => {
  it('auto-sniffs a FASTA file to sequenceData with a non-empty sequence', async () => {
    // anyToJson is async and is the same auto-detecting entry point OVE's open
    // flow uses; acceptParts lets it handle multi-record files gracefully.
    const results = await anyToJson(fasta, { acceptParts: true })
    const [{ success, parsedSequence }] = results
    expect(success).toBe(true)
    expect(parsedSequence.sequence.length).toBeGreaterThan(0)
    // The fixture is 90 bp of ACGT — confirm the bases actually round-tripped.
    expect(parsedSequence.sequence.length).toBe(90)
    expect(parsedSequence.sequence.toLowerCase()).toContain('acgtacgt')
  })

  it('cross-checks the same FASTA via fastaToJson directly', async () => {
    // fastaToJson's .d.ts mistypes its arg as a tuple `[string]` (a JSDoc
    // `{[string]}` mis-parse); the runtime takes a plain string. Cast to keep
    // `tsc -b` (the milestone build gate) green without changing behaviour.
    const [{ success, parsedSequence }] = await fastaToJson(
      fasta as unknown as [string],
    )
    expect(success).toBe(true)
    expect(parsedSequence.sequence.length).toBe(90)
  })
})

describe('IMPORT-04 — SnapGene .dna opens through our own reader of the packets', () => {
  // Real .dna files of public test collections are committed since 2.17.13 (src/fixtures/dna/, with the
  // expectation made from the packets of each file and checked against Biopython); the reader is
  // io/snapgeneDna.ts and is tested in io/snapgeneDna.test.ts (the packets) and io/snapgeneDnaOpenPath.test.ts (the open path).
  it('IMPORT-04 — a .dna file opens with its sequence and its annotated feature', async () => {
    const { readFileSync } = await import('node:fs')
    const { parseSequenceFile } = await import('../io/parseSequenceFile')
    const sd = await parseSequenceFile(new File([readFileSync(new URL('./dna/T7-promoter.dna', import.meta.url))], 'T7-promoter.dna'))
    expect(sd.sequence?.length).toBe(19)
    const features = Object.values((sd as { features?: Record<string, unknown> }).features ?? {}) as { name: string; notes?: Record<string, string[]> }[]
    expect(features.length).toBe(1)
    expect(Object.keys(features[0].notes ?? {}).length).toBeGreaterThan(0)
  })
})
