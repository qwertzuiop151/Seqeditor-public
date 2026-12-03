// Which stretch of a PCR product is the molecule's own (the part it was made from) and which bases a primer added. One definition, read by the
// junction lines and by the assembly map: a molecule's bases lie in its product as one stretch, but NOT always all of them. A window of the
// junction that is not at the very end of a part leaves the bases between the window and the junction to the primer of the NEIGHBOUR, so the
// last bases of a part can be missing from its own product. The stretch is therefore found from the middle of the molecule and followed outwards
// while the bases agree, never by searching for the whole molecule.
import { oligoSegments } from './cloningViewModel'
import type { DesignedPrimer } from './cloningTypes'
import { mod } from '../../util/circular'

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

/**
 * Of the bases a primer put beyond the molecule in its product (in front of it when `front`, behind it otherwise), how many are the finished construct's OWN bases of the neighbouring part: the end of
 * the left neighbour in front, the start of the right one behind. An enzyme tail is cut off up to the spacer, but the overhang can lie inside the neighbour, and the oligo then carries the bases from the
 * overhang on (the last of them the neighbour's last base): they are not added bases, whichever the primer. `edge` is the index in the product where the molecule starts (front) or ends (behind), `room` how many
 * bases lie between that edge and the part of the tail that can never be the construct's own (`outerNonNative`), `at` the index in the construct where the molecule starts (front) or ends (behind). The bases are
 * compared with the construct itself, not with the planner's bookkeeping.
 */
export function neighbourOwnBases(product: string, construct: string, edge: number, room: number, at: number, front: boolean): number {
  const n = construct.length
  if (n === 0) return 0
  let k = 0
  while (k < room) {
    const pi = front ? edge - 1 - k : edge + k
    if (pi < 0 || pi >= product.length) break
    if (product[pi].toUpperCase() !== construct[front ? mod(at - 1 - k, n) : mod(at + k, n)].toUpperCase()) break
    k++
  }
  return k
}

/** The parts of the plan the construct stretch `[from, from + len)` (round the construct of length `n`) lies in, in construct order, with where in the stretch each begins and how long its piece is. */
export function partsOfStretch(parts: readonly { name: string; start: number; length: number }[], from: number, len: number, n: number): { name: string; offset: number; length: number }[] {
  const out: { name: string; offset: number; length: number }[] = []
  let done = 0
  while (done < len) {
    const pos = mod(from + done, n)
    const part = parts.find((x) => mod(pos - x.start, n) < x.length)
    if (!part) return []
    const take = Math.min(part.length - mod(pos - part.start, n), len - done)
    out.push({ name: part.name, offset: done, length: take })
    done += take
  }
  return out
}
