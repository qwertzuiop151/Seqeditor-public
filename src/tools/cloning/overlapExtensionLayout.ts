// Where the tiles of a part made by overlap extension lie on the product of its PCR, and which stretches two neighbours of its chain share (the outer forward primer, the tiles, the outer reverse primer). ONE definition for the two places that draw it: the assembly
// map (every oligo of the plan is annotated there, the tiles included) and the row of the part in the junction area of the Custom cloning window (overlapExtensionLine.ts). Pure.
//
// The plan holds the tiles as oligos (`CloningPlan.primers`, listed in order along the part by `CloningPlan.made[].oligos`) and the product of the part's PCR as a sequence (`amplicons[].sequence`), made of the
// tiles. A tile that reads like the product is a top-strand oligo (`direction: 'forward'`), one that reads like its reverse complement a bottom-strand oligo: it lies over the bases it pairs with. Each tile is
// searched from the start of the one before, because the tiles stand in order along the part and a tile never begins before the one before it.
import { revComp } from '../../util/dna'
import { primersOfAmplicon } from './ampliconPrimers'
import type { CloningPlan, DesignedPrimer } from './cloningTypes'

type Amplicon = CloningPlan['amplicons'][number]

export interface TilePlacement {
  /** The oligo of the plan this tile is (an entry of `plan.primers`). */
  oligo: DesignedPrimer
  /** The number of the tile along the part (from 1) and how many tiles the part has. */
  number: number
  of: number
  /** The stretch of the product it lies over (0-based, inclusive), and its strand: 1 for a tile that reads like the product, -1 for one that reads like its reverse complement. */
  start: number
  end: number
  strand: 1 | -1
}

/**
 * The stretch that two neighbours of the chain share: the bases where they pair with each other. The chain is the outer forward primer (number 0), the tiles (numbers from 1) and the outer reverse primer
 * (the number after the last tile), so that k tiles have k + 1 overlaps.
 */
export interface TileOverlap {
  start: number
  end: number
  first: number
  second: number
}

/**
 * The tiles of the part that `amplicon` is the product of, each over the stretch of the product it pairs with, and the overlaps of every two neighbours of its chain: the outer forward primer, the tiles, the outer
 * reverse primer. An outer primer that is not on the product where its PCR puts it (its 5' end at the start of the product, the reverse one at its end) leaves out the overlap it would have. Null where the amplicon
 * is not that of a part made by overlap extension, or where a tile is not on the product (which a plan the planners made does not give: the caller then draws nothing, it never draws a tile at a place it was not found).
 */
export function tileLayoutOf(plan: CloningPlan, amplicon: Amplicon): { tiles: TilePlacement[]; overlaps: TileOverlap[] } | null {
  const made = plan.made?.find((m) => m.mode === 'overlap' && m.id === amplicon.moleculeId)
  if (!made) return null
  const product = amplicon.sequence.toUpperCase()
  const tiles: TilePlacement[] = []
  let from = 0
  for (const [k, index] of made.oligos.entries()) {
    const oligo = plan.primers[index]
    if (!oligo) return null
    const bases = oligo.sequence.toUpperCase()
    const strand = oligo.direction === 'forward' ? 1 : -1
    const at = product.indexOf(strand === 1 ? bases : revComp(bases), from)
    if (at < 0) return null
    tiles.push({ oligo, number: k + 1, of: made.oligos.length, start: at, end: at + bases.length - 1, strand })
    from = at + 1
  }
  // The chain: the outer forward primer (the start of the product), the tiles, the outer reverse primer (the end of the product). Each two neighbours lie on opposite strands and pair over what they both cover.
  const { forward, reverse } = primersOfAmplicon(plan, amplicon)
  const outerForward = forward && product.startsWith(forward.sequence.toUpperCase()) ? { start: 0, end: forward.sequence.length - 1 } : null
  const outerReverse = reverse && product.endsWith(revComp(reverse.sequence.toUpperCase())) ? { start: product.length - reverse.sequence.length, end: product.length - 1 } : null
  const chain = [outerForward, ...tiles, outerReverse]
  const overlaps: TileOverlap[] = []
  for (let k = 0; k + 1 < chain.length; k++) {
    const a = chain[k]
    const b = chain[k + 1]
    if (!a || !b) continue
    const start = Math.max(a.start, b.start)
    const end = Math.min(a.end, b.end)
    if (end >= start) overlaps.push({ start, end, first: k, second: k + 1 })
  }
  return { tiles, overlaps }
}

/** Who shares an overlap, in words: "tile 1 and tile 2", "the forward primer and tile 1", "tile 4 and the reverse primer" (`tiles` is the number of tiles of the part). */
export function overlapParties(x: TileOverlap, tiles: number): string {
  const name = (n: number): string => (n === 0 ? 'the forward primer' : n === tiles + 1 ? 'the reverse primer' : `tile ${n}`)
  return `${name(x.first)} and ${name(x.second)}`
}
