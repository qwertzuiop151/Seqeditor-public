// Dam/Dcm methylation sensitivity — the reason a planned digest can fail at the bench.
//
// E. coli K-12 strains (DH5α, TOP10, …) carry the Dam methylase (adenine in GATC) and the Dcm
// methylase (the inner cytosine in CCWGG). Plasmid prepped from such a strain is methylated at
// every one of those sites, and some restriction enzymes will not cut a methylated site. The
// enzyme is in the catalogue, the site is in the sequence, the planner recommends it — and
// nothing happens in the tube.
//
// Enzyme knowledge, not digest-tool knowledge: the digest windows and the "enzymes cutting here"
// dialog (issue #47) read it alike. The first list was carried over from an earlier app without a
// source and had wrong and missing entries (SacII flagged, StuI, ApaI, BspHI, NruI missing); since
// 28.11.2026 it is the manufacturer's table of the kit, see THE DATA below.
//
// WORDING MATTERS. We say "sensitive", not "will not cut", because the strength of the claim
// differs per enzyme (see below) and because it depends on a fact we do not have — which strain
// the DNA came from. The UI's job is to make the user check, not to decide for them.

import { labStockTubeNames } from './labStockCatalog'

/** How an enzyme relates to host methylation. */
export type MethylationSensitivity = 'dam-blocked' | 'dam-context' | 'dcm-blocked' | 'dam-required'

export interface MethylationNote {
  kind: MethylationSensitivity
  /** Short badge text for a table cell. */
  badge: string
  /** One sentence saying what to do about it. */
  detail: string
}

// THE DATA: only the enzymes of the lab's FastDigest kit, as Thermo Fisher states their sensitivity
// (src/fixtures/enzymes/FastDigest_ThermoFisher_methylation-sensitivity.csv, one row per tube, with
// the source of every value; methylation.test.ts fails when these sets and that table drift apart).
// One name per tube is enough: every name on the same tube gets the same note (see below).

// Always blocked: the recognition site CONTAINS a full GATC, so on Dam+ DNA every site is
// methylated. BclI is TGATCA.
const DAM_BLOCKED = new Set(['BclI'])

// Blocked only in CONTEXT: the site does not itself contain GATC, but overlapping sequence can
// create one (ClaI ATCGAT becomes dam-methylated when preceded by G or followed by C). So it cuts
// at some positions in a construct and not at others — which is exactly the failure that looks
// like "the enzyme didn't work" rather than "this site was methylated". NruI: Thermo's poster
// names no Dam effect, its product page and NEB do; the caveat is kept (the cautious reading).
const DAM_CONTEXT = new Set(['ClaI', 'XbaI', 'PfoI', 'BspHI', 'NruI'])

// Blocked by an overlapping Dcm site (CCWGG). In the kit no site contains CCWGG itself. PfoI is
// also Dam-sensitive and gets the Dam note, which comes first.
const DCM_BLOCKED = new Set(['ApaI', 'AvaII', 'StuI', 'Acc65I', 'SfiI', 'BstXI', 'BshNI', 'BsaI', 'BspLI', 'AlwNI', 'PfoI'])

// The MIRROR case, and the one most likely to bite in the other direction: DpnI cuts GATC ONLY
// when it is Dam-methylated. That is precisely why it is the standard way to destroy plasmid
// template after site-directed mutagenesis — and precisely why it will NOT cut a PCR product or
// DNA from a dam⁻ strain. Warning about MboI while silently recommending DpnI would be
// inconsistent: both are GATC enzymes, they just fail under opposite conditions.
const DAM_REQUIRED = new Set(['DpnI'])

/**
 * Methylation note for an enzyme, or null if it has none. Case-insensitive on the name, because
 * enzyme names reach us from several catalogues with inconsistent capitalisation.
 */
export function methylationNote(enzymeName: string): MethylationNote | null {
  const name = String(enzymeName ?? '').trim()
  if (!name) return null
  // The sets above hold ONE name per enzyme, and the lab's kit sells some tubes under two: #508 is both Bsu15I and ClaI. The digest
  // planner calls that tube Bsu15I, so its suggestions showed no caveat for the tube whose ClaI row is flagged (whole-app review
  // 22.11.2026). Every name on the same kit tube is the same enzyme preparation and gets the same note. Only the tube joins names: a
  // shared recognition site does not (Sau3AI reads GATC like MboI and is not blocked by Dam).
  const names = new Set([name, ...labStockTubeNames(name)].map((n) => n.toLowerCase()))
  const has = (set: Set<string>) => [...set].some((n) => names.has(n.toLowerCase()))

  if (has(DAM_REQUIRED))
    return {
      kind: 'dam-required',
      badge: 'needs dam+',
      detail: `${name} cuts GATC only if Dam-methylated: no cleavage of PCR products or DNA from dam⁻ strains.`,
    }
  if (has(DAM_BLOCKED))
    return {
      kind: 'dam-blocked',
      badge: 'dam-blocked',
      detail: `${name} is blocked by Dam methylation (site contains GATC). Use DNA from a dam⁻ strain.`,
    }
  if (has(DAM_CONTEXT))
    return {
      kind: 'dam-context',
      badge: 'dam-sensitive',
      detail: `${name} is blocked where its site overlaps a Dam GATC. Check the flanking bases or use a dam⁻ strain.`,
    }
  if (has(DCM_BLOCKED))
    return {
      kind: 'dcm-blocked',
      badge: 'dcm-sensitive',
      detail: `${name} is blocked by Dcm methylation (CCWGG). Use a dcm⁻ strain if the site overlaps CCWGG.`,
    }
  return null
}

/** Notes for a whole combination, in the order given, skipping the unaffected enzymes. */
export function methylationNotes(enzymeNames: readonly string[]): { name: string; note: MethylationNote }[] {
  const out: { name: string; note: MethylationNote }[] = []
  for (const name of enzymeNames) {
    const note = methylationNote(name)
    if (note) out.push({ name, note })
  }
  return out
}
