// Which stretch of a PCR product is the molecule's own (the part it was made from) and which bases a primer added. One definition, read by the
// junction lines and by the assembly map: a molecule's bases lie in its product as one stretch, but NOT always all of them. A window of the
// junction that is not at the very end of a part leaves the bases between the window and the junction to the primer of the NEIGHBOUR, so the
// last bases of a part can be missing from its own product. The stretch is therefore found from the middle of the molecule and followed outwards
// while the bases agree, never by searching for the whole molecule.
import { oligoSegments } from './cloningViewModel'
import type { DesignedPrimer } from './cloningTypes'

/**
 * How many bases at the OUTER end of an oligo's tail can never be the molecule's own, whatever the bases say: the clamp, the recognition site,
 * the spacer, a Gibson overlap. It keeps a base that happens to equal the next one of the molecule from moving the boundary outwards by chance.
 * The bases of a short part the primer carries ARE the molecule's own (the molecule is the host with its carried parts): the count stops there.
 */
export function outerNonNative(p: DesignedPrimer | undefined, enzyme: string | undefined): number {
  if (!p) return 0
  let n = 0
  for (const s of oligoSegments(p, enzyme, p.annealing.length)) {
    if (s.role === 'overhang' || s.role === 'template' || s.role === 'tail') break
    n += s.text.length
  }
  return n
}

/**
 * The stretch `[start, end)` of `full` (the PCR product) that is the molecule's own, or null when not even its middle is in the product.
 * `minLo` and `maxHi` bound it by the outer parts of the two tails (`outerNonNative`). `shift` maps a molecule index to a product index
 * (product = molecule + shift), so a consumer can place a feature of the molecule onto the product (the assembly map does, issue #192).
 */
export function moleculeStretch(full: string, molecule: string, minLo = 0, maxHi = full.length): { start: number; end: number; shift: number } | null {
  const w = Math.min(24, molecule.length)
  const mid = Math.max(0, Math.floor((molecule.length - w) / 2))
  const probe = molecule.slice(mid, mid + w)
  // The middle of the molecule can occur in the product more than once (a direct repeat, a microsatellite): every place it occurs is a way the molecule
  // can lie in the product, and the one that holds the most of the molecule's bases is where it lies (the others end where the copies differ).
  let best: { start: number; end: number; shift: number } | null = null
  for (let anchor = full.indexOf(probe); anchor >= 0; anchor = full.indexOf(probe, anchor + 1)) {
    const shift = anchor - mid // product index = molecule index + shift
    let start = anchor
    let end = anchor + w
    while (start - 1 >= minLo && start - 1 - shift >= 0 && full[start - 1] === molecule[start - 1 - shift]) start--
    while (end < maxHi && end - shift < molecule.length && full[end] === molecule[end - shift]) end++
    if (!best || end - start > best.end - best.start) best = { start, end, shift }
  }
  return best
}
