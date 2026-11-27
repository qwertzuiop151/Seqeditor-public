// The IUPAC nucleotide complement table — the single source for every reverse-complement in the
// app. Kept in its own leaf module (no imports) so both the pure sequence code and the search
// index can use it without pulling anything else in.
//
// R/Y = purine/pyrimidine, S/W = strong/weak pairing, K/M = keto/amino, B/D/H/V = "not A/C/G/T",
// N = any. Complementing swaps each with its partner: a purine's complement is a pyrimidine, so
// R↔Y; S and W and N are self-complementary.
export const IUPAC_COMPLEMENT: Record<string, string> = {
  A: 'T', C: 'G', G: 'C', T: 'A', U: 'A',
  R: 'Y', Y: 'R', S: 'S', W: 'W', K: 'M', M: 'K',
  B: 'V', V: 'B', D: 'H', H: 'D', N: 'N',
}
