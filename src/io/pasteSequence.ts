// IMPORT-03 glue: turn arbitrary pasted text into an OVE sequenceData object.
//
// Two paths, decided by a lightweight format sniff:
//   1. STRUCTURED (FASTA '>' / GenBank 'LOCUS') -> hand to anyToJson, the same
//      auto-detecting parser OVE's own open flow uses (features/name preserved).
//   2. RAW BASES (a bare nucleotide dump) -> strip everything that is not an
//      IUPAC base, lower-case it (bio-parsers' own convention), and label it
//      "Pasted Sequence".
//
// Why the sniff instead of "just call anyToJson": anyToJson is permissive — it
// happily "succeeds" on a raw base dump (minting an "Untitled Sequence") AND on
// empty input (a zero-length sequence). Feeding raw/empty text straight through
// it would therefore mislabel pasted bases and silently load an empty sequence.
// The sniff keeps the anyToJson path for genuine files and gives raw dumps the
// deliberate "Pasted Sequence" label + a real empty -> null result.

import { anyToJson } from '@teselagen/bio-parsers'
import { sniffSequenceFormat } from './sniffSequenceFormat'

export interface PastedSequenceData {
  name: string
  circular: boolean
  sequence: string
  [key: string]: unknown
}

// IUPAC nucleotide alphabet (ACGT + ambiguity codes + U for RNA). Anything else
// — whitespace, digits, punctuation — is dropped in raw-bases mode.
const NON_IUPAC = /[^acgtnryswkmbdhvu]/gi

// FASTA records start with '>'; GenBank flatfiles start with 'LOCUS'. Only text that looks like one
// of these goes to anyToJson. The recognition itself is the shared content sniff (./sniffSequence-
// Format) — this used to be a second, private copy of the same two tests, and issue #73 was exactly
// what happens when format recognition lives in more than one place.
function looksStructured(trimmed: string): boolean {
  const format = sniffSequenceFormat(trimmed)
  return format === 'fasta' || format === 'genbank'
}

export async function parsePastedSequence(
  text: string,
): Promise<PastedSequenceData | null> {
  const trimmed = (text ?? '').trim()
  if (!trimmed) return null

  if (looksStructured(trimmed)) {
    try {
      const results = await anyToJson(trimmed, { acceptParts: true })
      const first = Array.isArray(results) ? results[0] : undefined
      const parsed = first?.parsedSequence
      if (first?.success && typeof parsed?.sequence === 'string' && parsed.sequence.length > 0) {
        return parsed as PastedSequenceData
      }
      // Structured-looking but unparseable/empty — fall through to raw-bases.
    } catch {
      // Parser threw — fall through to the raw-bases handling below.
    }
  }

  const cleaned = trimmed.replace(NON_IUPAC, '').toLowerCase()
  if (!cleaned) return null
  return { name: 'Pasted Sequence', circular: false, sequence: cleaned }
}
