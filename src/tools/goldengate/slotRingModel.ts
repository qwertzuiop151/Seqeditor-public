// The slots of an overhang system as a RING, and which of them the chosen parts occupy: the model of the small ring map of the Modular cloning window. The system names its overhangs in order (GreenGate: A to H);
// the stretch between two neighbouring overhangs is a SLOT, and the last overhang runs round to the first, so the slots make one circle. A chosen part covers the slots from its left overhang to its right one,
// walking forward round the ring (a module from A to B covers one slot, the vector from G to A covers G to H and H to A). Pure: the window draws what this returns, and nothing here knows a particular system.
import { revComp } from '../../util/dna'
import type { UsedLink } from './fragmentIndex'
import type { OverhangSystem } from './overhangSystems'

export interface RingJunction {
  seq: string
  /** What the system calls the overhang, else its bases. */
  label: string
  /** True where a chosen part runs across this overhang (the vector from G to A runs across H): it is no seam of the ring then, and the map does not name it. */
  inside: boolean
}

export type RingSegment =
  | { kind: 'empty'; from: number; to: number }
  | { kind: 'part'; from: number; to: number; partId: string; name: string }

export interface UnplacedPart {
  partId: string
  name: string
  why: 'unknown overhang' | 'slot taken'
}

export interface SlotRingModel {
  junctions: RingJunction[]
  /** The whole circle once, in the order of the system. `from` and `to` are junction indices; a segment runs forward from `from` to `to` (wrapping past the last junction). Every empty slot is a segment of its own. */
  segments: RingSegment[]
  /** Parts that cannot stand on this ring: an overhang the system does not know (in either reading), or a slot that another part holds. */
  unplaced: UnplacedPart[]
  slotCount: number
  filledSlots: number
}

/** The part of a ring that is closed: no slot is empty and no part is left out. */
export const ringIsFull = (m: SlotRingModel): boolean => m.slotCount > 0 && m.filledSlots === m.slotCount

/**
 * `links`: the slots the chosen parts occupy (`AssemblyState.used`), `nameOf`: the name of a part by its id. A part is read in the direction of the system (its left overhang before its right one);
 * one stored the other way round (its reverse complements named by the system) is turned. Where two parts claim the same slot the first one keeps it.
 */
export function slotRingOf(system: OverhangSystem | undefined, links: readonly UsedLink[], nameOf: (partId: string) => string): SlotRingModel {
  const overhangs = system?.overhangs ?? []
  const n = overhangs.length
  const junctions: RingJunction[] = overhangs.map((o) => ({ seq: o.seq, label: o.name || o.seq, inside: false }))
  if (n < 2) return { junctions, segments: [], unplaced: [], slotCount: 0, filledSlots: 0 }
  const index = new Map(overhangs.map((o, i) => [o.seq, i]))
  const owner = new Array<number>(n).fill(-1)
  const placed: { from: number; to: number; partId: string }[] = []
  const unplaced: UnplacedPart[] = []
  for (const link of links) {
    const name = nameOf(link.partId)
    let from = index.get(link.left)
    let to = index.get(link.right)
    if (from === undefined || to === undefined) {
      from = index.get(revComp(link.right))
      to = index.get(revComp(link.left))
    }
    if (from === undefined || to === undefined || from === to) {
      unplaced.push({ partId: link.partId, name, why: 'unknown overhang' })
      continue
    }
    const slots: number[] = []
    for (let k = from; k !== to; k = (k + 1) % n) slots.push(k)
    if (slots.some((k) => owner[k] !== -1)) {
      unplaced.push({ partId: link.partId, name, why: 'slot taken' })
      continue
    }
    slots.forEach((k) => (owner[k] = placed.length))
    placed.push({ from, to, partId: link.partId })
  }
  junctions.forEach((j, k) => {
    const before = owner[(k + n - 1) % n]
    j.inside = before !== -1 && before === owner[k]
  })
  const segments: RingSegment[] = []
  // walk the slots in order; a part is written where its first slot is met (a part that wraps past the last junction is met at its first slot, which may stand late in the walk)
  const written = new Set<number>()
  for (let k = 0; k < n; k++) {
    const o = owner[k]
    if (o === -1) segments.push({ kind: 'empty', from: k, to: (k + 1) % n })
    else if (!written.has(o)) {
      written.add(o)
      segments.push({ kind: 'part', from: placed[o].from, to: placed[o].to, partId: placed[o].partId, name: nameOf(placed[o].partId) })
    }
  }
  return { junctions, segments, unplaced, slotCount: n, filledSlots: owner.filter((o) => o !== -1).length }
}

/**
 * What the search field of the window holds after a click on an empty slot: "G>", the fragments that START at the overhang G (the name of the overhang where the search can read it, else its bases). The slot is
 * between its two overhangs, and what can fill it begins at the first of them; a fragment that only ENDS there is no candidate for it.
 */
export const slotSearchText = (m: SlotRingModel, s: RingSegment): string => {
  const j = m.junctions[s.from]
  return `${/^[^>\-→\s]+$/.test(j.label) ? j.label : j.seq}>`
}
