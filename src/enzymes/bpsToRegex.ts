// IUPAC recognition-site -> regex helpers for building custom / institute
// enzymes (BL-06). Mirrors the semantics of OVE's own `bpsToRegexString`
// (index.es.js) so enzymes we build are recognised identically by
// cutSequenceByRestrictionEnzyme, but computes the REVERSE regex correctly
// (OVE reverse-complements the already-expanded regex string, which mangles
// bracket groups for ambiguous sites — we reverse-complement the SITE first,
// then expand, yielding a valid regex in every case).

import { IUPAC_BASES, IUPAC_COMPLEMENT } from '../util/iupac'

/** Expand an IUPAC recognition site string into a regex string. */
export function bpsToRegexString(bps: string): string {
  let out = ''
  for (const raw of bps.toLowerCase()) {
    const expansion = IUPAC_BASES[raw.toUpperCase()]
    out += expansion && expansion.length > 1 ? `[${expansion.toLowerCase()}]` : raw
  }
  return out
}

/** The complement of one IUPAC base, in lower case; a character that is no base passes through. */
const complementOf = (ch: string): string => IUPAC_COMPLEMENT[ch.toUpperCase()]?.toLowerCase() ?? ch

/** Complement an IUPAC site WITHOUT reversing — for drawing the bottom strand aligned
 * base-for-base under the top strand (FB-24 enzyme builder). Unknown chars pass through. */
export function complementSite(site: string): string {
  let out = ''
  for (const ch of site.toLowerCase()) out += complementOf(ch)
  return out
}

/** Reverse-complement an IUPAC recognition site (not a regex). */
export function reverseComplementSite(site: string): string {
  let out = ''
  for (let i = site.length - 1; i >= 0; i--) {
    out += complementOf(site[i].toLowerCase())
  }
  return out
}

/** True when the string contains only characters OVE accepts in a site. */
export function isValidSite(site: string): boolean {
  return /^[atgcrykmswbdhvn]+$/i.test(site)
}
