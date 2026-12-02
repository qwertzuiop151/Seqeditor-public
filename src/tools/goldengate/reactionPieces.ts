// The DNA pieces of a closed ring as the volume calculation (cloning/digestionLigationVolumes.ts) takes them: one piece per plasmid, the whole plasmid in the tube,
// and which of them is the backbone. Facts from the ring only; the amounts and the rounding are the calculation's.
import { DEFAULT_CONC_NG_PER_UL, type DnaPiece } from '../cloning/digestionLigationVolumes'
import { featureTouchesExtent, type Placement, type Ring } from './assemble'

export interface BackboneChoice {
  partId: string
  /** What named it: the one plasmid whose link carries an origin of replication, or the one link that runs back from the last overhang of the system to the first. */
  by: 'overhangs' | 'origin'
}

/** The part of the plasmid that enters the ring: the top strand of the fragment where the part lies forward, the bottom strand where it lies reversed (as `productOf` takes it). */
const extentOf = (p: Placement): [number, number] => (p.flipped ? [p.fragment.botStart, p.fragment.botLen] : [p.fragment.topStart, p.fragment.topLen])

const carriesAnOrigin = (p: Placement): boolean => {
  const [start, len] = extentOf(p)
  return p.part.features.some((f) => f.type.toLowerCase() === 'rep_origin' && featureTouchesExtent(f, start, len, p.part.sequence.length))
}

const distinct = (ps: readonly Placement[]): string[] => [...new Set(ps.map((p) => p.part.id))]

/**
 * The backbone of a ring: the piece that carries the vector (origin of replication and resistance) into the product. It is the plasmid whose link carries an origin of replication, because
 * that is what makes a plasmid a vector; measured on the real GreenGate kit (dev/golden-gate/backbone-of-ring-against-the-origin-of-replication-gate-real-kit.mjs) this names the vector in every ring
 * in which exactly one link carries an origin.
 * Where no link carries an origin, or several do, the position names it: in the ring as the window shows it (read in the direction the system names its overhangs, starting at the first of them)
 * every link runs on to a later overhang except the backbone of most assemblies, which runs back from the last overhang to the first (G to A in GreenGate). That link is taken where it is the only one
 * that runs back and, where several links carry an origin, one of them. The position alone is not the rule: in supermodule N of the GreenGate kit the vector runs from G to H and a module of the kit
 * runs back from H to A. Null where neither names exactly one link; the user then chooses.
 */
export function backboneOfRing(ring: Ring, order: ReadonlyMap<string, number>): BackboneChoice | null {
  const withOrigin = distinct(ring.placements.filter(carriesAnOrigin))
  if (withOrigin.length === 1) return { partId: withOrigin[0], by: 'origin' }
  const back = distinct(
    ring.placements.filter((p) => {
      const l = order.get(p.left)
      const r = order.get(p.right)
      return l !== undefined && r !== undefined && r < l
    }),
  )
  if (back.length === 1 && (withOrigin.length === 0 || withOrigin.includes(back[0]))) return { partId: back[0], by: 'overhangs' }
  return null
}

/**
 * The pieces of the reaction: the backbone first, then the other plasmids in ring order, each plasmid once (one that gives two fragments of the ring is one piece). The length is that of the
 * whole plasmid, which is what is pipetted. `concOf` holds the stocks the user has stated (by plasmid id); every other one is taken to be `defaultConc`.
 */
export function piecesOfRing(ring: Ring, backboneId: string | null, concOf: ReadonlyMap<string, number> = new Map(), defaultConc = DEFAULT_CONC_NG_PER_UL): DnaPiece[] {
  const seen = new Set<string>()
  const pieces: DnaPiece[] = []
  for (const p of ring.placements) {
    if (seen.has(p.part.id)) continue
    seen.add(p.part.id)
    pieces.push({ id: p.part.id, name: p.part.name, bp: p.part.sequence.length, concNgPerUl: concOf.get(p.part.id) ?? defaultConc, role: p.part.id === backboneId ? 'backbone' : 'insert' })
  }
  return [...pieces.filter((p) => p.role === 'backbone'), ...pieces.filter((p) => p.role === 'insert')]
}
