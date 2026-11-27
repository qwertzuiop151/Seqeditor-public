// The most bases the codon optimizer takes in one go: the size guard of the tool (codonTool.tsx) and the figure the window shows (CodonView.tsx). A file of its own, so that the tool and the window
// read ONE number without importing each other.

/**
 * The most the optimizer will take in one go. Calibrated by measurement, not guessed —
 * `optimizeSequence` is ~O(n³) and runs synchronously, so the cap IS the worst-case freeze:
 *
 *   bp     typical CDS    tandem-repeat (worst case)
 *   2000      151 ms          1 715 ms
 *   2500      582 ms          2 187 ms
 *   3000    1 002 ms          2 713 ms
 *   4000    1 184 ms          3 511 ms
 *   9000        —            33 827 ms   ← what the unguarded whole-plasmid path used to do
 *
 * 3 000 keeps a normal CDS around a second and the pathological case under three, and it is the
 * same threshold the enzymes dialog uses to stop drawing bases — one number for "this is more than
 * a region". Raising it means accepting a longer freeze; the real fix is scoring only the window a
 * codon swap can affect (see §16.1 of the review), after which this can go up or away.
 */
export const MAX_OPTIMIZE_BASES = 3000
