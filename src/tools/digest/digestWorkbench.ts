// The pure rules of the Digest window (issue #206, 2026-11-19): one window for what Optimal digest,
// Manual digest and Compare digests each had a window for. A digest is plasmids x enzymes -> gel;
// the plasmids and the topology are the same for every question, and the only thing that differs is
// where the enzymes come from: suggested (a ranked list) or chosen by hand.
//
// No React and no enzyme data here, so the rules are tested without mounting anything.

/** Where the enzymes of the shown digest come from. */
export type EnzymeSource = 'suggested' | 'manual'

/** What the suggestions are ranked by. One plasmid has nothing to be told apart from, so its
 *  digests are ranked by how well the bands resolve; two or more are ranked by how well the digest
 *  distinguishes them. The number of plasmids decides, nothing else. */
export type SuggestionKind = 'none' | 'resolution' | 'discrimination'

export function suggestionKind(plasmidCount: number): SuggestionKind {
  if (plasmidCount <= 0) return 'none'
  return plasmidCount === 1 ? 'resolution' : 'discrimination'
}

interface NamedEnzyme {
  name: string
  aliases?: string[]
}

/**
 * The enzymes of a suggested digest, as the names the enzyme checklist ticks.
 *
 * A suggestion names the tubes of the kit sheet; the checklist lists the whole enzyme library and
 * compares names EXACTLY (`chosen.includes(e.name)`), so a name is handed over in the spelling the
 * library lists it under: its own entry first, an alias only where no entry carries the name. A
 * name the library does not know is kept as it is (the digest then reports it as not cutting, it
 * does not vanish). No enzyme is ticked twice.
 */
export function manualNamesFor(suggested: readonly string[], library: readonly NamedEnzyme[]): string[] {
  const out: string[] = []
  for (const raw of suggested) {
    const key = raw.trim().toLowerCase()
    if (!key) continue
    const own = library.find((e) => String(e.name).toLowerCase() === key)
    const viaAlias = own ? undefined : library.find((e) => (e.aliases ?? []).some((a) => String(a).toLowerCase() === key))
    const name = own?.name ?? viaAlias?.name ?? raw.trim()
    if (!out.includes(name)) out.push(name)
  }
  return out
}

/** The header button that opens the plasmid list (UI prototype N3): with one plasmid it leads to the comparison of plasmids, so it says
 *  so; with several it changes them. */
export function plasmidsButtonLabel(count: number): string {
  return count <= 1 ? 'Add plasmids to compare…' : 'Change plasmids…'
}

/** The line beside the window's name: which plasmids the digest is of. */
export function plasmidSummary(plasmids: readonly { title: string }[], lengthOfOnly: string): string {
  if (plasmids.length === 0) return 'no plasmid selected'
  if (plasmids.length === 1) return `${plasmids[0].title} · ${lengthOfOnly}`
  return plasmids.map((p) => p.title).join(' · ')
}
