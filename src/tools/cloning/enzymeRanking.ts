// Which enzymes the planners try and in what order: the library's Type IIS enzymes grouped by what they cut, the candidates a new installation starts with, the sites of each enzyme in the parts
// and in the construct, and the ways to give the junctions of a ring one of several enzymes (one pot), the likeliest first.
import { countSites } from '../goldengate/assemble'
import { getKnownEnzyme } from '../../enzymes/enzymeData'
import { isLabStock, labStockNumber } from '../../enzymes/labStockCatalog'
import { displayEnzymeName } from '../../enzymes/enzymeDisplayName'
import { enzymeGeometry, type EnzymeGeometry } from './enzymeGeometry'
import type { PreparedParts } from './planTubes'
import type { EnzymeReport } from './cloningTypes'

export const DEFAULT_ENZYMES = ['BsaI', 'BsmBI', 'BbsI', 'SapI', 'AarI']

export interface EnzymeAnalysis {
  geo: EnzymeGeometry
  report: EnzymeReport
}

/**
 * Why a typed enzyme name cannot be used: not in the library at all, or in it but with a site or a cut geometry the planners do
 * not handle (a degenerate site, a cut upstream of the site). A name typed twice is reported once.
 */
export function unusableEnzymes(names: string[]): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const name of names) {
    const key = name.trim().toLowerCase()
    if (!key || seen.has(key)) continue
    seen.add(key)
    if (enzymeGeometry(name)) continue
    out.push(getKnownEnzyme(name) ? `${name} is in the library but is not a Type IIS enzyme that cuts downstream of an unambiguous site` : `${name} is not in the enzyme library`)
  }
  return out
}

/** Two enzymes cut alike when site and both snip offsets agree (BsaI and Eco31I, SapI and LguI). */
export const cutKey = (e: { site: string; topSnipOffset: number; bottomSnipOffset: number }): string => `${e.site.toUpperCase()}|${e.topSnipOffset}|${e.bottomSnipOffset}`

/** The lab stocks this enzyme as a kit tube, under this spelling or under another name of the same tube (SapI is the LguI tube, 581). */
const onKitSheet = (name: string): boolean => (labStockNumber(name) ?? labStockNumber(displayEnzymeName(name))) !== undefined

/** Enzymes that cut alike (isoschizomers: same recognition sequence, same cut) are ONE enzyme here. `name` is the one shown, `names` all that were given. */
export interface EnzymeGroup {
  name: string
  names: string[]
  site: string
  overhangLen: number
}

/**
 * The enzymes in the order the planners try them, one entry per cut (issue #191; 03.11.2026: it makes no sense to treat
 * isoschizomers differently when they recognise the same sequence). The group is shown under the spelling the kit sheet
 * uses, else under the first name given; the other names stay on the group so a search for any of them finds it.
 */
export function enzymeGroups(names: string[]): EnzymeGroup[] {
  const best = new Map<string, { name: string; names: string[]; at: number; spelled: boolean; stock: boolean; overhang: number; site: string }>()
  names.forEach((name, at) => {
    const geo = enzymeGeometry(name)
    if (!geo) return
    const cut = cutKey(geo.enzyme)
    const entry = { name, names: [name], at, spelled: isLabStock(name), stock: onKitSheet(name), overhang: geo.overhangLen, site: geo.enzyme.site.toUpperCase() }
    const held = best.get(cut)
    if (!held) best.set(cut, entry)
    else if (entry.spelled && !held.spelled) best.set(cut, { ...entry, names: [...held.names, name], at: held.at })
    else held.names.push(name) // the name the kit sheet spells replaces another name of the same cut; the group keeps its earliest place in the list
  })
  return [...best.values()]
    .sort((a, b) => Number(b.stock) - Number(a.stock) || b.overhang - a.overhang || a.at - b.at)
    .map((e) => ({ name: e.name, names: e.names, site: e.site, overhangLen: e.overhang }))
}

/**
 * The candidate enzymes in the order the planners try them (issue #191, 03.11.2026: every Type IIS enzyme is a candidate and the
 * best is chosen). Enzymes that cut alike (same site, same cut positions: BsaI and Eco31I, SapI and LguI) are ONE candidate, so a plan
 * is not designed twice and a failure is not reported twice. Order: an enzyme the lab stocks as a kit tube first (whichever name of the
 * tube was given: SapI counts as the LguI tube, and a group is named by the spelling the sheet uses), then the longer overhang (4 nt
 * before 3 nt), then the order given. The old default list keeps its order under this rule (BsaI BsmBI BbsI SapI AarI). Fewest reactions comes first in the planners themselves:
 * every candidate is tried in one reaction before any two-step plan. Names the planners cannot use are left out (reported by
 * `unusableEnzymes`).
 */
export function rankEnzymes(names: string[]): string[] {
  return enzymeGroups(names).map((g) => g.name)
}

/** The shortest overhang an enzyme may leave to be a default candidate: two nucleotides do not hold a ligation (`overhangPairing.pairKind`). */
export const MIN_DEFAULT_OVERHANG = 3

/**
 * The candidates a new installation starts with (issue #191, and 03.11.2026 on EcoPI: removed): `rankEnzymes` of the enzymes whose
 * overhang is long enough to hold. EcoPI (a type III enzyme the library carries with a 2 nt overhang) stays selectable by hand and is
 * ranked like any other enzyme then; it is only left out of the automatic choice.
 */
export const defaultCandidates = (names: string[]): string[] => rankEnzymes(names.filter((n) => (enzymeGeometry(n)?.overhangLen ?? 0) >= MIN_DEFAULT_OVERHANG))

export function analyseEnzymes(names: string[], prepared: PreparedParts): EnzymeAnalysis[] {
  const out: EnzymeAnalysis[] = []
  const seen = new Set<string>()
  for (const name of rankEnzymes(names)) {
    const key = name.trim().toLowerCase()
    if (!key || seen.has(key)) continue
    seen.add(key)
    const geo = enzymeGeometry(name)
    if (!geo) continue
    const sitesPerPart = prepared.parts.map((p) => countSites(p.sequence, false, geo.enzyme))
    const inConstruct = countSites(prepared.target, true, geo.enzyme)
    out.push({ geo, report: { enzyme: name, sitesPerPart, sitesInConstruct: inConstruct, cleanEverywhere: inConstruct === 0 } })
  }
  return out
}

/**
 * Every way to give the junctions of a ring one of `k` enzymes (a pinned junction keeps its enzyme), the ones most likely to be wanted
 * first: all enzymes used, then the most parts flanked by one enzyme (a part that enters one slot), then the most even use of the
 * enzymes, then the order of preference. At most `limit` assignments are made.
 */
export function enzymeAssignments(junctions: number, k: number, pinned: readonly (number | undefined)[], limit = 20000): number[][] {
  // RANKED BEFORE IT IS CUT (cc1b-03): the ways were listed depth first and the list stopped at the first `limit`, so from ten junctions with three enzymes
  // the first junctions never got the later enzymes, and the ranking below was applied to a list that had lost most of what ranks well. The ranking is made
  // of two things that can be told without listing the k^n ways: whether every enzyme is used, and how often the enzyme changes round the ring (a part flanked
  // by one enzyme on both sides is one that did not). So each LEVEL, the ways with one answer to both, is listed on its own, best level first, and the list is
  // cut inside the level where it runs out: every level before that one is complete. Within a level, the more even use of the enzymes first, then the order of listing.
  const out: number[][] = []
  const choicesAt = (j: number): number[] => (pinned[j] !== undefined ? [pinned[j] as number] : Array.from({ length: k }, (_, e) => e))
  const uses = (a: number[]) => Array.from({ length: k }, (_, e) => a.filter((x) => x === e).length)
  for (const everyUsed of [true, false]) {
    for (let changes = 0; changes <= junctions && out.length < limit; changes++) {
      const level: { a: number[]; fewest: number }[] = []
      const room = limit - out.length
      const cur: number[] = []
      const walk = (j: number, changed: number) => {
        if (level.length >= room || changed > changes) return
        if (j === junctions) {
          // the last junction meets the first one: the ring closes
          if (changed + (cur[junctions - 1] !== cur[0] ? 1 : 0) !== changes) return
          const u = uses(cur)
          if (u.every((n) => n > 0) === everyUsed) level.push({ a: cur.slice(), fewest: Math.min(...u) })
          return
        }
        for (const e of choicesAt(j)) {
          cur.push(e)
          walk(j + 1, changed + (j > 0 && cur[j] !== cur[j - 1] ? 1 : 0))
          cur.pop()
        }
      }
      walk(0, 0)
      level.sort((x, y) => y.fewest - x.fewest)
      for (const x of level) out.push(x.a)
    }
  }
  return out
}
