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

describe('IMPORT-04 — SnapGene .dna opens via snapgeneToJson', () => {
  // No committed .dna fixture: SnapGene .dna is a proprietary binary and no
  // minimal valid sample was obtainable in src/fixtures/ or the project folder
  // at authoring time — and fabricating one would be dishonest test data.
  // anyToJson still routes a real .dna -> snapgeneToJson; that wiring is covered
  // by Plan 02-03's OVE-native import path and verified manual-in-browser
  // (drag a real .dna into the mounted editor). See 02-02-SUMMARY.md.
  it.skip('IMPORT-04 — .dna parser (manual-in-browser: no committed .dna fixture)', () => {})
})
