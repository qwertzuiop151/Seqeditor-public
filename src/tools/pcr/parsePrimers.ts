// Parse a pasted primer set into {name, sequence} records. Accepts three shapes, mixed freely:
//   FASTA        >oDC205 optional description        (name = first token after '>')
//                GAGTCTTCGCGGCCGCATTAGGCACCCCAGGCT
//   name + seq   oDC205<tab>GAGTCTTCGCGGCCGCATTAGG...   (a tab or a comma after the name)
//                oDC205   GAGTCTTCGCGGCCGCATTAGG...      (spaces only: the first word is the name when it holds a character that is no base)
//   bare seq     GAGTCTTCGCGGCCGCATTAGG...            (auto-named P1, P2, …)
// WHICH FIELD IS THE NAME (decision of 25.11.2026). A line with a TAB or a comma has its name in the FIRST FIELD, whatever letters it has ("MCS<tab>GATTACA..." is the primer MCS), and the
// rest is the sequence, its spaces and commas removed: an Excel paste and an order sheet separate the name from the sequence so, and a name of base letters only ("MCS", "ADH") must stay a name.
// A line with neither is read by the words: if EVERY word is made of bases only it is one sequence in blocks ("GAGTCTTCGC GGCCGCATTA GGCACCCCAG GCT", the way GenBank, SnapGene and order
// sheets print a sequence), so a name separated by spaces ONLY has to hold a character that is no base (a digit, an underscore, the letter o of oDC205). A name made of base letters
// alone and separated by spaces only ("MCS GATTACA...") is AMBIGUOUS and is read as a sequence: use a tab, a comma or a FASTA header. The FASTA header takes any name.
// Sequences may span multiple lines under a FASTA header. Non-base characters are tolerated by the matcher downstream (normalizeSeq strips them); here we only decide name vs sequence.
// Not read (unchanged): a line with a third column ("oDC205<tab>GAGT...<tab>62.1") and the 5'-...-3' notation.
import type { PcrPrimer } from './inSilicoPcr'

/** A primer as `parsePrimers` reads it. `autoNamed` is set on a name the parser gave itself (P1, P2, ...): that primer came without one. */
export type ParsedPrimer = PcrPrimer & { autoNamed?: true }

const isBases = (s: string) => /^[ACGTUNRYSWKMBDHVacgtunryswkmbdhv]+$/.test(s)
const looksLikeSeq = (s: string) => isBases(s.replace(/\s/g, ''))

export function parsePrimers(text: string): ParsedPrimer[] {
  const lines = text.split(/\r?\n/)
  const primers: ParsedPrimer[] = []
  let current: ParsedPrimer | null = null
  let auto = 0

  const flush = () => {
    if (current && current.sequence) primers.push(current)
    current = null
  }

  for (const raw of lines) {
    const line = raw.trim()
    if (!line) continue

    if (line.startsWith('>')) {
      flush()
      const named = line.slice(1).trim().split(/\s+/)[0]
      current = named ? { name: named, sequence: '' } : { name: `P${++auto}`, sequence: '', autoNamed: true }
      continue
    }

    // A tab or a comma ends the NAME, whatever letters it has; the rest is the sequence. This ends a FASTA record too: a line with a tab is the next entry, not a block of the sequence.
    const cut = line.search(/[\t,]/)
    if (cut > 0) {
      flush()
      const name = line.slice(0, cut).trim()
      const sequence = line.slice(cut + 1).replace(/[\s,]/g, '')
      if (name && isBases(sequence)) primers.push({ name, sequence })
      // else: the rest is no sequence (a third column, a header line): not a primer
      continue
    }

    // Inside a FASTA record, only PURE-sequence lines continue it; anything else (e.g. a
    // "name seq" line) ends the record and is handled as a standalone entry below.
    if (current) {
      if (looksLikeSeq(line)) {
        current.sequence += line.replace(/\s/g, '')
        continue
      }
      flush()
    }

    // Standalone line without tab and comma: a bare sequence (one block or several), or "name seq" separated by spaces.
    const parts = line.split(/\s+/)
    if (parts.every(isBases)) {
      primers.push({ name: `P${++auto}`, sequence: parts.join(''), autoNamed: true })
    } else if (parts.length >= 2 && looksLikeSeq(parts.slice(1).join(''))) {
      primers.push({ name: parts[0], sequence: parts.slice(1).join('') })
    }
    // else: unrecognized line, ignore
  }
  flush()
  return primers
}
