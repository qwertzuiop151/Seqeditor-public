// Type IIS design of ONE reaction (a "tube"): the molecules to join, the overhang at every junction and the two primers
// of every molecule. The overhang is READ OFF THE NATIVE SEQUENCE at the junction (the last bases of the part before,
// the first of the part after, or both), never invented, so the finished molecule equals the intended construct and
// nothing is inserted between the parts. Candidates are every window of k bases within `overhangReach` of the junction;
// each is screened (no palindrome, no run of three, 1 to k-1 G/C), its two primers are designed (a window that leaves a
// primer without a valid annealing part is no candidate), and the set of overhangs of the tube is chosen so that no
// two of them can be mistaken for one another (they differ from each other and from each other's reverse complement at
// `overhangDistance` positions) and no two windows overlap.
import type { Tpl } from './primerDesign'
import type { EnzymeGeometry } from './enzymeGeometry'
import { fixedOuterPrimer, forwardPrimer, reversePrimer, type Molecule, type PrimerDesign } from './typeIISPrimers'
import { chooseWindows, junctionCandidates, type CandidateSet, type WindowCandidate } from './typeIISWindows'
import type { CloningRules } from './cloningTypes'

export interface TubeInput {
  target: string
  molecules: Molecule[]
  /** What each molecule is amplified from (same order): the molecule's own sequence or a Tpl (a source plasmid, a first-step product). */
  templates: (string | Tpl)[]
  /** A ring: the last molecule joins the first. Otherwise a chain with plain outer primers. */
  closed: boolean
  /** A chain's outer primers may carry a tail (the overlap of a Gibson reaction that follows): per molecule, only the chain's two ends are used. */
  outer?: { left: string; right: string }[]
  /** Existing oligos for the outer ends of a chain (per molecule, only the chain's two ends are used). */
  fixedOuter?: { left?: string; right?: string; leftName?: string; rightName?: string }[]
  /** The overhang chosen for each junction (index = junction after molecule i), where there is one. */
  pins?: (string | undefined)[]
  geo: EnzymeGeometry
  /** One pot: the enzyme that cuts each junction (index = junction after molecule i). Without it every junction is cut by `geo`. */
  geos?: EnzymeGeometry[]
  /** One pot: the recognition sites of every enzyme in the tube (default: those of `geos`). */
  tubeSites?: string[]
  /** Candidate windows already worked out for an earlier assignment of enzymes to the same junctions, to be reused (keyed by junction, enzyme and chosen overhang). */
  cache?: Map<string, CandidateSet>
  /**
   * What names junction `i` of this tube in `cache`, where the cache is shared with other tubes (the arcs of the many groupings of one search): the junction
   * the same two parts make wherever they stand. Default: the place `i` in this tube, right for a cache that only this tube's family fills.
   */
  junctionId?: (i: number) => string
  rules: CloningRules
}

export interface TubeDesign {
  /** Per molecule: its forward and reverse primer. */
  primers: { molecule: Molecule; forward: PrimerDesign; reverse: PrimerDesign }[]
  /** Per junction (after molecule i; the last closes a ring): the chosen window, and every overhang a window of this junction can read, best first (what the user may choose instead). */
  junctions: { after: number; window: WindowCandidate; geo: EnzymeGeometry; alternatives: string[] }[]
}

export type TubeResult = { ok: true; design: TubeDesign } | { ok: false; reason: string; details: string[] }

export function designTube(input: TubeInput): TubeResult {
  const { target, molecules, templates, closed, geo, rules } = input
  const n = target.length
  const g = molecules.length
  const junctionCount = closed ? g : g - 1
  const sets: CandidateSet[] = []
  const alternatives: string[][] = []
  // one pot: each junction is cut by its own enzyme, and a tail must not form a site of any other enzyme of the tube
  const geoAt = (i: number) => input.geos?.[i] ?? geo
  const tubeSites = input.tubeSites ?? input.geos?.map((x) => x.site) ?? []
  const othersAt = (i: number) => [...new Set(tubeSites)].filter((s) => s !== geoAt(i).site)
  const candidatesAt = (i: number, pin: string | undefined): CandidateSet => {
    const key = `${input.junctionId?.(i) ?? i}|${geoAt(i).name}|${pin ?? ''}`
    const hit = input.cache?.get(key)
    if (hit) return hit
    const made = junctionCandidates(target, molecules[i], templates[i], molecules[(i + 1) % g], templates[(i + 1) % g], geoAt(i), rules, pin, othersAt(i))
    input.cache?.set(key, made)
    return made
  }
  for (let i = 0; i < junctionCount; i++) {
    sets.push(candidatesAt(i, input.pins?.[i]))
    // what the user may choose at this junction does not shrink to the one overhang already chosen
    alternatives.push((input.pins?.[i] ? candidatesAt(i, undefined) : sets[i]).candidates.map((c) => c.seq))
  }
  const details: string[] = []
  for (let i = 0; i < sets.length; i++) {
    if (!sets[i].candidates.length) {
      const why = Object.entries(sets[i].rejected).map(([r, c]) => `${c}x ${r}`).join('; ')
      const pin = input.pins?.[i]
      const where = `${molecules[i].name} | ${molecules[(i + 1) % g].name}`
      return {
        ok: false,
        reason: pin ? `the chosen overhang ${pin} cannot be used at the junction ${where} with ${geoAt(i).name}` : `no ${geoAt(i).overhangLen}-nt overhang is possible at the junction ${where} with ${geoAt(i).name}`,
        details: [why || (pin ? `${pin} does not occur within ${rules.overhangReach} nt of the junction` : '')].filter(Boolean),
      }
    }
    details.push(`${molecules[i].name} | ${molecules[(i + 1) % g].name}: ${sets[i].candidates.length} usable windows`)
  }
  const chosen = chooseWindows(sets, n, rules)
  if (!chosen) {
    const lengths = [...new Set(Array.from({ length: junctionCount }, (_, i) => geoAt(i).overhangLen))].sort((x, y) => x - y)
    const what = lengths.length > 1 ? `${lengths.join('-nt and ')}-nt overhangs that cannot pair with one another` : `${lengths[0]}-nt overhangs that differ from each other at ${rules.overhangDistance} positions`
    return { ok: false, reason: `the junctions of this reaction have no set of ${what}`, details }
  }
  const primers: TubeDesign['primers'] = []
  for (let i = 0; i < g; i++) {
    const m = molecules[i]
    const leftWindow = closed || i > 0 ? chosen[(i - 1 + junctionCount) % junctionCount] : null
    const rightWindow = closed || i < g - 1 ? chosen[i % junctionCount] : null
    let forward: PrimerDesign
    let reverse: PrimerDesign
    if (leftWindow) forward = leftWindow.forward
    else {
      const fixed = input.fixedOuter?.[i]?.left
      const plain = fixed ? fixedOuterPrimer(templates[i], fixed, 'forward', m.name, input.fixedOuter?.[i]?.leftName) : forwardPrimer(target, m, templates[i], null, null, rules, input.outer?.[i]?.left ?? '', geo.site)
      if (!plain.ok) return { ok: false, reason: `the outer primer at the start of ${m.name} cannot be designed: ${plain.reason}`, details }
      forward = plain.primer
    }
    if (rightWindow) reverse = rightWindow.reverse
    else {
      const fixed = input.fixedOuter?.[i]?.right
      const plain = fixed ? fixedOuterPrimer(templates[i], fixed, 'reverse', m.name, input.fixedOuter?.[i]?.rightName) : reversePrimer(target, m, templates[i], null, geo.overhangLen, null, rules, input.outer?.[i]?.right ?? '', geo.site)
      if (!plain.ok) return { ok: false, reason: `the outer primer at the end of ${m.name} cannot be designed: ${plain.reason}`, details }
      reverse = plain.primer
    }
    primers.push({ molecule: m, forward, reverse })
  }
  return { ok: true, design: { primers, junctions: chosen.map((window, i) => ({ after: i, window, geo: window.geo, alternatives: [...new Set(alternatives[i])] })) } }
}
