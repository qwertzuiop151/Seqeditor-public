// The reaction of the assembly on screen: the closed ring read as the DNA pieces of a digestion-ligation (goldengate/reactionPieces.ts), the backbone named (by the user, else by the ring), and the volumes
// calculated (cloning/digestionLigationVolumes.ts). Pure: the window keeps the choices (the backbone the user named, the stocks the user stated) and the settings, and draws what this returns.
import { digestionLigation, type DigestionLigation, type DnaPiece, type ReactionSettings } from '../cloning/digestionLigationVolumes'
import type { Ring } from './assemble'
import { backboneOfRing, piecesOfRing } from './reactionPieces'

export interface ReactionChoice {
  /** The plasmid the user named as the backbone, or null where they have not. It counts where it is in the ring. */
  backboneId: string | null
  /** The stocks the user stated, in ng/uL by plasmid id. */
  concOf: ReadonlyMap<string, number>
}

export interface AssemblyReaction {
  /** The backbone and who named it: the user, or the ring (the origin of replication it carries, or the way it runs). Null where no plasmid is named; every piece is then an insert. */
  backbone: { partId: string; by: 'chosen' | 'origin' | 'overhangs' } | null
  pieces: DnaPiece[]
  calc: DigestionLigation
}

export function reactionOfAssembly(ring: Ring, order: ReadonlyMap<string, number>, choice: ReactionChoice, settings: ReactionSettings): AssemblyReaction {
  const named = choice.backboneId !== null && ring.placements.some((p) => p.part.id === choice.backboneId) ? { partId: choice.backboneId, by: 'chosen' as const } : null
  const backbone = named ?? backboneOfRing(ring, order)
  const pieces = piecesOfRing(ring, backbone?.partId ?? null, choice.concOf)
  return { backbone, pieces, calc: digestionLigation(pieces, settings) }
}
