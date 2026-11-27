// Curated enzyme sets + custom-enzyme builder for BL-06.
//
// The CRITICAL requirement is that BsaI, BbsI and the other Type IIS (Golden
// Gate) enzymes are available. They ALREADY exist in @teselagen/sequence-utils'
// `aliasedEnzymesByName` (and OVE's bundled `defaultEnzymesByName`, 267
// enzymes) — the author's "missing" report was a DISPLAY issue (OVE's default
// cut-site filter shows only single cutters, hiding multi-cut Type IIS
// sites). This module sources the canonical, correct enzyme definitions
// straight from sequence-utils so we never hand-transcribe recognition sites,
// and only synthesises enzymes for genuinely custom / institute entries.

import { aliasedEnzymesByName, defaultEnzymesByName } from '@teselagen/sequence-utils'
import type { Enzyme, EnzymesByName } from './enzymeTypes'
import { bpsToRegexString, reverseComplementSite } from './bpsToRegex'
import { LAB_STOCK_ENZYME_NAMES } from './labStockEnzymes'

type RawEnzyme = Partial<Enzyme> & { name?: string; site?: string }

const RAW_ALIASED = aliasedEnzymesByName as Record<string, RawEnzyme>

/**
 * Names the lab uses that the library does not list, HARD-CODED (2026-10-22). Each pair is
 * [alias, the library's name]. PaqCI is NEB's name for AarI (CACCTGC, cut 4/8, a 4-nt overhang); the lab's
 * annotations write "PaqCI (=AarI)", and a GreenGate 2.0 / GreenBraid system names its level-2 enzyme PaqCI.
 * Without the pair, `getKnownEnzyme('PaqCI')` was empty and a system naming it said "Unknown enzyme". The library
 * keeps one entry per NAME (a lookup by Eco31I returns an entry called Eco31I, not BsaI), and so does this: a
 * lookup by PaqCI returns AarI's definition under the name PaqCI, so the name a view prints is the one the user
 * typed (issue #82), and the cut sites are keyed by it.
 */
export const EXTRA_ENZYME_ALIASES: readonly (readonly [string, string])[] = [['PaqCI', 'AarI']]
const aliasesAddedTo = (name: string | undefined): string[] =>
  EXTRA_ENZYME_ALIASES.filter(([, of]) => of.toLowerCase() === (name ?? '').toLowerCase()).map(([alias]) => alias)
const RAW_DEFAULT = defaultEnzymesByName as Record<string, RawEnzyme>

/**
 * The universe the app OFFERS: OVE's 267 defaults plus the lab's own FastDigest kit.
 *
 * `defaultEnzymesByName` alone was the bug. It is 267 entries out of the 3732 in
 * `aliasedEnzymesByName`, and 86 of the lab's 143 kit enzymes are not among them — AgeI, Acc65I,
 * BclI, AciI, Esp3I, RsaI, HpaII, NsiI and more. They are physically on the shelf here and simply
 * could not be found in the program. (The first count of this said 63; that came from a throwaway
 * script whose alias-splitting regex was mangled by shell escaping. 86 is measured inside the module
 * against the library's own data.) The whole 3732 is not the answer either: it is mostly isoschizomers of the same few
 * sites, and a 3732-row checklist is not usable. So: the defaults, plus what the lab stocks.
 *
 * Definitions still come from the library — never hand-transcribed — so a kit entry that the library
 * does not know is DROPPED here rather than invented. `labStockEnzymes.test.ts` fails if that ever
 * happens, so a silent hole is not possible.
 */
const RAW_UNIVERSE: Record<string, RawEnzyme> = (() => {
  const out: Record<string, RawEnzyme> = { ...RAW_DEFAULT }
  for (const name of LAB_STOCK_ENZYME_NAMES) {
    const key = name.toLowerCase()
    if (out[key]) continue
    const raw = RAW_ALIASED[key]
    if (raw?.name && raw.forwardRegex && raw.reverseRegex) out[key] = raw
  }
  for (const [alias, of] of EXTRA_ENZYME_ALIASES) {
    const key = of.toLowerCase()
    if (out[key]) out[key] = { ...out[key], aliases: [...(out[key].aliases ?? []), alias] }
  }
  return out
})()

// DELETED 2026-07-26: `GOLDEN_GATE_ENZYME_NAMES` + `getGoldenGateEnzymes()`. They were the remains of
// the one-click "Golden Gate" section the author had already had removed once ("golden gate out",
// see EnzymePanel.tsx), were referenced by nothing but their own test, and singling out one enzyme
// class is exactly what a project rule forbids. Every Type IIS enzyme is reachable
// through `getAllType2SEnzymes()` and the enzyme search like any other.

function normalizeKnown(name: string): Enzyme | undefined {
  const extra = EXTRA_ENZYME_ALIASES.find(([alias]) => alias.toLowerCase() === name.toLowerCase())
  const raw = RAW_ALIASED[(extra?.[1] ?? name).toLowerCase()]
  if (!raw || !raw.site || !raw.forwardRegex || !raw.reverseRegex) return undefined
  return {
    name: extra ? extra[0] : (raw.name ?? name),
    site: String(raw.site).toLowerCase(),
    forwardRegex: raw.forwardRegex,
    reverseRegex: raw.reverseRegex,
    topSnipOffset: raw.topSnipOffset ?? 0,
    bottomSnipOffset: raw.bottomSnipOffset ?? 0,
    usForward: raw.usForward,
    usReverse: raw.usReverse,
    cutType: raw.cutType,
    isType2S: raw.isType2S,
    aliases: [...(raw.aliases ?? []), ...aliasesAddedTo(raw.name), ...(extra ? [raw.name ?? extra[1]] : [])],
  }
}

/** Look up a canonical enzyme definition by (any) name/alias. */
export function getKnownEnzyme(name: string): Enzyme | undefined {
  return normalizeKnown(name)
}

/**
 * Every Type IIS enzyme known to sequence-utils, de-duplicated by canonical
 * name. Used to guarantee comprehensive Type IIS coverage and to populate the
 * panel's Type IIS section.
 */
export function getAllType2SEnzymes(): EnzymesByName {
  const out: EnzymesByName = {}
  for (const raw of Object.values(RAW_ALIASED)) {
    if (!raw?.isType2S || !raw.name) continue
    const enz = normalizeKnown(raw.name)
    if (enz) out[enz.name.toLowerCase()] = enz
  }
  return out
}

/** A pickable enzyme in the panel's checklist: canonical name + its filter value. */
export interface EnzymeListItem {
  name: string
  /** Lower-cased name — the `value` OVE's cut-site filter keys on. */
  value: string
}

/**
 * The full enzyme universe for the "tick individually" checklist (author request
 * 2026-07-12): OVE's canonical `defaultEnzymesByName` (~267 single-name enzymes,
 * no alias duplicates) merged with any custom / institute enzymes the user has
 * loaded, de-duplicated by lower-cased name and sorted alphabetically.
 */
export function getAllEnzymes(custom: EnzymesByName = {}): EnzymeListItem[] {
  const byValue = new Map<string, string>() // value(lower) -> display name
  for (const raw of Object.values(RAW_UNIVERSE)) {
    if (raw?.name) byValue.set(raw.name.toLowerCase(), raw.name)
  }
  for (const enz of Object.values(custom)) {
    if (enz?.name) byValue.set(enz.name.toLowerCase(), enz.name)
  }
  return Array.from(byValue, ([value, name]) => ({ value, name })).sort((a, b) =>
    a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }),
  )
}

/**
 * Full enzyme DEFINITIONS (with regexes/offsets) for the whole universe — OVE's
 * canonical `defaultEnzymesByName` merged with custom enzymes, de-duped by lower-
 * cased name. Unlike getAllEnzymes (name+value only), these carry the fields
 * getCutsitesFromSequence needs, so cut-site counts can be computed (FB-6c).
 */
export function getAllEnzymeDefs(custom: EnzymesByName = {}): Enzyme[] {
  const byName = new Map<string, Enzyme>()
  for (const raw of Object.values(RAW_UNIVERSE)) {
    if (raw?.name && raw.forwardRegex && raw.reverseRegex) byName.set(raw.name.toLowerCase(), raw as Enzyme)
  }
  for (const enz of Object.values(custom)) {
    if (enz?.name) byName.set(enz.name.toLowerCase(), enz)
  }
  return Array.from(byName.values())
}

/**
 * The whole universe keyed by lower-cased name — the shape OVE's `additionalEnzymes` prop takes.
 *
 * This exists because the app had TWO enzyme universes and did not know it. Our maps, the enzyme
 * panel, the digest and the "enzymes cutting here" dialog all run on `getAllEnzymeDefs` (OVE's 267
 * defaults PLUS the 86 lab-kit enzymes that live only in `aliasedEnzymesByName`), while OVE's own
 * Sequence Map builds its cut sites from `{...defaultEnzymesByName, ...additionalEnzymes,
 * ...enzymeGroups}` — and DocPane was handing it `getCustomEnzymes()`, i.e. only the enzymes the
 * user had hand-built, never the kit.
 *
 * MEASURED live before the fix: with EcoRI and AgeI selected, the circular map drew both and the
 * Sequence Map drew EcoRI alone. AgeI is a bottle in this lab's freezer, so a cut site that exists
 * was simply missing from the view people read base by base — and a project rule exists precisely
 * because the two render paths can disagree without anything looking broken.
 *
 * Feeding this to OVE makes the two paths ONE universe again, without a fork of OVE's cut-site
 * engine: the merge point is OVE's own selector, which is exactly what the prop is for.
 */
export function getAllEnzymesByName(custom: EnzymesByName = {}): EnzymesByName {
  const out: EnzymesByName = {}
  for (const enz of getAllEnzymeDefs(custom)) out[enz.name.toLowerCase()] = enz
  return out
}

// TRIED AND REVERTED 2026-07-27 — do not re-attempt without reading this.
//
// To finish issue #69 in OVE's Sequence Map, this function briefly rewrote each enzyme's `name` to
// the lab's spelling (OVE labels a cut site with `name`; getCutsitesFromSequence keys its entire
// result on that string), keeping the original KEY so nothing left the enzyme list. It was refused
// unless site and both cut offsets matched, so only genuine isoschizomers could merge.
//
// It still broke selection, measured live: with `accebi` ticked, the Sequence Map drew NOTHING.
// Renamed AccEBI lands in the `BamHI` cut-site bucket while OVE looks the filter value `accebi` up
// by name, finds no bucket, and silently shows no sites. `BshTI` survived only because it is on the
// sheet already and was never renamed — which is exactly how a partial fix passes a casual look.
//
// The name OVE prints is the name of the enzyme the user TICKED. Canonicalising at the moment of
// ticking was the next attempt (v1.22.0, `addEnzymesToFilter`), and it is ALSO gone as of
// 2026-07-29: a user settles on an enzyme and keeps working with it, so a map that relabels the
// BbsI as BpiI puts two names for one thing into one document (issue #82). The kit name reaches the user
// as an ANNOTATION beside the name — EnzymeKitHint, enzymeNameWithKitNumber, enzymeNote — never as a
// replacement of it. There is nothing left to fix here; do not try a third time.

export interface CustomEnzymeSpec {
  name: string
  site: string
  topSnipOffset: number
  bottomSnipOffset: number
  usForward?: number
  usReverse?: number
  isType2S?: boolean
  color?: string
  aliases?: string[]
}

/**
 * Build a complete enzyme object from a recognition site + cut offsets,
 * matching the shape OVE's "Create Custom Enzyme" dialog produces. The reverse
 * regex is derived from the reverse-complemented SITE (correct for ambiguous
 * IUPAC sites, unlike OVE's own approach).
 */
export function buildEnzyme(spec: CustomEnzymeSpec): Enzyme {
  const site = spec.site.toLowerCase()
  return {
    name: spec.name,
    site,
    forwardRegex: bpsToRegexString(site),
    reverseRegex: bpsToRegexString(reverseComplementSite(site)),
    topSnipOffset: spec.topSnipOffset,
    bottomSnipOffset: spec.bottomSnipOffset,
    usForward: spec.usForward ?? 0,
    usReverse: spec.usReverse ?? 0,
    isType2S: spec.isType2S,
    color: spec.color ?? 'black',
    aliases: spec.aliases,
  }
}
