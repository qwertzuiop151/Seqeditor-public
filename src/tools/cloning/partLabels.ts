// The short label a part carries in every overview of the Custom cloning window: "PCR 1", "PCR 2" ... by the place of the part in the user's list, the number the ring, the cards and the chips of the section Steps
// already use (the user's wish of 08.12.2026: the overviews say PCR 1, 2, 3 and not the long file names; the full name stands in the card of the part, which a click on a label brings up).
// A part that no PCR makes is not called a PCR: annealed oligos and a short part that rides on a primer are "Part N".
import type { Junction } from './cloningTypes'
import { escapeRe } from './primerNames'

export interface PartMaking {
  madeBy?: string
  /** The part is carried on the primer of a neighbour: no PCR of its own. */
  carried?: boolean
}

/** "PCR 3" for the part at `index` of the list (0-based), "Part 3" where no PCR makes it. */
export function partLabel(index: number, making: PartMaking = {}): string {
  return making.madeBy === 'annealed' || making.carried ? `Part ${index + 1}` : `PCR ${index + 1}`
}

/** A part of the list with the label the overviews tell it by. */
export interface LabelledPart {
  id: string
  name: string
  label: string
}

/**
 * The parts of the list with their labels, for the texts the planners wrote with the names of the parts in them. A name that two parts share (or an empty one) is left out: a text that holds it keeps the name as it
 * is, so that a label is never put on the wrong part.
 */
export function labelledPartsOf(parts: readonly { id: string; name?: string; madeBy?: string }[], carried: ReadonlySet<string>): LabelledPart[] {
  const count = new Map<string, number>()
  for (const p of parts) if (p.name) count.set(p.name, (count.get(p.name) ?? 0) + 1)
  const out: LabelledPart[] = []
  parts.forEach((p, i) => {
    if (p.name && count.get(p.name) === 1) out.push({ id: p.id, name: p.name, label: partLabel(i, { madeBy: p.madeBy, carried: carried.has(p.id) }) })
  })
  return out
}

export type NameSegment = { text: string } | { part: LabelledPart }

/**
 * A name a planner gave a molecule ("S1", "P1 + P2", "S1 + Linker (1 of 2)") as the stretches that stay plain text and the parts it names. A part is found by its whole name (not inside a longer word), the longer
 * name first, so that a name that contains another is not eaten by it.
 */
export function segmentsOfName(name: string, parts: readonly LabelledPart[]): NameSegment[] {
  if (!parts.length || !name) return [{ text: name }]
  const byName = new Map(parts.map((p) => [p.name, p]))
  const names = [...byName.keys()].sort((a, b) => b.length - a.length)
  const re = new RegExp(`(?<![A-Za-z0-9_])(?:${names.map(escapeRe).join('|')})(?![A-Za-z0-9_])`, 'g')
  const out: NameSegment[] = []
  let at = 0
  for (const m of name.matchAll(re)) {
    const from = m.index ?? 0
    if (from > at) out.push({ text: name.slice(at, from) })
    out.push({ part: byName.get(m[0])! })
    at = from + m[0].length
  }
  if (at < name.length) out.push({ text: name.slice(at) })
  return out
}

/** The text of segments, each part told by its label. */
export const textOfSegments = (segments: readonly NameSegment[]): string => segments.map((s) => ('part' in s ? s.part.label : s.text)).join('')

/** A molecule name with the parts in it told by their labels ("S1 + Linker (1 of 2)" is "PCR 1 + Part 2 (1 of 2)"). */
export const labelledName = (name: string, parts: readonly LabelledPart[]): string => textOfSegments(segmentsOfName(name, parts))

/**
 * The note of a junction ("last 20 bases of S1, carried by the forward primer of S3") with the two molecule names the planner wrote into it told by the labels of their parts. Only those two names are looked at: the
 * words around them are never taken for a part.
 */
export function labelledWhere(junction: Pick<Junction, 'where' | 'leftPart' | 'rightPart'>, parts: readonly LabelledPart[]): string {
  const names = [...new Set([junction.leftPart, junction.rightPart])].filter(Boolean).sort((a, b) => b.length - a.length)
  if (!names.length) return junction.where
  const re = new RegExp(names.map(escapeRe).join('|'), 'g')
  return junction.where.replace(re, (m) => labelledName(m, parts))
}
