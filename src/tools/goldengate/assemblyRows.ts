// The rows behind the boxes beside the parts of the ring of the Golden Gate window (the assembly table of the window until 2.17.6), as one pure function of the assembly state: in ring order with the position of every part once a ring closes, otherwise chain by
// chain, and the plasmids that could not be placed after them. It was a memo inside the window component and was measured only through the window checks of the end-to-end gate.
import { formatNumber } from '../../util/formatNumber'
import { revComp } from '../../util/dna'
import type { PartDigest } from './assemble'
import type { AssemblyState } from './assemblyState'

export type AssemblyRow = { id: string; name: string; left: string; right: string; length?: number; span?: string; reversed?: boolean }

/** The length of the fragment of a part that runs from `left` to `right`, read either way round. */
const lengthOf = (d: PartDigest | undefined, left: string, right: string): number | undefined =>
  d?.fragments.find((f) => (f.left === left && f.right === right) || (revComp(f.right) === left && revComp(f.left) === right))?.length

/**
 * The rows of the assembly table, one list per block: where a ring closes, ONE block, the parts in ring order with their length and their position in the ring (`span`, 1-based, shared
 * overhangs counted once: a part's length ends before the overhang it shares with the next) and whether the ring has them reversed. Where none closes, one block per chain (the length of the
 * fragment the part contributes there), and a last block with the plasmids that are in no chain (no site, no overhang), so that nothing vanishes from the table.
 */
export function assemblyRowsOf(state: AssemblyState): AssemblyRow[][] {
  const digestOf = new Map(state.digests.map((d) => [d.part.id, d]))
  if (state.ring) {
    let pos = 1
    return [
      state.ring.placements.map((p) => {
        const span = `${formatNumber(pos)}-${formatNumber(pos + p.seq.length - 1)}`
        pos += p.seq.length
        return { id: p.part.id, name: p.part.name, left: p.left, right: p.right, length: p.seq.length, span, reversed: p.flipped }
      }),
    ]
  }
  const placed = new Set(state.chains.flatMap((c) => c.links.map((l) => l.partId)))
  const groups: AssemblyRow[][] = state.chains.map((c) =>
    c.links.map((l) => ({ id: l.partId, name: digestOf.get(l.partId)?.part.name ?? l.partId, left: l.left, right: l.right, length: lengthOf(digestOf.get(l.partId), l.left, l.right) })),
  )
  // plasmids that could not be placed (no site, no overhang) still appear, so nothing vanishes
  const rest = state.digests.filter((d) => !placed.has(d.part.id)).map((d) => ({ id: d.part.id, name: d.part.name, left: '', right: '' }))
  return rest.length ? [...groups, rest] : groups
}
