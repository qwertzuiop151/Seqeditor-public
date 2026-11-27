// Where a DNA motif (an enzyme's recognition site or a motif typed by the user, IUPAC codes allowed) lies in a sequence. The ONE reader of "this motif, both strands": the Codon
// window's forbidden motifs and the Silent mutations window each had their own, and a motif written as RNA (AAUAAA) had to be repaired twice, once in each.
import { bpsToRegexString, reverseComplementSite } from './bpsToRegex'

/** One way a motif can read in a sequence: as written on the top strand, or its reverse complement on the bottom strand. */
export interface MotifReading {
  pattern: string
  strand: '+' | '-'
}

/** The readings of a motif that `findMotif` looks for: the motif on the top strand and, unless it is its own reverse complement, its reverse complement on the bottom strand. */
export function motifReadings(typed: string): MotifReading[] {
  // A motif written as RNA (AAUAAA) is read as DNA, U being T: the pattern held a literal U, which no base of a construct is (review finding cs1-09 = cs2-13).
  const motif = typed.replace(/U/gi, 'T')
  const rc = reverseComplementSite(motif)
  return rc.toUpperCase() === motif.toUpperCase()
    ? [{ pattern: motif, strand: '+' }]
    : [{ pattern: motif, strand: '+' }, { pattern: rc, strand: '-' }]
}

/**
 * Every occurrence of `motif` in `seq`, on BOTH strands, as 0-based inclusive ranges.
 *
 * A recognition site is double-stranded: a non-palindromic motif present on the bottom strand is
 * just as real as one on the top, and a tool that only scanned the given string would silently miss
 * half of them. Overlapping matches are found too (the expression looks ahead, so a match consumes nothing) — two overlapping sites are two sites and both have to be dealt with.
 */
export function findMotif(seq: string, motif: string): { start: number; end: number; strand: '+' | '-' }[] {
  const s = seq.toUpperCase()
  const out: { start: number; end: number; strand: '+' | '-' }[] = []
  for (const { pattern: pat, strand } of motifReadings(motif)) {
    const re = new RegExp(`(?=${bpsToRegexString(pat.toUpperCase())})`, 'gi')
    for (let m = re.exec(s); m; m = re.exec(s)) {
      out.push({ start: m.index, end: m.index + pat.length - 1, strand })
      re.lastIndex = m.index + 1
    }
  }
  return out.sort((a, b) => a.start - b.start || (a.strand === '+' ? -1 : 1))
}
