// What the Silent mutations window says of the sites it was asked to remove and has no (or not every) row for: a motif with no occurrence in the searched stretch, an occurrence that every
// rewrite removes only by creating a site of another listed motif, and a site that has no synonymous rewrite at all. Each sentence names the condition that was found.
import { formatNumber } from '../../util/formatNumber'

export interface NamedMotif {
  motif: string
  label?: string
}

/** An occurrence that only a rewrite creating a site of another listed motif would remove: its motif and its span in the construct, counted from 1. */
export interface BlockedSite {
  motif: string
  label: string
  from: number
  to: number
}

/** How many names or sites a sentence lists before it ends in an ellipsis. */
const LISTED = 8

const namesOf = (motifs: readonly NamedMotif[]) => motifs.map((m) => m.label || m.motif).join(', ')

/**
 * The sentences under the proposals of a removal.
 * - `absent`: motifs with no occurrence in the searched stretch, said where there is no row at all (`anyRow` false), as before.
 * - `blocked`: occurrences that have no row because every rewrite that removes them creates a site of another listed motif, said with or without other rows.
 * - the other motifs that are there and have no row: no synonymous rewrite removes them (Met and Trp have one codon each), said where there is no row at all.
 */
export function removalNotes({ motifs, absent, blocked, anyRow }: { motifs: readonly NamedMotif[]; absent: readonly NamedMotif[]; blocked: readonly BlockedSite[]; anyRow: boolean }): string[] {
  const notes: string[] = []
  if (!anyRow && absent.length) notes.push(`${namesOf(absent)}: no occurrence in the selected coding region.`)
  if (blocked.length) {
    const sites = blocked.slice(0, LISTED).map((b) => `${b.label} ${formatNumber(b.from)}-${formatNumber(b.to)}`)
    notes.push(`${sites.join(', ')}${blocked.length > LISTED ? ', …' : ''}: cannot be removed without creating a site of another listed motif.`)
  }
  if (!anyRow) {
    const blockedMotifs = new Set(blocked.map((b) => b.motif))
    const rest = motifs.filter((m) => !absent.includes(m) && !blockedMotifs.has(m.motif))
    if (rest.length) notes.push(`${namesOf(rest)}: cannot be removed by synonymous substitution (site within Met/Trp codons).`)
  }
  return notes
}
