// IUPAC recognition-site -> regex helpers for building custom / institute
// enzymes (BL-06). Mirrors the semantics of OVE's own `bpsToRegexString`
// (index.es.js) so enzymes we build are recognised identically by
// cutSequenceByRestrictionEnzyme, but computes the REVERSE regex correctly
// (OVE reverse-complements the already-expanded regex string, which mangles
// bracket groups for ambiguous sites — we reverse-complement the SITE first,
// then expand, yielding a valid regex in every case).

/** IUPAC ambiguity code -> the set of concrete bases it expands to. */
const IUPAC_TO_BASES: Record<string, string> = {
  r: 'ga',
  y: 'tc',
  k: 'gt',
  m: 'ac',
  s: 'gc',
  w: 'at',
  b: 'gtc',
  d: 'gat',
  h: 'act',
  v: 'gca',
  n: 'agct',
}

/** Complement of each IUPAC base (used for reverse-complementing sites). */
const IUPAC_COMPLEMENT: Record<string, string> = {
  a: 't',
  t: 'a',
  u: 'a',
  c: 'g',
  g: 'c',
  r: 'y',
  y: 'r',
  k: 'm',
  m: 'k',
  s: 's',
  w: 'w',
  b: 'v',
  v: 'b',
  d: 'h',
  h: 'd',
  n: 'n',
}

/** Expand an IUPAC recognition site string into a regex string. */
export function bpsToRegexString(bps: string): string {
  let out = ''
  for (const raw of bps.toLowerCase()) {
    const expansion = IUPAC_TO_BASES[raw]
    out += expansion ? `[${expansion}]` : raw
  }
  return out
}

/** Complement an IUPAC site WITHOUT reversing — for drawing the bottom strand aligned
 * base-for-base under the top strand (FB-24 enzyme builder). Unknown chars pass through. */
export function complementSite(site: string): string {
  let out = ''
  for (const ch of site.toLowerCase()) out += IUPAC_COMPLEMENT[ch] ?? ch
  return out
}

/** Reverse-complement an IUPAC recognition site (not a regex). */
export function reverseComplementSite(site: string): string {
  let out = ''
  for (let i = site.length - 1; i >= 0; i--) {
    const ch = site[i].toLowerCase()
    out += IUPAC_COMPLEMENT[ch] ?? ch
  }
  return out
}

/** True when the string contains only characters OVE accepts in a site. */
export function isValidSite(site: string): boolean {
  return /^[atgcrykmswbdhvn]+$/i.test(site)
}
