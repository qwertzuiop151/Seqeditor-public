// The geometry of a Type IIS enzyme as the planners read it: where its site lies, how far its cut is from it, how long the overhang is, and the clamp and spacer of the tail of the primers
// that carry the site (the lab's own tail layouts). Read from the enzyme library or from the user's own enzymes of the enzyme manager, never typed.
import type { Enzyme } from '../../enzymes/enzymeTypes'
import { getKnownEnzyme } from '../../enzymes/enzymeData'
import { getCustomEnzymes } from '../../enzymes/enzymeStorage'

export interface EnzymeGeometry {
  /** The name the plan uses. */
  name: string
  enzyme: Enzyme
  /** Recognition site, upper case. */
  site: string
  /** Bases between the end of the site and the top-strand cut. */
  spacerLen: number
  overhangLen: number
  /** 5' clamp and spacer of the tail, forward and reverse. */
  clampF: string
  clampR: string
  spacerF: string
  spacerR: string
}

// The tail layouts of the lab's own tailed primers (BsaI after oDC214/215/218/219: clamp, site, 1 nt spacer, overhang;
// PaqCI after oDC114/115: TCTT or AAGC, site, 4 nt spacer, overhang). Another enzyme gets the BsaI layout with its own
// spacer length.
const LAB_LAYOUT: Record<string, { clampF: string; clampR: string; spacerF: string; spacerR: string }> = {
  AarI: { clampF: 'TCTT', clampR: 'AAGC', spacerF: 'TTGT', spacerR: 'ATTC' },
}

/** The enzyme of that name among the user's own (the enzyme manager's "custom enzymes"), or undefined. */
function customEnzymeNamed(name: string): Enzyme | undefined {
  const wanted = name.trim().toLowerCase()
  return Object.values(getCustomEnzymes()).find((e) => e?.name?.toLowerCase() === wanted)
}

export function enzymeGeometry(name: string): EnzymeGeometry | null {
  // an enzyme the library knows, or one the user made in the enzyme manager (a Type IIS enzyme of their own is offered to the window and is used like any other: the library is asked first, so the common path reads nothing else)
  const enzyme = getKnownEnzyme(name) ?? customEnzymeNamed(name)
  if (!enzyme) return null
  const site = enzyme.site.toUpperCase()
  if (/[^ACGT]/.test(site)) return null
  const spacerLen = enzyme.topSnipOffset - site.length
  const overhangLen = enzyme.bottomSnipOffset - enzyme.topSnipOffset
  if (spacerLen < 0 || overhangLen <= 0) return null
  const lab = LAB_LAYOUT[enzyme.name] ?? LAB_LAYOUT[(enzyme.aliases ?? []).find((a) => LAB_LAYOUT[a]) ?? '']
  const generic = { clampF: 'ACTG', clampR: 'TACG', spacerF: 'GAGAGAGAGAGAGAGA'.slice(0, spacerLen), spacerR: 'ATATATATATATATAT'.slice(0, spacerLen) }
  const layout = lab ?? generic
  return {
    name,
    enzyme,
    site,
    spacerLen,
    overhangLen,
    clampF: layout.clampF,
    clampR: layout.clampR,
    spacerF: layout.spacerF.slice(0, spacerLen).padEnd(spacerLen, 'A'),
    spacerR: layout.spacerR.slice(0, spacerLen).padEnd(spacerLen, 'T'),
  }
}
