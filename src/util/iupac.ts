// The IUPAC nucleotide tables — the single source for every reverse-complement in the app and for what an ambiguity code stands for (the second table had been written out in
// three places). Kept in its own leaf module (no imports) so both the pure sequence code and the search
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

/**
 * The concrete bases an IUPAC code stands for (U is read as T). The order inside an ambiguity code is the order of OVE's own expansion of a recognition site (R is [ga], Y is [tc]):
 * the enzymes we build must read as the ones OVE builds, down to the text of the expression.
 */
export const IUPAC_BASES: Record<string, string> = {
  A: 'A', C: 'C', G: 'G', T: 'T', U: 'T',
  R: 'GA', Y: 'TC', S: 'GC', W: 'AT', K: 'GT', M: 'AC',
  B: 'GTC', D: 'GAT', H: 'ACT', V: 'GCA', N: 'AGCT',
}
