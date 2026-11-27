// issue #142 — a primer taken from the MAP ("Pick from map", or a primer's right-click → PCR check)
// carries only the bases annotated on the construct, i.e. the part that binds. An oligo ordered with
// a 5' tail is longer, the tail is built into the product, and the product length came out short by
// exactly the tail (pDC126f with two of its primers: 4498 bp from the map, 4520 bp from the table).
//
// The oligo table knows the whole oligo, and the map annotation carries its NAME. The rule
// (14.10.2026): a map primer whose name is in a loaded table IS that table oligo; one that is in no
// table stays as the map has it (a tail of at most a few dozen nt is then missing, and nothing can
// recover it). Measured over the 188-file corpus with the lab tables
// (dev/oligo-tables/map-primer-tail-census.mjs): of 1699 primer annotations, 584 are named like a
// table oligo; 552 are the whole oligo, 19 are its 3' end with a 4-17 nt tail missing, 13 differ
// otherwise (an edited or clipped annotation), and those 32 now take the table's sequence.
import type { PcrPrimer } from './inSilicoPcr'

const bases = (s: string) => s.replace(/[^A-Za-z]/g, '').toUpperCase()

/** PURE: the table oligo of the same name (case- and space-insensitive), else the map primer as is. */
export function withOligoTail(primer: PcrPrimer, oligos: ReadonlyArray<{ name: string; sequence: string }>): PcrPrimer {
  const key = primer.name.trim().toLowerCase()
  const oligo = oligos.find((o) => o.name.trim().toLowerCase() === key)
  if (!oligo) return primer
  const full = bases(oligo.sequence)
  return full && full !== bases(primer.sequence) ? { name: primer.name, sequence: full } : primer
}
