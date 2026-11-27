// What the enzyme control of Custom cloning offers and what its state means, as pure functions (the component is a .tsx the node tests cannot load).
//
// 03.11.2026, on the first version of issue #191, where every candidate stood as a chip, all of them selected: it makes no
// sense to treat isoschizomers differently when they recognise the same sequence, and chips to
// choose from make no sense when all of them are always chosen. Two consequences, both here:
//   1. ONE entry per enzyme. Names that cut alike (BbsI, BpuAI, BpiI) are one row, shown under the spelling of the kit sheet; the other names are
//      only ways to find it.
//   2. The choice is "every candidate" (null) or a RESTRICTION (a list). Nothing is selected by default, so nothing is shown as selected.
import type { EnzymeOption } from '../../enzymes/EnzymeCombobox'
import { defaultCandidates, enzymeGroups } from './enzymeRanking'

/** null = every candidate (nothing restricted); a list = only these enzymes. An empty list never exists: it would mean "no enzyme at all". */
export type EnzymeChoiceValue = string[] | null

/** The rows the chooser lists: one per enzyme, sorted by name. `defs` are the usable enzymes of the library (name + recognition site). */
export function offeredEnzymes(defs: readonly { name: string; site?: string }[]): EnzymeOption[] {
  const sites = new Map(defs.map((d) => [d.name.toLowerCase(), (d.site || '').toUpperCase()]))
  return enzymeGroups(defs.map((d) => d.name))
    .map((g) => ({ name: g.name, site: sites.get(g.name.toLowerCase()) || g.site, aliases: g.names.filter((n) => n !== g.name) }))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
}

/** The candidates an unrestricted choice stands for, in the order the planners try them (an overhang that holds, one name per cut). */
export const candidateNames = (offered: readonly EnzymeOption[]): string[] => defaultCandidates(offered.map((o) => o.name))

/** What the chooser hands back becomes a choice: an empty list is "every candidate" again, never "none". */
export const choiceFromList = (next: string[]): EnzymeChoiceValue => (next.length ? next : null)

/** The enzymes the planners are given. */
export const enzymesOf = (choice: EnzymeChoiceValue, candidates: string[]): string[] => choice ?? candidates

/** A remembered choice, with every name resolved to the row that carries it (by its name or one of its other names); unknown names are dropped. */
export function restoreChoice(stored: unknown, offered: readonly EnzymeOption[]): EnzymeChoiceValue {
  if (!Array.isArray(stored)) return null
  const out: string[] = []
  for (const n of stored) {
    if (typeof n !== 'string') continue
    const key = n.toLowerCase()
    const row = offered.find((o) => o.name.toLowerCase() === key || (o.aliases ?? []).some((a) => a.toLowerCase() === key))
    if (row && !out.includes(row.name)) out.push(row.name)
  }
  return choiceFromList(out)
}
