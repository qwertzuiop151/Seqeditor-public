// A system names its enzyme; this finds the definition (name or any alias, the user's own enzymes
// included), the same source the enzyme panel and the digests draw from. And it lists the enzymes a
// system may be given, so that the enzyme is chosen from them and never typed.
import { EXTRA_ENZYME_ALIASES, getAllEnzymeDefs, getKnownEnzyme } from '../../enzymes/enzymeData'
import { getCustomEnzymes } from '../../enzymes/enzymeStorage'
import type { Enzyme } from '../../enzymes/enzymeTypes'
import type { EnzymeOption } from '../../enzymes/EnzymeCombobox'

export function resolveEnzyme(name: string): Enzyme | undefined {
  const wanted = name.trim().toLowerCase()
  if (!wanted) return undefined
  const custom = getAllEnzymeDefs(getCustomEnzymes()).find(
    (e) => e.name.toLowerCase() === wanted || (e.aliases ?? []).some((a) => a.toLowerCase() === wanted),
  )
  const found = custom ?? getKnownEnzyme(name.trim())
  // Found by an ALIAS: the definition is the canonical enzyme's, but the window names it as the user did (PaqCI, not AarI).
  return found && found.name.toLowerCase() !== wanted ? { ...found, name: name.trim() } : found
}

/**
 * Does the enzyme cut OUTSIDE its recognition site and leave a 5' overhang? That is what makes a single-enzyme Golden Gate grammar
 * possible at all: the overhang is free to be chosen, and the site is gone from the product. The same test as the planners of
 * Custom cloning apply (enzymeGeometry.ts enzymeGeometry: spacer >= 0, overhang > 0, a site of A, C, G and T only).
 */
const cutsOutsideWithOverhang = (e: Enzyme): boolean => {
  const site = (e.site || '').toUpperCase()
  return /^[ACGT]+$/.test(site) && e.topSnipOffset >= site.length && e.bottomSnipOffset > e.topSnipOffset
}

/** The enzymes a system may be cut with, by name, sorted; the lab's own names (PaqCI for AarI) are offered under that name. */
export function systemEnzymeOptions(): EnzymeOption[] {
  const usable = getAllEnzymeDefs(getCustomEnzymes()).filter(cutsOutsideWithOverhang)
  const out: EnzymeOption[] = usable.map((e) => ({ name: e.name, site: e.site.toUpperCase() }))
  for (const [alias, of] of EXTRA_ENZYME_ALIASES) {
    const base = usable.find((e) => e.name.toLowerCase() === of.toLowerCase())
    if (base) out.push({ name: alias, site: base.site.toUpperCase() })
  }
  return out.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
}
