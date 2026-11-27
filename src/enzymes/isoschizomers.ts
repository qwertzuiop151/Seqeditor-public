// issue #47 — collapse enzymes that are interchangeable at a site into one entry.
//
// WHY THE GROUPING KEY IS NOT JUST "same recognition sequence" (2026-07-25): a strict
// isoschizomer shares the SITE, but not necessarily the CUT. Straight out of the enzyme data:
//
//   Sau3AI  gatc    top 0 / bottom 4   \_ identical cut → genuinely interchangeable
//   MboI    gatc    top 0 / bottom 4   /
//   DpnI    gatc    top 2 / bottom 2   → same site, but BLUNT instead of a 4 nt 5' overhang
//   SmaI    cccggg  top 3 / bottom 3   \_ neoschizomers: same site, different ends
//   XmaI    cccggg  top 1 / bottom 5   /
//
// Merging DpnI into the MboI row, or SmaI into XmaI, would hide the thing you actually pick an
// enzyme for. So the key is site + both snip offsets: the members of a group cut in the same place
// AND leave the same ends, which is exactly when swapping one for another is free.
import type { EnzymeCutInRange } from './enzymesInRange'
import { labStockNumber } from './labStockCatalog'

export interface EnzymeGroup {
  /** The member shown on the map. */
  name: string
  /** Every member, representative first. */
  members: string[]
  totalCuts: number
  /** Cut offsets INSIDE the selection (identical for all members, by construction). */
  positions: number[]
  // The grouping key itself, carried out again so downstream filters (site length, end type,
  // Type IIS — enzymeFilterAxes.ts) do not have to re-look-up the enzyme definitions. Well defined
  // for the whole group precisely BECAUSE it is the key; undefined only for the unknown-geometry
  // rows, which stand alone.
  site?: string
  topSnipOffset?: number
  bottomSnipOffset?: number
}

/**
 * Enzymes people generally reach for — the SECOND preference tier, behind the lab's own kit sheet.
 *
 * Issue #69: when a group has several isoschizomer names, the one to show is the one on the user's
 * FastDigest sheet, because that is the name on the tube in the freezer and in the lab's protocols. This
 * hand-kept list stays as the fallback for enzymes the lab does not stock (AflII, AvrII, SnaBI,
 * BbsI …), where there is no kit name to prefer and "whatever sorts first" would otherwise win.
 *
 * Purely a display preference: every member stays selectable.
 */
const PREFERRED_ENZYME_NAMES = [
  // classic cloning six-cutters
  'EcoRI', 'BamHI', 'HindIII', 'XhoI', 'XbaI', 'SalI', 'PstI', 'SmaI', 'XmaI', 'KpnI', 'SacI',
  'NotI', 'NcoI', 'NdeI', 'BglII', 'ClaI', 'SpeI', 'ApaI', 'EcoRV', 'HpaI', 'MluI', 'NheI',
  'SphI', 'StuI', 'AflII', 'AgeI', 'AscI', 'AvrII', 'BsrGI', 'DraI', 'FseI', 'PacI', 'PmeI',
  'SbfI', 'SnaBI', 'SwaI', 'NsiI', 'PvuII', 'ScaI', 'SspI', 'BclI', 'BstBI', 'EagI', 'MfeI',
  // frequent cutters / mapping + methylation
  'MboI', 'Sau3AI', 'DpnI', 'AluI', 'HaeIII', 'TaqI', 'MspI', 'HpaII', 'HinfI', 'RsaI', 'NlaIII',
  // Type IIS
  'BsaI', 'BbsI', 'BsmBI', 'Esp3I', 'SapI', 'AarI', 'BtgZI', 'BspQI', 'PaqCI', 'BsmAI', 'BspMI',
]

const PREFERRED_RANK = new Map(PREFERRED_ENZYME_NAMES.map((n, i) => [n.toLowerCase(), i]))

/**
 * Representative: the name on the lab's kit sheet if the group has one (#69), else a well-known
 * member, else the shortest name, else alphabetical.
 *
 * Where two members are BOTH stocked the lower kit number wins — arbitrary but stable, and the
 * dialog lists every member anyway, so nothing is hidden by the choice.
 */
export function pickRepresentative(names: string[]): string {
  const rank = (n: string): [number, number, number, string] => {
    const kit = labStockNumber(n)
    if (kit !== undefined) return [0, kit, 0, n.toLowerCase()]
    const known = PREFERRED_RANK.get(n.toLowerCase())
    if (known !== undefined) return [1, known, 0, n.toLowerCase()]
    return [2, 0, n.length, n.toLowerCase()]
  }
  return [...names].sort((a, b) => {
    const ra = rank(a)
    const rb = rank(b)
    return ra[0] - rb[0] || ra[1] - rb[1] || ra[2] - rb[2] || ra[3].localeCompare(rb[3])
  })[0]
}

/**
 * The grouping key, named once. Two enzymes belong together only when they cut in the
 * same place AND leave the same ends — see the table at the top of this file for why the site alone
 * is not enough. Unknown geometry falls back to the name, i.e. the entry stands alone.
 *
 * Both consumers go through this: the cut list in "Enzymes cutting here" and the enzyme SET the
 * silent-mutation window offers (issue #118 follow-up). Two hand-kept expressions of "the same
 * idea" is the shape of the bug this project has already paid for twice.
 */
export function isoschizomerKey(e: {
  name: string
  site?: string
  topSnipOffset?: number
  bottomSnipOffset?: number
}): string {
  return e.site && e.topSnipOffset != null && e.bottomSnipOffset != null
    ? `${e.site}|${e.topSnipOffset}|${e.bottomSnipOffset}`
    : `name:${e.name}`
}

/** One set of interchangeable enzymes: the name to show, and everyone it stands for. */
export interface EnzymeNameGroup {
  /** The member to display — the lab's own tube where there is one (see pickRepresentative). */
  name: string
  /** Every member, representative first. */
  members: string[]
}

/**
 * Collapse a SET OF ENZYMES (no cuts, no positions) into interchangeable groups.
 *
 * The cut-level `groupIsoschizomers` below cannot serve here: the silent-mutation window asks which
 * enzymes COULD be removed or introduced in a stretch, which is a question about definitions, not
 * about cuts that exist. Offering all of them was measured as unusable (showing every enzyme is
 * far too much), and the answer the user asked for is the one the dialog already gives — one row
 * per interchangeable set, with the others named on it rather than dropped.
 */
export function groupEnzymeNames(defs: readonly {
  name: string
  site?: string
  topSnipOffset?: number
  bottomSnipOffset?: number
}[]): EnzymeNameGroup[] {
  const byKey = new Map<string, Set<string>>()
  for (const e of defs) {
    const key = isoschizomerKey(e)
    let names = byKey.get(key)
    if (!names) byKey.set(key, (names = new Set()))
    names.add(e.name)
  }
  const groups: EnzymeNameGroup[] = []
  for (const names of byKey.values()) {
    const members = [...names]
    const name = pickRepresentative(members)
    groups.push({
      name,
      members: [name, ...members.filter((m) => m !== name).sort((a, b) => a.localeCompare(b))],
    })
  }
  return groups.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
}

/**
 * Group cuts by (site, topSnipOffset, bottomSnipOffset). Cuts whose enzyme metadata is unknown are
 * NOT merged with anything — better one row too many than a wrong claim of interchangeability.
 * Groups come back unique-cutters-first, then by position, matching how the map stacks its labels.
 */
export function groupIsoschizomers(cuts: EnzymeCutInRange[]): EnzymeGroup[] {
  const byKey = new Map<
    string,
    {
      names: Set<string>
      totalCuts: number
      positions: Set<number>
      site?: string
      topSnipOffset?: number
      bottomSnipOffset?: number
    }
  >()

  for (const c of cuts) {
    const key = isoschizomerKey(c) // unknown geometry → stands alone
    let g = byKey.get(key)
    if (!g) {
      g = {
        names: new Set(),
        totalCuts: c.totalCuts,
        positions: new Set(),
        site: c.site,
        topSnipOffset: c.topSnipOffset,
        bottomSnipOffset: c.bottomSnipOffset,
      }
      byKey.set(key, g)
    }
    g.names.add(c.name)
    g.positions.add(c.position)
    // Members cut identically, so their whole-construct counts agree; keep the max defensively.
    g.totalCuts = Math.max(g.totalCuts, c.totalCuts)
  }

  const groups: EnzymeGroup[] = []
  for (const g of byKey.values()) {
    const members = [...g.names]
    const name = pickRepresentative(members)
    groups.push({
      name,
      members: [name, ...members.filter((m) => m !== name).sort((a, b) => a.localeCompare(b))],
      totalCuts: g.totalCuts,
      positions: [...g.positions].sort((a, b) => a - b),
      site: g.site,
      topSnipOffset: g.topSnipOffset,
      bottomSnipOffset: g.bottomSnipOffset,
    })
  }

  return groups.sort(
    (a, b) => a.totalCuts - b.totalCuts || a.positions[0] - b.positions[0] || a.name.localeCompare(b.name),
  )
}
